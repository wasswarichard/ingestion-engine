import { randomBytes } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { getConnectionToken } from '@nestjs/sequelize';
import { Test, type TestingModule } from '@nestjs/testing';
import { Queue } from 'bullmq';
import request from 'supertest';
import type { Sequelize } from 'sequelize-typescript';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { migrateUp } from '../src/db/migrate.js';
import { ensureTenant } from '../src/db/tenant.js';
import { TenantContext } from '../src/http/tenant.js';
import {
  JOBS_CONFIG,
  jobsConfig,
  type JobsConfig,
} from '../src/jobs/jobs.config.js';
import { LOAD_QUEUE, type LoadJobData } from '../src/jobs/load.job.js';
import { WorkerModule } from '../src/jobs/worker.module.js';
import { runBatch } from '../src/pipeline/run-batch.js';
import {
  createScratchDatabase,
  type ScratchDatabase,
} from './support/scratch-database.js';
import { INVOICES, lines, writeSmallBooks } from './support/small-books.js';
import {
  createSyntheticExport,
  type SyntheticExport,
} from './support/synthetic-export.js';

const FINANCE = { 'x-role': 'finance_lead' };
const ADVISOR = { 'x-role': 'tax_advisor' };

// The later export: one invoice whose description has no account.
const DELTA = lines([
  INVOICES.split('\r\n')[0],
  'ER-L00101-00002;L00101;19.03.2026;18.04.2026;EUR;100,00;19;19,00;119,00;Rechnung;Etwas Neues;open',
]);

// Against the real PostgreSQL and Redis of docker compose, through HTTP.
describe('the API', { timeout: 30_000 }, () => {
  let db: ScratchDatabase;
  let files: SyntheticExport;
  let tenantId: string;
  let config: JobsConfig;
  let queue: Queue<LoadJobData>;
  let app: NestExpressApplication;
  let modules: TestingModule[];

  beforeEach(async () => {
    db = await createScratchDatabase();
    process.env.DATABASE_URL = db.url;
    await migrateUp(db.sequelize);
    // The same tenant the application looks up for itself.
    tenantId = await ensureTenant(
      db.sequelize,
      'nordlicht',
      'Nordlicht Werkzeuge GmbH',
    );
    files = createSyntheticExport();
    writeSmallBooks(files);
    await runBatch(db.sequelize, tenantId, files.dir, 'base');
    config = {
      ...jobsConfig({}),
      // Each test has its own keys in Redis and its own export folder.
      prefix: `test_${randomBytes(6).toString('hex')}`,
      exportDir: files.dir,
      lockDurationMs: 1000,
    };
    queue = new Queue(LOAD_QUEUE, {
      connection: config.connection,
      prefix: config.prefix,
    });
    modules = [];
    const moduleRef = await start(AppModule);
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app, `${files.dir}/no-interface`);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    for (const moduleRef of modules.slice(1)) {
      await moduleRef.close();
    }
    await queue.obliterate({ force: true });
    await queue.close();
    delete process.env.DATABASE_URL;
    files.remove();
    await db.drop();
  });

  async function start(module: typeof AppModule | typeof WorkerModule) {
    const moduleRef = await Test.createTestingModule({ imports: [module] })
      .overrideProvider(JOBS_CONFIG)
      .useValue(config)
      .compile();
    modules.push(moduleRef);
    return moduleRef;
  }

  const api = () => request(app.getHttpServer());
  const get = (path: string, headers: Record<string, string> = FINANCE) =>
    api().get(`/api${path}`).set(headers);
  const post = (
    path: string,
    body: unknown,
    headers: Record<string, string> = FINANCE,
  ) =>
    api()
      .post(`/api${path}`)
      .set(headers)
      .send(body as object);

  async function decisionId(kind: string): Promise<string> {
    const response = await get('/decisions');
    const found = (
      response.body as { items: { id: string; kind: string }[] }
    ).items.find((decision) => decision.kind === kind);
    if (found === undefined) {
      throw new Error(`no decision of kind ${kind}`);
    }
    return found.id;
  }

  describe('errors', () => {
    it('answers an address that does not exist in the one shape', async () => {
      const response = await get('/nothing-here');

      expect(response.status).toBe(404);
      expect(response.body).toEqual({
        error: { code: 'not_found', message: 'There is no such address.' },
      });
    });

    it('answers a body that is not JSON without repeating it', async () => {
      const response = await api()
        .post('/api/loads')
        .set(FINANCE)
        .set('content-type', 'application/json')
        .send('{"batch": SECRET');

      expect(response.status).toBe(400);
      expect(response.body).toEqual({
        error: {
          code: 'validation_error',
          message: 'The request could not be read.',
        },
      });
    });

    it('tells nothing about a fault of the system', async () => {
      await db.sequelize.query('ALTER TABLE journal_line RENAME TO hidden');

      const response = await get('/books/trial-balance');

      expect(response.status).toBe(500);
      expect(response.body).toEqual({
        error: {
          code: 'internal_error',
          message:
            'Something went wrong on our side. Nothing was changed; please try again.',
        },
      });
      expect(JSON.stringify(response.body)).not.toMatch(
        /journal|relation|SELECT/,
      );
    });
  });

  describe('who may call what', () => {
    const READS_FOR_BOTH = [
      '/books/trial-balance',
      '/books/open-items',
      '/lineage/invoices/RE-2026-00001',
      '/lineage/accounts/1200',
    ];
    const FINANCE_ONLY = ['/quality', '/loads', '/decisions'];

    it.each([...READS_FOR_BOTH, ...FINANCE_ONLY])(
      'refuses %s without a role, and with a role that does not exist',
      async (path) => {
        const none = await api().get(`/api${path}`);
        const unknown = await get(path, { 'x-role': 'administrator' });

        for (const response of [none, unknown]) {
          expect(response.status).toBe(401);
          expect(response.body).toMatchObject({
            error: { code: 'unauthorized' },
          });
        }
      },
    );

    it.each(READS_FOR_BOTH)('lets the tax advisor read %s', async (path) => {
      expect((await get(path, ADVISOR)).status).toBe(200);
      expect((await get(path, FINANCE)).status).toBe(200);
    });

    it.each(FINANCE_ONLY)('keeps %s for the finance lead', async (path) => {
      const advisor = await get(path, ADVISOR);

      expect(advisor.status).toBe(403);
      expect(advisor.body).toEqual({
        error: { code: 'forbidden', message: 'This role may not do that.' },
      });
      expect((await get(path, FINANCE)).status).toBe(200);
    });

    it('does not let the tax advisor start a load or answer a question', async () => {
      const id = await decisionId('overpayments');
      const choice = { choice: { treatment: 'refund' } };

      const attempts = [
        await post('/loads', { batch: 'base' }, ADVISOR),
        await post(`/decisions/${id}/preview`, choice, ADVISOR),
        await post(`/decisions/${id}/answer`, choice, ADVISOR),
      ];

      expect(attempts.map((response) => response.status)).toEqual([
        403, 403, 403,
      ]);
      expect((await get(`/decisions/${id}`)).body).toMatchObject({
        status: 'open',
      });
    });

    it('asks liveness, readiness and the documentation for no role', async () => {
      for (const path of ['/api/health', '/api/ready', '/api/docs-json']) {
        expect((await api().get(path)).status).toBe(200);
      }
    });
  });

  describe('readiness', () => {
    it('says ready when the database and the queue answer', async () => {
      const response = await api().get('/api/ready');

      expect(response.body).toEqual({
        status: 'ready',
        database: 'up',
        queue: 'up',
      });
    });

    it('answers 503 and names the database when it cannot be reached', async () => {
      await app.get<Sequelize>(getConnectionToken()).close();

      const response = await api().get('/api/ready');

      expect(response.status).toBe(503);
      expect(response.body).toEqual({
        error: {
          code: 'unavailable',
          message: 'Not ready: the database cannot be reached.',
        },
      });
      // Liveness does not depend on it.
      expect((await api().get('/api/health')).status).toBe(200);
    });
  });

  describe('the books', () => {
    it('gives the trial balance', async () => {
      const response = await get('/books/trial-balance', ADVISOR);

      expect(response.body).toMatchObject({
        debitCents: 369900,
        creditCents: 369900,
      });
      expect((response.body as { accounts: unknown[] }).accounts[0]).toEqual({
        number: '1200',
        name: 'Forderungen',
        type: 'asset',
        debitCents: 238000,
        creditCents: 120000,
        balanceCents: 118000,
      });
    });

    it('gives the open items as of the day asked for', async () => {
      const response = await get('/books/open-items?asOf=2026-06-15');

      expect(response.body).toMatchObject({
        asOf: '2026-06-15',
        receivables: {
          totalCents: 118000,
          byBucket: { not_due: -1000, '31_60': 119000 },
        },
        payables: { totalCents: 11900 },
      });
    });

    it('gives one page of one side, with the totals of everything', async () => {
      const response = await get(
        '/books/open-items?asOf=2026-06-15&side=receivable&limit=1&offset=1',
      );

      const body = response.body as {
        receivables: {
          count: number;
          totalCents: number;
          items: { invoiceNo: string | null }[];
        };
        payables: { count: number; totalCents: number; items: unknown[] };
      };
      expect(body.receivables).toMatchObject({ count: 2, totalCents: 118000 });
      // The second of the two: the first is the credit of the other partner.
      expect(body.receivables.items.map((item) => item.invoiceNo)).toEqual([
        'RE-2026-00002',
      ]);
      expect(body.payables).toMatchObject({ count: 1, totalCents: 11900 });
      expect(body.payables.items).toEqual([]);
    });

    it('gives the first 25 of a side when no size is named, and everything when no side is', async () => {
      const side = (await get('/books/open-items?side=payable')).body as {
        payables: { items: unknown[] };
        receivables: { items: unknown[] };
      };
      const all = (await get('/books/open-items')).body as {
        payables: { items: unknown[] };
        receivables: { items: unknown[]; count: number };
      };

      expect(side.payables.items).toHaveLength(1);
      expect(side.receivables.items).toEqual([]);
      expect(all.receivables.items).toHaveLength(all.receivables.count);
      expect(all.payables.items).toHaveLength(1);
    });

    it.each([
      ['side=both', 'side'],
      ['side=payable&limit=0', 'limit'],
      ['side=payable&limit=101', 'limit'],
      ['side=payable&offset=-1', 'offset'],
    ])('refuses ?%s, naming the field', async (query, field) => {
      const response = await get(`/books/open-items?${query}`);

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: { code: 'validation_error', details: [{ path: field }] },
      });
    });

    it.each([['15.06.2026'], ['2026-02-30'], ['2026-6-15'], ['']])(
      'refuses %j as a day, naming the field',
      async (asOf) => {
        const response = await get(`/books/open-items?asOf=${asOf}`);

        expect(response.status).toBe(400);
        expect(response.body).toMatchObject({
          error: {
            code: 'validation_error',
            message: 'The request is not valid.',
            details: [{ path: 'asOf' }],
          },
        });
      },
    );
  });

  describe('quality and lineage', () => {
    it('gives the counts of what loaded and what waits', async () => {
      const response = await get('/quality');

      expect(response.body).toMatchObject({
        invoices: { invoices: 3, booked: 3 },
        bank: { transactions: 1, booked: 1 },
        lineage: { lines: 12, traced: 12 },
      });
    });

    it('follows an invoice to its file and line', async () => {
      const response = await get('/lineage/invoices/RE-2026-00001', ADVISOR);

      expect(response.body).toMatchObject({
        invoiceNo: 'RE-2026-00001',
        versions: [{ source: { file: 'invoices.csv', line: 2 } }],
        payments: [{ txId: 'TX1', source: { file: 'bank_transactions.json' } }],
      });
    });

    it('lists the lines of an account a page at a time', async () => {
      const response = await get('/lineage/accounts/1200?limit=2&offset=1');

      expect(response.body).toMatchObject({ account: '1200', total: 4 });
      expect(
        (response.body as { lines: { subject: string }[] }).lines.map(
          (line) => line.subject,
        ),
      ).toEqual(['RE-2026-00002', 'TX1']);
    });

    it.each([
      [
        '/lineage/invoices/RE-2026-09999',
        'There is no invoice of that number.',
      ],
      ['/lineage/accounts/9999', 'The chart has no such account.'],
    ])('answers 404 for %s', async (path, message) => {
      const response = await get(path);

      expect(response.status).toBe(404);
      expect(response.body).toEqual({ error: { code: 'not_found', message } });
    });

    it.each([
      ['/lineage/invoices/RE%202026', 'invoiceNo'],
      ['/lineage/accounts/12', 'number'],
      ['/lineage/accounts/zwölf', 'number'],
      ['/lineage/accounts/1200?limit=0', 'limit'],
      ['/lineage/accounts/1200?limit=501', 'limit'],
      ['/lineage/accounts/1200?limit=many', 'limit'],
      ['/lineage/accounts/1200?offset=-1', 'offset'],
      ['/lineage/accounts/1200?offset=1.5', 'offset'],
    ])('refuses %s, naming the field', async (path, field) => {
      const response = await get(path);

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: { code: 'validation_error', details: [{ path: field }] },
      });
    });
  });

  describe('loads', () => {
    it('lists every batch of the export with its stages', async () => {
      files.write('invoices_delta_2026-10-31.csv', DELTA);

      const response = await get('/loads');

      const loads = response.body as {
        batch: string;
        status: string;
        queued: boolean;
        stages: { stage: string; status: string; counts: object }[];
      }[];
      expect(
        loads.map((load) => [load.batch, load.status, load.queued]),
      ).toEqual([
        ['base', 'done', false],
        ['delta-2026-10-31', 'not_started', false],
      ]);
      expect(
        loads[0].stages.map((stage) => [stage.stage, stage.status]),
      ).toEqual([
        ['land', 'done'],
        ['parse', 'done'],
        ['resolve', 'done'],
        ['post', 'done'],
        ['match', 'done'],
        ['decide', 'done'],
      ]);
      expect(loads[0].stages[2].counts).toMatchObject({ invoices: 3 });
      expect(loads[1].stages).toEqual([]);
    });

    it('queues a load, once, and the worker does it', async () => {
      files.write('invoices_delta_2026-10-31.csv', DELTA);

      const first = await post('/loads', { batch: 'delta-2026-10-31' });
      const second = await post('/loads', { batch: 'delta-2026-10-31' });

      expect([first.status, second.status]).toEqual([202, 202]);
      expect(first.body).toEqual({ batch: 'delta-2026-10-31', queued: true });
      expect(second.body).toEqual({ batch: 'delta-2026-10-31', queued: false });
      const queued = (await get('/loads')).body as {
        batch: string;
        queued: boolean;
      }[];
      expect(queued[1]).toMatchObject({ queued: true, status: 'not_started' });

      await (await start(WorkerModule)).init();
      await expect
        .poll(
          async () =>
            ((await get('/loads')).body as { status: string }[])[1].status,
          { timeout: 15_000, interval: 50 },
        )
        .toBe('done');
    });

    it('queues one load when two requests start it at the same moment', async () => {
      files.write('invoices_delta_2026-10-31.csv', DELTA);

      const responses = await Promise.all([
        post('/loads', { batch: 'delta-2026-10-31' }),
        post('/loads', { batch: 'delta-2026-10-31' }),
      ]);

      expect(responses.map((response) => response.status)).toEqual([202, 202]);
      expect(await queue.getJobCounts('waiting')).toEqual({ waiting: 1 });
    });

    it('refuses to load again what is loaded', async () => {
      const response = await post('/loads', { batch: 'base' });

      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        error: { code: 'conflict', message: 'This batch is already loaded.' },
      });
      expect(await queue.getJobCounts('waiting')).toEqual({ waiting: 0 });
    });

    it('answers 404 for a batch the export does not have', async () => {
      const response = await post('/loads', { batch: 'delta-2026-12-31' });

      expect(response.status).toBe(404);
      expect(response.body).toEqual({
        error: { code: 'not_found', message: 'The export has no such batch.' },
      });
    });

    it.each([
      [{ batch: '../base' }],
      [{ batch: 'everything' }],
      [{ batch: 7 }],
      [{}],
      [[]],
    ])('refuses %j, naming the field', async (body) => {
      const response = await post('/loads', body);

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: { code: 'validation_error' },
      });
      expect(await queue.getJobCounts('waiting')).toEqual({ waiting: 0 });
    });

    it('answers 503 when the export folder cannot be read', async () => {
      files.remove();

      for (const response of [
        await get('/loads'),
        await post('/loads', { batch: 'base' }),
      ]) {
        expect(response.status).toBe(503);
        expect(response.body).toEqual({
          error: {
            code: 'unavailable',
            message: 'The export folder cannot be read.',
          },
        });
      }
    });
  });

  describe('decisions', () => {
    it('lists the questions, and only the open or the answered ones on request', async () => {
      const all = await get('/decisions');
      const decided = await get('/decisions?status=decided');

      type List = {
        total: number;
        open: number;
        items: { kind: string; status: string }[];
      };
      expect(
        (all.body as List).items.map((decision) => [
          decision.kind,
          decision.status,
        ]),
      ).toEqual([
        ['overpayments', 'open'],
        ['partner_merge', 'open'],
      ]);
      expect(all.body).toMatchObject({ total: 2, open: 2 });
      expect(decided.body).toEqual({ total: 0, open: 2, items: [] });
      expect((await get('/decisions?status=open')).body).toMatchObject({
        total: 2,
      });
    });

    it('gives the questions a page at a time, with how many there are', async () => {
      const second = await get('/decisions?limit=1&offset=1');

      expect(second.body).toMatchObject({ total: 2, open: 2 });
      expect(
        (second.body as { items: { kind: string }[] }).items.map(
          (decision) => decision.kind,
        ),
      ).toEqual(['partner_merge']);
      expect((await get('/decisions?offset=5')).body).toMatchObject({
        total: 2,
        items: [],
      });
    });

    it.each([
      ['limit=0', 'limit'],
      ['limit=101', 'limit'],
      ['offset=-1', 'offset'],
      ['limit=many', 'limit'],
    ])('refuses ?%s for the list, naming the field', async (query, field) => {
      const response = await get(`/decisions?${query}`);

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: { details: [{ path: field }] },
      });
    });

    it('refuses a status it does not know', async () => {
      const response = await get('/decisions?status=maybe');

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: {
          details: [{ path: 'status', message: 'Expected open or decided.' }],
        },
      });
    });

    it('gives one question with its evidence, its proposal and its history', async () => {
      const id = await decisionId('partner_merge');

      const response = await get(`/decisions/${id}`);

      expect(response.body).toMatchObject({
        id,
        kind: 'partner_merge',
        subjectKey: 'partner_merge:K00001+K00005',
        status: 'open',
        subject: { partners: ['K00001', 'K00005'] },
        proposal: { keep: 'K00001' },
        choice: null,
        decidedBy: null,
        decidedAt: null,
        answers: [],
        options: {},
      });
    });

    it('offers the expense accounts of the chart for an account question', async () => {
      files.write('invoices_delta_2026-10-31.csv', DELTA);
      await runBatch(db.sequelize, tenantId, files.dir, 'delta-2026-10-31');

      const response = await get(
        `/decisions/${await decisionId('expense_account')}`,
      );

      expect(response.body).toMatchObject({
        subject: { description: 'Etwas Neues', invoices: 1, netCents: 10000 },
        options: { accounts: [{ number: '6310', name: 'Miete' }] },
      });
    });

    it('offers the partners for a payment that names no invoice', async () => {
      // Put there directly: the small export has no such payment.
      await db.sequelize.query(
        `INSERT INTO decision (tenant_id, kind, subject_key, status)
         VALUES ($1, 'unassigned_payment', 'payment:TX9', 'open')`,
        { bind: [tenantId] },
      );

      const response = await get(
        `/decisions/${await decisionId('unassigned_payment')}`,
      );

      expect((response.body as { options: object }).options).toEqual({
        partners: [
          { partnerNo: 'K00001', name: 'Pruefstand Sued GmbH' },
          { partnerNo: 'K00005', name: 'Pruefstand Sued' },
          { partnerNo: 'L00101', name: 'Lieferant KG' },
        ],
      });
    });

    it('shows what an answer would do, and changes nothing', async () => {
      files.write('invoices_delta_2026-10-31.csv', DELTA);
      await runBatch(db.sequelize, tenantId, files.dir, 'delta-2026-10-31');
      const id = await decisionId('expense_account');

      const response = await post(`/decisions/${id}/preview`, {
        choice: { account: '6310' },
      });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        invoicesBooked: 1,
        invoicesReversed: 0,
        paymentsBooked: 0,
        paymentsReversed: 0,
        accounts: [
          { account: '1406', name: 'Vorsteuer 19', before: 1900, after: 3800 },
          {
            account: '3300',
            name: 'Verbindlichkeiten',
            before: -11900,
            after: -23800,
          },
          { account: '6310', name: 'Miete', before: 10000, after: 20000 },
        ],
      });
      expect((await get(`/decisions/${id}`)).body).toMatchObject({
        status: 'open',
        answers: [],
      });
    });

    it('answers a question, books what it unlocks and records who answered', async () => {
      files.write('invoices_delta_2026-10-31.csv', DELTA);
      await runBatch(db.sequelize, tenantId, files.dir, 'delta-2026-10-31');
      const id = await decisionId('expense_account');

      const response = await post(`/decisions/${id}/answer`, {
        choice: { account: '6310' },
      });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ invoicesBooked: 1 });
      const after = (await get(`/decisions/${id}`)).body as {
        decidedAt: string;
      };
      expect(after).toMatchObject({
        status: 'decided',
        choice: { account: '6310' },
        decidedBy: 'finance_lead',
        answers: [
          {
            answerNo: 1,
            choice: { account: '6310' },
            decidedBy: 'finance_lead',
          },
        ],
      });
      expect(Number.isNaN(Date.parse(after.decidedAt))).toBe(false);
      expect((await get('/books/trial-balance')).body).toMatchObject({
        debitCents: 381800,
      });
    });

    it('refuses the same answer twice, and an answer that cannot be used', async () => {
      const id = await decisionId('overpayments');
      await post(`/decisions/${id}/answer`, {
        choice: { treatment: 'refund' },
      });

      const again = await post(`/decisions/${id}/answer`, {
        choice: { treatment: 'refund' },
      });
      const unusable = await post(`/decisions/${id}/answer`, {
        choice: { treatment: 'ignore' },
      });

      expect(again.status).toBe(409);
      expect(again.body).toEqual({
        error: { code: 'conflict', message: 'This is already the answer.' },
      });
      expect(unusable.status).toBe(400);
      expect(unusable.body).toEqual({
        error: {
          code: 'validation_error',
          message: 'The answer cannot be used.',
          details: [
            {
              path: 'choice',
              message: 'This answer cannot be used: unknown_treatment.',
            },
          ],
        },
      });
    });

    it.each([
      [{}, 'choice'],
      [{ choice: 'refund' }, 'choice'],
      [{ choice: null }, 'choice'],
    ])('refuses the body %j, naming the field', async (body, field) => {
      const id = await decisionId('overpayments');

      for (const action of ['preview', 'answer']) {
        const response = await post(`/decisions/${id}/${action}`, body);

        expect(response.status).toBe(400);
        expect(response.body).toMatchObject({
          error: { code: 'validation_error', details: [{ path: field }] },
        });
      }
    });

    it('lists the open questions before the answered ones', async () => {
      const id = await decisionId('overpayments');
      await post(`/decisions/${id}/answer`, {
        choice: { treatment: 'refund' },
      });

      const response = await get('/decisions');

      expect(
        (
          response.body as { items: { kind: string; status: string }[] }
        ).items.map((decision) => [decision.kind, decision.status]),
      ).toEqual([
        ['partner_merge', 'open'],
        ['overpayments', 'decided'],
      ]);
      expect(response.body).toMatchObject({ total: 2, open: 1 });
    });

    it('answers a fault while applying as a fault, and stores nothing', async () => {
      const id = await decisionId('overpayments');
      await db.sequelize.query('ALTER TABLE decision_answer RENAME TO hidden');

      const response = await post(`/decisions/${id}/answer`, {
        choice: { treatment: 'refund' },
      });

      expect(response.status).toBe(500);
      expect(response.body).toMatchObject({
        error: { code: 'internal_error' },
      });
      await db.sequelize.query('ALTER TABLE hidden RENAME TO decision_answer');
      expect((await get(`/decisions/${id}`)).body).toMatchObject({
        status: 'open',
        answers: [],
      });
    });

    it('tells a decision that does not exist from an id that is none', async () => {
      const missing = '00000000-0000-4000-8000-000000000000';
      const choice = { choice: { treatment: 'refund' } };

      expect((await get(`/decisions/${missing}`)).status).toBe(404);
      expect((await post(`/decisions/${missing}/answer`, choice)).status).toBe(
        404,
      );
      expect((await post(`/decisions/${missing}/preview`, choice)).status).toBe(
        404,
      );
      const malformed = await get('/decisions/not-an-id');
      expect(malformed.status).toBe(400);
      expect(malformed.body).toMatchObject({
        error: {
          details: [{ path: 'id', message: 'Expected the id of a decision.' }],
        },
      });
    });

    it('books once when the same answer arrives twice at the same moment', async () => {
      const id = await decisionId('overpayments');
      const choice = { choice: { treatment: 'refund' } };

      const responses = await Promise.all([
        post(`/decisions/${id}/answer`, choice),
        post(`/decisions/${id}/answer`, choice),
      ]);

      expect(
        responses.map((response) => response.status).sort((a, b) => a - b),
      ).toEqual([200, 409]);
      expect((await get(`/decisions/${id}`)).body).toMatchObject({
        answers: [{ answerNo: 1 }],
      });
    });

    it('keeps both when two different answers arrive at the same moment', async () => {
      const id = await decisionId('partner_merge');

      const responses = await Promise.all([
        post(`/decisions/${id}/answer`, { choice: { keep: 'K00001' } }),
        post(`/decisions/${id}/answer`, { choice: { keep: 'K00005' } }),
      ]);

      expect(responses.map((response) => response.status)).toEqual([200, 200]);
      const after = (await get(`/decisions/${id}`)).body as {
        choice: { keep: string };
        answers: { answerNo: number; choice: { keep: string } }[];
      };
      // One after the other: the later one is the current answer.
      expect(after.answers.map((answer) => answer.answerNo)).toEqual([1, 2]);
      expect(after.choice).toEqual(after.answers[1].choice);
      expect(after.answers.map((answer) => answer.choice.keep).sort()).toEqual([
        'K00001',
        'K00005',
      ]);
    });
  });

  it('looks the customer up again after a failed attempt', async () => {
    const context = new TenantContext({
      query: () => Promise.reject(new Error('not yet')),
    } as unknown as Sequelize);
    await expect(context.id()).rejects.toThrow('not yet');

    const working = app.get(TenantContext);

    expect(await working.id()).toBe(tenantId);
    expect(await working.id()).toBe(tenantId);
  });
});
