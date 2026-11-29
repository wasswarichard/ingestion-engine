import { randomBytes } from 'node:crypto';
import { Test, type TestingModule } from '@nestjs/testing';
import { Queue, Worker } from 'bullmq';
import { QueryTypes } from 'sequelize';
import { migrateUp } from '../src/db/migrate.js';
import { SchemaGate } from '../src/db/schema.gate.js';
import { withTenantLock } from '../src/db/tenant-lock.js';
import { ensureTenant } from '../src/db/tenant.js';
import { queueLoad, tenantFrom } from '../src/jobs/cli.js';
import {
  JOBS_CONFIG,
  jobsConfig,
  type JobsConfig,
} from '../src/jobs/jobs.config.js';
import { JobsModule } from '../src/jobs/jobs.module.js';
import {
  LOAD_QUEUE,
  loadJobId,
  type LoadJobData,
} from '../src/jobs/load.job.js';
import { LoadWorker } from '../src/jobs/load.worker.js';
import { LoadsService } from '../src/jobs/loads.service.js';
import { WorkerModule } from '../src/jobs/worker.module.js';
import { landBatch } from '../src/pipeline/land.js';
import { loadMasterData } from '../src/pipeline/master-data.js';
import { runBatch, UNEXPECTED_FAILURE } from '../src/pipeline/run-batch.js';
import {
  ABANDONED_FAILURE,
  findOrCreateRun,
  setRunStatus,
} from '../src/pipeline/run.js';
import { runStage } from '../src/pipeline/stage.js';
import {
  createScratchDatabase,
  type ScratchDatabase,
} from './support/scratch-database.js';
import {
  createSyntheticExport,
  deltaCsv,
  type SyntheticExport,
} from './support/synthetic-export.js';

const STAGES = ['land', 'parse', 'resolve', 'post', 'match', 'decide'];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Against the real Redis and the real PostgreSQL of docker compose. Some
// tests wait for a retry or for a stopped worker's claim to run out.
describe('loads as background jobs', { timeout: 30_000 }, () => {
  let db: ScratchDatabase;
  let files: SyntheticExport;
  let tenantId: string;
  let config: JobsConfig;
  let queue: Queue<LoadJobData>;
  let started: TestingModule[];
  let loads: LoadsService;

  beforeEach(async () => {
    db = await createScratchDatabase();
    process.env.DATABASE_URL = db.url;
    await migrateUp(db.sequelize);
    tenantId = await ensureTenant(db.sequelize, 'test', 'Test GmbH');
    files = createSyntheticExport();
    config = {
      ...jobsConfig({}),
      // Each test has its own keys in Redis.
      prefix: `test_${randomBytes(6).toString('hex')}`,
      exportDir: files.dir,
      attempts: 6,
      backoffMs: 150,
      lockDurationMs: 1000,
      busyDelayMs: 200,
    };
    queue = new Queue(LOAD_QUEUE, {
      connection: config.connection,
      prefix: config.prefix,
    });
    started = [];
    loads = (await start(JobsModule)).get(LoadsService);
  });

  afterEach(async () => {
    for (const moduleRef of started) {
      await moduleRef.close();
    }
    await queue.obliterate({ force: true });
    await queue.close();
    delete process.env.DATABASE_URL;
    files.remove();
    await db.drop();
  });

  async function start(
    module: typeof JobsModule | typeof WorkerModule,
    settings: JobsConfig = config,
  ) {
    const moduleRef = await Test.createTestingModule({ imports: [module] })
      .overrideProvider(JOBS_CONFIG)
      .useValue(settings)
      .compile();
    await moduleRef.init();
    started.push(moduleRef);
    return moduleRef;
  }

  const select = <Row extends object>(sql: string) =>
    db.sequelize.query<Row>(sql, { type: QueryTypes.SELECT });

  async function run(batch = 'base') {
    const [row] = await select<{ status: string; error: string | null }>(
      `SELECT status, error FROM import_run WHERE batch = '${batch}'`,
    );
    return row as { status: string; error: string | null } | undefined;
  }

  async function stages() {
    const rows = await select<{
      stage: string;
      status: string;
      finished_at: Date | null;
    }>(
      `SELECT stage, status, finished_at FROM run_stage
       ORDER BY array_position(ARRAY['land','parse','resolve','post','match','decide'], stage)`,
    );
    return rows;
  }

  async function until(
    what: string,
    condition: () => Promise<boolean>,
    timeoutMs = 15_000,
  ) {
    const deadline = Date.now() + timeoutMs;
    while (!(await condition())) {
      if (Date.now() > deadline) {
        throw new Error(`timed out waiting until ${what}`);
      }
      await sleep(25);
    }
  }

  const done = (batch = 'base') =>
    until(
      `${batch} is done`,
      async () => (await run(batch))?.status === 'done',
    );

  const jobGone = (batch = 'base') =>
    until(
      'the job has left the queue',
      async () =>
        (await queue.getJob(loadJobId(tenantId, batch))) === undefined,
    );

  // Makes the master-data stage fail in a way no rule foresees.
  const breakParse = () =>
    db.sequelize.query(
      `ALTER TABLE partner ADD CONSTRAINT test_refuse CHECK (name <> 'Prüfstand Süd GmbH') NOT VALID`,
    );
  const repairParse = () =>
    db.sequelize.query('ALTER TABLE partner DROP CONSTRAINT test_refuse');

  it('loads a queued batch through every stage', async () => {
    await start(WorkerModule);

    const result = await loads.start(tenantId, 'base');

    expect(result).toEqual({ jobId: `load_${tenantId}_base`, queued: true });
    await done();
    expect((await stages()).map((row) => [row.stage, row.status])).toEqual(
      STAGES.map((stage) => [stage, 'done']),
    );
    // The run in the database is the record; the job is not kept.
    await jobGone();
  });

  it('queues a batch once, however often it is started', async () => {
    const results = [
      await loads.start(tenantId, 'base'),
      await loads.start(tenantId, 'base'),
    ];

    expect(results.map((result) => result.queued)).toEqual([true, false]);
    expect(await queue.getJobCounts('waiting')).toEqual({ waiting: 1 });
  });

  it('puts nothing of the export into the queue', async () => {
    await loads.start(tenantId, 'base');

    const job = await queue.getJob(loadJobId(tenantId, 'base'));

    expect(job?.data).toEqual({ tenantId, batch: 'base' });
  });

  it.each([['base.csv'], ['../base'], ['']])(
    'refuses %j as the name of a batch',
    async (batch) => {
      await expect(loads.start(tenantId, batch)).rejects.toThrow(RangeError);
      expect(await queue.getJobCounts('waiting')).toEqual({ waiting: 0 });
    },
  );

  describe('when an attempt fails', () => {
    it('tries again, and continues at the stage that failed', async () => {
      await breakParse();
      await start(WorkerModule);
      await loads.start(tenantId, 'base');
      await until('the first attempt has failed', async () =>
        (await stages()).some(
          (row) => row.stage === 'parse' && row.status === 'failed',
        ),
      );
      const [landed] = await stages();

      await repairParse();
      await done();

      const after = await stages();
      expect(after.map((row) => row.status)).toEqual(STAGES.map(() => 'done'));
      // Landing was not repeated.
      expect(after[0].finished_at).toEqual(landed.finished_at);
      // Two partners, three invoices, one rate, two accounts, two payments.
      const [rows] = await select<{ files: number; rows: number }>(
        `SELECT (SELECT count(*) FROM source_file)::int AS files,
                (SELECT count(*) FROM raw_record)::int AS rows`,
      );
      expect(rows).toEqual({ files: 5, rows: 10 });
      expect((await run())?.error).toBeNull();
    });

    it('gives up after the last attempt, says so, and can be started again', async () => {
      await breakParse();
      await start(WorkerModule, { ...config, attempts: 2, backoffMs: 50 });
      await loads.start(tenantId, 'base');

      await jobGone();

      expect(await run()).toEqual({
        status: 'failed',
        error: UNEXPECTED_FAILURE,
      });
      await repairParse();
      expect((await loads.start(tenantId, 'base')).queued).toBe(true);
      await done();
    });

    it('does not try again when the file is at fault', async () => {
      files.write('bank_transactions.json', 'not a bank statement');
      // A retry would keep the job in the queue for seconds.
      await start(WorkerModule, { ...config, backoffMs: 5_000 });
      await loads.start(tenantId, 'base');

      await until(
        'the run has failed',
        async () => (await run())?.status === 'failed',
      );
      await jobGone();

      expect((await run())?.error).toMatch(
        /^bank_transactions\.json could not be read as a bank statement/,
      );
      const landing = (await stages()).filter((row) => row.stage === 'land');
      expect(landing.map((row) => row.status)).toEqual(['failed']);
    });
  });

  it('takes a load over from a worker that stopped in the middle of it', async () => {
    // A worker that does two stages and then never answers again, as if
    // its process had been killed during the third.
    const stopped = new Worker<LoadJobData>(
      LOAD_QUEUE,
      async () => {
        const importRun = await findOrCreateRun(db.sequelize, tenantId, 'base');
        await setRunStatus(db.sequelize, tenantId, importRun.id, 'running');
        await runStage(db.sequelize, tenantId, importRun.id, 'land', () =>
          landBatch(db.sequelize, tenantId, importRun.id, files.dir, 'base'),
        );
        await runStage(db.sequelize, tenantId, importRun.id, 'parse', () =>
          loadMasterData(db.sequelize, tenantId),
        );
        await runStage(
          db.sequelize,
          tenantId,
          importRun.id,
          'resolve',
          () => new Promise(() => undefined),
        );
      },
      {
        connection: config.connection,
        prefix: config.prefix,
        lockDuration: config.lockDurationMs,
        // As every worker of an installation: the workers share one timer
        // for looking after each other, set by whichever looked last.
        stalledInterval: config.lockDurationMs,
      },
    );
    await loads.start(tenantId, 'base');
    await until('the third stage is running', async () =>
      (await stages()).some(
        (row) => row.stage === 'resolve' && row.status === 'running',
      ),
    );
    const before = await stages();
    await stopped.close(true);
    expect((await run())?.status).toBe('running');

    await start(WorkerModule);
    await done();

    const after = await stages();
    expect(after.map((row) => row.status)).toEqual(STAGES.map(() => 'done'));
    // The two finished stages were not done again.
    expect(after[0].finished_at).toEqual(before[0].finished_at);
    expect(after[1].finished_at).toEqual(before[1].finished_at);
    const [counts] = await select<{ partners: number; invoices: number }>(
      `SELECT (SELECT count(*) FROM partner)::int AS partners,
              (SELECT count(*) FROM invoice)::int AS invoices`,
    );
    expect(counts).toEqual({ partners: 2, invoices: 3 });
  });

  it('stops a load that is interrupted too often, and says so', async () => {
    // Two workers in a row that take the load and never answer again.
    const stopsAfterTaking = () =>
      new Worker<LoadJobData>(
        LOAD_QUEUE,
        async () => {
          const importRun = await findOrCreateRun(
            db.sequelize,
            tenantId,
            'base',
          );
          await setRunStatus(db.sequelize, tenantId, importRun.id, 'running');
          await new Promise(() => undefined);
        },
        {
          connection: config.connection,
          prefix: config.prefix,
          lockDuration: config.lockDurationMs,
          stalledInterval: config.lockDurationMs,
          maxStalledCount: 1,
        },
      );
    const active = async () =>
      (await (await queue.getJob(loadJobId(tenantId, 'base')))?.getState()) ===
      'active';
    const first = stopsAfterTaking();
    await loads.start(tenantId, 'base');
    await until('the first worker has the load', active);
    await first.close(true);
    const second = stopsAfterTaking();
    await until(
      'the second worker has taken it over',
      async () =>
        (await active()) &&
        ((await queue.getJob(loadJobId(tenantId, 'base')))?.stalledCounter ??
          0) >= 1,
    );
    await second.close(true);

    // One takeover is allowed here; this would be the second.
    await start(WorkerModule, { ...config, attempts: 1 });
    await jobGone();
    await until(
      'the run is recorded as failed',
      async () => (await run())?.status === 'failed',
    );

    expect((await run())?.error).toBe(ABANDONED_FAILURE);
    expect((await loads.start(tenantId, 'base')).queued).toBe(true);
    await done();
  });

  describe('one load per tenant at a time', () => {
    it('waits while another load of the tenant runs, without counting an attempt', async () => {
      let release: () => void = () => undefined;
      const other = withTenantLock(
        db.sequelize,
        tenantId,
        () => new Promise<void>((resolve) => (release = resolve)),
      );
      await start(WorkerModule);
      await loads.start(tenantId, 'base');
      const job = await queue.getJob(loadJobId(tenantId, 'base'));

      await until(
        'the job waits',
        async () => (await job?.getState()) === 'delayed',
      );
      await sleep(3 * config.busyDelayMs);
      expect(await run()).toBeUndefined();

      release();
      await other;
      await done();
      expect((await run())?.error).toBeNull();
    });

    it('lets another tenant load at the same time', async () => {
      const other = await ensureTenant(db.sequelize, 'other', 'Other GmbH');
      let release: () => void = () => undefined;
      const held = withTenantLock(
        db.sequelize,
        other,
        () => new Promise<void>((resolve) => (release = resolve)),
      );
      await start(WorkerModule);

      await loads.start(tenantId, 'base');
      await done();

      release();
      await held;
    });

    it('gives the lock back when the work ends or fails', async () => {
      const first = await withTenantLock(db.sequelize, tenantId, () =>
        Promise.resolve('value'),
      );
      await expect(
        withTenantLock(db.sequelize, tenantId, () =>
          Promise.reject(new Error('stopped')),
        ),
      ).rejects.toThrow('stopped');
      const inside = await withTenantLock(db.sequelize, tenantId, () =>
        withTenantLock(db.sequelize, tenantId, () => Promise.resolve('never')),
      );

      expect(first).toEqual({ acquired: true, value: 'value' });
      expect(inside).toEqual({ acquired: true, value: { acquired: false } });
    });
  });

  describe('the order of the exports', () => {
    it('refuses a later export before the first, with a reason, and does not retry', async () => {
      files.write('invoices_delta_2026-10-31.csv', deltaCsv());
      await start(WorkerModule, { ...config, backoffMs: 5_000 });

      await loads.start(tenantId, 'delta-2026-10-31');
      await until(
        'the run has failed',
        async () => (await run('delta-2026-10-31'))?.status === 'failed',
      );
      await jobGone('delta-2026-10-31');

      expect((await run('delta-2026-10-31'))?.error).toBe(
        'delta-2026-10-31 can only be loaded after base.',
      );
      expect(await stages()).toEqual([]);
    });

    it('loads it once the first is done', async () => {
      files.write('invoices_delta_2026-10-31.csv', deltaCsv());
      await start(WorkerModule);
      await loads.start(tenantId, 'base');
      await done();

      await loads.start(tenantId, 'delta-2026-10-31');

      await done('delta-2026-10-31');
    });
  });

  it('leaves it to the landing stage to report a folder that is not there', async () => {
    await expect(
      runBatch(db.sequelize, tenantId, `${files.dir}/missing`, 'base'),
    ).rejects.toMatchObject({ code: 'export_folder_missing' });
    expect((await stages()).map((row) => [row.stage, row.status])).toEqual([
      ['land', 'failed'],
    ]);
  });

  it('reports a statement with several transactions on one line, in words', async () => {
    files.write(
      'bank_transactions.json',
      JSON.stringify({
        transactions: [{ id: 'TX1' }, { id: 'TX2' }],
      }),
    );

    await expect(
      runBatch(db.sequelize, tenantId, files.dir, 'base'),
    ).rejects.toMatchObject({
      code: 'several_transactions_on_one_line',
      message:
        'bank_transactions.json has several transactions on one line. Each must start on a line of its own, as the bank writes it.',
    });
  });

  describe('the worker and the schema', () => {
    it('waits until the application has applied the migrations', async () => {
      const empty = await createScratchDatabase();
      try {
        const gate = new SchemaGate(empty.sequelize);

        const ready = gate.ready({ attempts: 200, intervalMs: 25 });
        await sleep(100);
        await migrateUp(empty.sequelize);

        await expect(ready).resolves.toBeUndefined();
      } finally {
        await empty.drop();
      }
    });

    it('stops with a reason when the schema never becomes current', async () => {
      const empty = await createScratchDatabase();
      try {
        const gate = new SchemaGate(empty.sequelize);

        await expect(
          gate.ready({ attempts: 2, intervalMs: 10 }),
        ).rejects.toThrow(
          /^The database schema is not current\. Start the application first/,
        );
      } finally {
        await empty.drop();
      }
    });

    it('does not take a schema that lacks the newest migration for current', async () => {
      await db.sequelize.query(
        `DELETE FROM "SequelizeMeta" WHERE name =
           (SELECT max(name) FROM "SequelizeMeta")`,
      );
      const gate = new SchemaGate(db.sequelize);

      await expect(gate.ready({ attempts: 1, intervalMs: 1 })).rejects.toThrow(
        /not current/,
      );
    });

    it('logs it, and goes on, when a given-up load cannot be recorded', async () => {
      const moduleRef = await start(WorkerModule);
      const lines: unknown[][] = [];
      moduleRef.useLogger({
        log: () => undefined,
        warn: () => undefined,
        error: (...line: unknown[]) => lines.push(line),
      });
      // Reached in: the database refusing this write cannot be provoked
      // through the queue. A tenant id that is no id makes it refuse.
      const worker = moduleRef.get(LoadWorker) as unknown as {
        giveUp(data: LoadJobData): Promise<void>;
      };

      await expect(
        worker.giveUp({ tenantId: 'not-an-id', batch: 'base' }),
      ).resolves.toBeUndefined();

      expect(JSON.stringify(lines)).toContain(
        'Could not record a load as given up',
      );
      expect(JSON.stringify(lines)).not.toContain('not-an-id');
    });

    it('logs a lost connection to the queue by its kind only', async () => {
      const moduleRef = await start(WorkerModule);
      const lines: unknown[][] = [];
      moduleRef.useLogger({
        log: () => undefined,
        warn: () => undefined,
        error: (...line: unknown[]) => lines.push(line),
      });
      // Reached in: the error cannot be provoked without stopping Redis.
      const worker = (
        moduleRef.get(LoadWorker) as unknown as { worker: Worker }
      ).worker;

      worker.emit('error', new RangeError('SECRET'));

      expect(JSON.stringify(lines)).toContain('RangeError');
      expect(JSON.stringify(lines)).not.toContain('SECRET');
    });
  });

  describe('queueing from the command line', () => {
    const lines: string[] = [];
    const print = (line: string) => lines.push(line);
    const env = { TENANT_SLUG: 'test', TENANT_NAME: 'Test GmbH' };

    beforeEach(() => {
      lines.length = 0;
    });

    it('queues the batch for the tenant of this installation', async () => {
      const code = await queueLoad(db.sequelize, loads, 'base', env, print);

      expect(code).toBe(0);
      expect(lines).toEqual(['Queued the load of base.']);
      expect(await queue.getJob(loadJobId(tenantId, 'base'))).toBeDefined();
    });

    it('says so when the batch is already queued', async () => {
      await queueLoad(db.sequelize, loads, 'base', env, print);

      const code = await queueLoad(db.sequelize, loads, 'base', env, print);

      expect(code).toBe(0);
      expect(lines.at(-1)).toBe(
        'The load of base is already queued or running.',
      );
    });

    it('explains itself when no batch or no such batch is given', async () => {
      expect(await queueLoad(db.sequelize, loads, undefined, env, print)).toBe(
        1,
      );
      expect(
        await queueLoad(db.sequelize, loads, 'everything', env, print),
      ).toBe(1);

      expect(lines).toEqual([
        'Usage: load <batch>, for example: load base',
        '"everything" is not a batch. Use base, or delta-YYYY-MM-DD.',
      ]);
    });

    it('passes on a failure it does not understand', async () => {
      const broken = {
        start: () => Promise.reject(new Error('redis is gone')),
      } as unknown as LoadsService;

      await expect(
        queueLoad(db.sequelize, broken, 'base', env, print),
      ).rejects.toThrow('redis is gone');
    });

    it('knows the one customer of this installation', () => {
      expect(tenantFrom({})).toEqual({
        slug: 'nordlicht',
        name: 'Nordlicht Werkzeuge GmbH',
      });
      expect(tenantFrom(env)).toEqual({ slug: 'test', name: 'Test GmbH' });
    });
  });
});
