import { randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Queue } from 'bullmq';
import { AppModule } from '../src/app.module.js';
import { migrateUp } from '../src/db/migrate.js';
import { ensureTenant } from '../src/db/tenant.js';
import {
  JOBS_CONFIG,
  jobsConfig,
  type JobsConfig,
} from '../src/jobs/jobs.config.js';
import {
  LOAD_QUEUE,
  loadJobId,
  type LoadJobData,
} from '../src/jobs/load.job.js';
import { LoadsService } from '../src/jobs/loads.service.js';
import { runBatch } from '../src/pipeline/run-batch.js';
import {
  createScratchDatabase,
  type ScratchDatabase,
} from './support/scratch-database.js';
import { writeSmallBooks } from './support/small-books.js';
import {
  createSyntheticExport,
  type SyntheticExport,
} from './support/synthetic-export.js';

// Against the real PostgreSQL and Redis of docker compose. No worker runs
// here, so a queued load stays in the queue to be counted.
describe('loading the first export at start', { timeout: 30_000 }, () => {
  let db: ScratchDatabase;
  let files: SyntheticExport;
  let tenantId: string;
  let config: JobsConfig;
  let queue: Queue<LoadJobData>;
  let apps: INestApplication[];

  beforeEach(async () => {
    db = await createScratchDatabase();
    process.env.DATABASE_URL = db.url;
    await migrateUp(db.sequelize);
    tenantId = await ensureTenant(
      db.sequelize,
      'nordlicht',
      'Nordlicht Werkzeuge GmbH',
    );
    files = createSyntheticExport();
    writeSmallBooks(files);
    config = {
      ...jobsConfig({ AUTO_LOAD: 'true' }),
      prefix: `test_${randomBytes(6).toString('hex')}`,
      exportDir: files.dir,
    };
    queue = new Queue(LOAD_QUEUE, {
      connection: config.connection,
      prefix: config.prefix,
    });
    apps = [];
  });

  afterEach(async () => {
    for (const app of apps) {
      await app.close();
    }
    await queue.obliterate({ force: true });
    await queue.close();
    delete process.env.DATABASE_URL;
    files.remove();
    await db.drop();
  });

  /** Starts the application as `main.ts` does, short of listening. */
  async function startApp(
    settings: JobsConfig = config,
    loads?: Partial<LoadsService>,
  ): Promise<void> {
    let builder = Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(JOBS_CONFIG)
      .useValue(settings);
    if (loads !== undefined) {
      builder = builder.overrideProvider(LoadsService).useValue(loads);
    }
    const app = (await builder.compile()).createNestApplication();
    apps.push(app);
    await app.init();
  }

  const queuedJobs = async () => (await queue.getJobs()).map((job) => job.id);

  it('queues the first export when it was never loaded', async () => {
    await startApp();

    expect(await queuedJobs()).toEqual([loadJobId(tenantId, 'base')]);
  });

  it('queues it once, however often the application starts', async () => {
    await startApp();
    await startApp();

    expect(await queuedJobs()).toHaveLength(1);
  });

  it('queues nothing when the first export is already loaded', async () => {
    await runBatch(db.sequelize, tenantId, files.dir, 'base');

    await startApp();

    expect(await queuedJobs()).toEqual([]);
  });

  it('queues nothing unless it is asked to', async () => {
    await startApp({ ...config, autoLoad: false });

    expect(await queuedJobs()).toEqual([]);
  });

  it('queues nothing when the folder cannot be read', async () => {
    await startApp({ ...config, exportDir: `${files.dir}/not-there` });

    expect(await queuedJobs()).toEqual([]);
  });

  it('never queues a later export by itself', async () => {
    await runBatch(db.sequelize, tenantId, files.dir, 'base');
    files.write('invoices_delta_2026-10-31.csv', 'x');

    await startApp();

    expect(await queuedJobs()).toEqual([]);
  });

  it('still starts when the load cannot be queued', async () => {
    const failing = {
      isQueued: () => Promise.resolve(false),
      start: () => Promise.reject(new Error('the queue is away')),
    };

    await expect(startApp(config, failing)).resolves.toBeUndefined();
    expect(await queuedJobs()).toEqual([]);
  });
});
