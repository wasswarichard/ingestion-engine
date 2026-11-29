import { randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { QueryTypes } from 'sequelize';
import { DEFAULT_DATABASE_URL } from '../src/db/database.config.js';
import { migrateUp } from '../src/db/migrate.js';
import { ImportRun, RunStage } from '../src/db/models/index.js';
import { ensureTenant, withTenant } from '../src/db/tenant.js';
import { matchBank } from '../src/pipeline/bank.js';
import { loadInvoices } from '../src/pipeline/invoices.js';
import { landBatch } from '../src/pipeline/land.js';
import { loadMasterData } from '../src/pipeline/master-data.js';
import { postInvoices } from '../src/pipeline/post.js';
import { runBatch, UNEXPECTED_FAILURE } from '../src/pipeline/run-batch.js';
import { findOrCreateRun } from '../src/pipeline/run.js';
import { StageFailure } from '../src/pipeline/stage.js';
import { runChecks, snapshot } from '../src/verify/checks.js';
import { exportDirFrom, main } from '../src/verify/main.js';
import { verifyExport } from '../src/verify/verify.js';
import {
  createScratchDatabase,
  type ScratchDatabase,
} from './support/scratch-database.js';
import {
  createSyntheticExport,
  type SyntheticExport,
} from './support/synthetic-export.js';

const CHART =
  [
    'account,name,type',
    '1200,Forderungen,asset',
    '1406,Vorsteuer 19,asset',
    '1800,Bank,asset',
    '3300,Verbindlichkeiten,liability',
    '3801,USt 7,liability',
    '3806,USt 19,liability',
    '4300,Erlöse 7,revenue',
    '4400,Erlöse 19,revenue',
    '6310,Miete,expense',
  ].join('\r\n') + '\r\n';

const HEADER =
  'Rechnungsnr;Partnernr;Datum;Faellig;Waehrung;Netto;USt-Satz;USt;Brutto;Art;Beschreibung;Status';
const A_OPEN =
  'RE-2026-00001;K00001;17.03.2026;01.05.2026;EUR;1.000,00;19;190,00;1.190,00;Rechnung;Testleistung;open';
const A_CORRECTED =
  'RE-2026-00001;K00001;17.03.2026;01.05.2026;EUR;900,00;19;171,00;1.071,00;Rechnung;Testleistung;corrected';
const B_OPEN =
  'RE-2026-00002;K00001;18.03.2026;02.05.2026;EUR;200,00;7;14,00;214,00;Rechnung;Testleistung;open';
// Held: its description has no expense account.
const C_HELD =
  'ER-L00101-00001;L00101;19.03.2026;18.04.2026;EUR;100,00;19;19,00;119,00;Rechnung;Schulung + Reise;open';

describe('verifying an export', () => {
  let db: ScratchDatabase;
  let files: SyntheticExport;
  let tenantId: string;

  beforeEach(async () => {
    db = await createScratchDatabase();
    await migrateUp(db.sequelize);
    tenantId = await ensureTenant(db.sequelize, 'test', 'Test GmbH');
    files = createSyntheticExport();
    files.write('chart_of_accounts.csv', CHART);
    files.write(
      'invoices.csv',
      [HEADER, A_OPEN, B_OPEN, C_HELD].join('\r\n') + '\r\n',
    );
  });

  afterEach(async () => {
    delete process.env.DATABASE_URL;
    files.remove();
    await db.drop();
  });

  function delta() {
    files.write(
      'invoices_delta_2026-10-31.csv',
      [HEADER, A_CORRECTED, B_OPEN].join('\r\n') + '\r\n',
    );
  }

  async function failing() {
    const checks = await runChecks(db.sequelize);
    return checks.filter((check) => !check.ok).map((check) => check.name);
  }

  // As the owner, with the journal's own triggers switched off: the only
  // way to store what the checks exist to detect.
  async function corrupt(statements: string[]) {
    for (const table of ['journal_entry', 'journal_line']) {
      await db.sequelize.query(`ALTER TABLE ${table} DISABLE TRIGGER USER`);
    }
    for (const statement of statements) {
      await db.sequelize.query(statement, { bind: [tenantId] });
    }
  }

  describe('runBatch', () => {
    it('takes a batch through its stages and marks the run done', async () => {
      const result = await runBatch(db.sequelize, tenantId, files.dir, 'base');

      expect(result.batch).toBe('base');
      expect(result.stages.map((item) => item.stage)).toEqual([
        'land',
        'parse',
        'resolve',
        'post',
        'match',
        'decide',
      ]);
      expect(result.stages[3].counts).toMatchObject({ posted: 2, held: 1 });
      await withTenant(db.sequelize, tenantId, async (transaction) => {
        const run = await ImportRun.findOne({ transaction });
        expect(run).toMatchObject({
          batch: 'base',
          status: 'done',
          error: null,
        });
        expect(run?.finishedAt).toBeInstanceOf(Date);
        const stages = await RunStage.findAll({ transaction });
        expect(stages.map((stage) => stage.status)).toEqual([
          'done',
          'done',
          'done',
          'done',
          'done',
          'done',
        ]);
      });
    });

    it('marks the run failed with a reason the finance lead can read', async () => {
      files.write('fx_rates.csv', 'day,currency\r\n2026-03-17,USD\r\n');

      await expect(
        runBatch(db.sequelize, tenantId, files.dir, 'base'),
      ).rejects.toBeInstanceOf(StageFailure);

      await withTenant(db.sequelize, tenantId, async (transaction) => {
        const run = await ImportRun.findOne({ transaction });
        expect(run).toMatchObject({
          status: 'failed',
          error: 'fx_rates.csv lacks the columns date, rate.',
        });
      });
    });

    it('continues a failed run at the stage that failed', async () => {
      files.write('fx_rates.csv', 'day,currency\r\n2026-03-17,USD\r\n');
      await expect(
        runBatch(db.sequelize, tenantId, files.dir, 'base'),
      ).rejects.toThrow();
      files.write(
        'fx_rates.csv',
        'date,currency,rate\r\n2026-03-17,USD,1.09\r\n',
      );

      const result = await runBatch(db.sequelize, tenantId, files.dir, 'base');

      expect(result.stages[0].counts).toMatchObject({ files: 5 });
      await withTenant(db.sequelize, tenantId, async (transaction) => {
        const runs = await ImportRun.findAll({ transaction });
        expect(runs.map((run) => [run.status, run.error])).toEqual([
          ['done', null],
        ]);
      });
    });

    it('does not repeat the stages of a batch that is done', async () => {
      const first = await runBatch(db.sequelize, tenantId, files.dir, 'base');
      const before = await snapshot(db.sequelize);

      const again = await runBatch(db.sequelize, tenantId, files.dir, 'base');

      expect(again).toEqual(first);
      expect(await snapshot(db.sequelize)).toBe(before);
    });

    it('gives an unexpected error a message without its details', async () => {
      await db.sequelize.query(
        `ALTER TABLE partner ADD CONSTRAINT test_refuse CHECK (name <> 'Prüfstand Süd GmbH') NOT VALID`,
      );

      await expect(
        runBatch(db.sequelize, tenantId, files.dir, 'base'),
      ).rejects.toThrow(/test_refuse/);

      await withTenant(db.sequelize, tenantId, async (transaction) => {
        const run = await ImportRun.findOne({ transaction });
        expect(run).toMatchObject({
          status: 'failed',
          error: UNEXPECTED_FAILURE,
        });
      });
    });
  });

  describe('runChecks', () => {
    it('passes every check after a complete load of both exports', async () => {
      await runBatch(db.sequelize, tenantId, files.dir, 'base');
      delta();
      await runBatch(db.sequelize, tenantId, files.dir, 'delta-2026-10-31');

      const checks = await runChecks(db.sequelize);

      expect(checks.map((check) => [check.name, check.ok])).toEqual([
        ['Every landed file has all of its rows', true],
        ['Every row has an outcome', true],
        ['Every journal entry balances', true],
        ['Every journal entry has at least two lines', true],
        ['Every valid invoice version is booked once, or held, or zero', true],
        ['Every replaced version has had its booking reversed', true],
        ['Every reversal is the mirror image of its entry', true],
        ['Every bank transaction is booked once, or held', true],
        ['The bank account in the books agrees with the statement', true],
        ['Every matched payment is booked in full', true],
        ['An invoice paid in full has nothing left open in the books', true],
        ['Everything that waits is accounted for', true],
        ['Every line on receivables or payables names its partner', true],
      ]);
      const detail = Object.fromEntries(
        checks.map((check) => [check.name, check.detail]),
      );
      expect(detail['Every journal entry balances']).toBe(
        // A 1,190.00, its payment and its reversal, then 1,071.00, and
        // B 214.00.
        '5 entries; debits 4,855.00, credits 4,855.00',
      );
      expect(
        detail['Every valid invoice version is booked once, or held, or zero'],
      ).toBe('3 invoices: 2 booked, 1 held, 0 zero');
      // 9 accounts, 2 partners, 1 rate, 4 invoice versions, 2 transactions.
      expect(detail['Every row has an outcome']).toBe(
        '18 loaded, 1 duplicates, 0 rejected',
      );
      expect(detail['Every bank transaction is booked once, or held']).toBe(
        '2 transactions: 1 booked, 1 held',
      );
      // The payment of 1,190.00 is booked; the 119.00 we paid for the held
      // invoice waits.
      expect(
        detail['The bank account in the books agrees with the statement'],
      ).toBe('booked 1,190.00, account 1800 1,190.00; waiting: EUR -119.00');
      expect(detail['Every matched payment is booked in full']).toBe(
        '1 payments matched to 1 invoices',
      );
      expect(
        detail['Every replaced version has had its booking reversed'],
      ).toBe('1 replaced bookings');
    });

    it('passes on an empty database', async () => {
      expect(await failing()).toEqual([]);
    });

    it('finds a file whose rows are not all there', async () => {
      await runBatch(db.sequelize, tenantId, files.dir, 'base');
      await db.sequelize.query(
        `UPDATE source_file SET row_count = row_count + 1 WHERE kind = 'fx_rates'`,
      );

      const checks = await runChecks(db.sequelize);

      expect(checks[0]).toMatchObject({ ok: false });
      expect(checks[0].detail).toMatch(/^1 violations \(/);
    });

    it('finds rows that were landed and never given an outcome', async () => {
      const run = await findOrCreateRun(db.sequelize, tenantId, 'base');
      await landBatch(db.sequelize, tenantId, run.id, files.dir, 'base');

      expect(await failing()).toEqual(['Every row has an outcome']);
    });

    it('finds valid invoices that are neither booked nor held', async () => {
      const run = await findOrCreateRun(db.sequelize, tenantId, 'base');
      await landBatch(db.sequelize, tenantId, run.id, files.dir, 'base');
      await loadMasterData(db.sequelize, tenantId);
      await loadInvoices(db.sequelize, tenantId);
      await matchBank(db.sequelize, tenantId);

      // The payments wait for invoices that are neither booked nor waiting
      // themselves, which the second check sees from its side.
      expect(await failing()).toEqual([
        'Every valid invoice version is booked once, or held, or zero',
        'Everything that waits is accounted for',
      ]);
    });

    it('finds an invoice that waits for a decision nobody was asked for', async () => {
      await runBatch(db.sequelize, tenantId, files.dir, 'base');
      const other = await ensureTenant(db.sequelize, 'other', 'Other GmbH');
      // Another tenant's decision about the same thing does not count.
      await db.sequelize.query(
        `INSERT INTO decision (tenant_id, kind, subject_key, status)
         SELECT $1, kind, subject_key, status FROM decision`,
        { bind: [other] },
      );
      await db.sequelize.query(`DELETE FROM decision WHERE tenant_id = $1`, {
        bind: [tenantId],
      });

      expect(await failing()).toEqual([
        'Everything that waits is accounted for',
      ]);
    });

    it('finds a replaced version whose booking was not reversed', async () => {
      await runBatch(db.sequelize, tenantId, files.dir, 'base');
      delta();
      const run = await findOrCreateRun(
        db.sequelize,
        tenantId,
        'delta-2026-10-31',
      );
      await landBatch(
        db.sequelize,
        tenantId,
        run.id,
        files.dir,
        'delta-2026-10-31',
      );
      await loadInvoices(db.sequelize, tenantId);

      expect(await failing()).toEqual([
        'Every valid invoice version is booked once, or held, or zero',
        'Every replaced version has had its booking reversed',
      ]);

      await postInvoices(db.sequelize, tenantId);
      expect(await failing()).toEqual([]);
    });

    describe('with the journal’s own safeguards switched off', () => {
      beforeEach(async () => {
        await runBatch(db.sequelize, tenantId, files.dir, 'base');
      });

      it('finds an entry that does not balance', async () => {
        await corrupt([
          `INSERT INTO journal_line (tenant_id, entry_id, line_no, account_id, debit_cents, credit_cents)
           SELECT $1, e.id, 9, a.id, 5, 0
           FROM journal_entry e, account a WHERE a.number = '4400' LIMIT 1`,
        ]);

        expect(await failing()).toEqual(['Every journal entry balances']);
      });

      it('finds an entry with fewer than two lines', async () => {
        await corrupt([
          `INSERT INTO journal_entry (tenant_id, entry_date, rule_id, invoice_version_id, idempotency_key, reverses_id)
           SELECT $1, e.entry_date, 'REVERSAL', e.invoice_version_id, 'empty', NULL
           FROM journal_entry e LIMIT 1`,
        ]);

        expect(await failing()).toEqual([
          'Every journal entry has at least two lines',
          'Every valid invoice version is booked once, or held, or zero',
        ]);
      });

      it('finds a paid invoice with something left on it', async () => {
        await corrupt([
          `INSERT INTO journal_line
             (tenant_id, entry_id, line_no, account_id, debit_cents, credit_cents, partner_id, invoice_id)
           SELECT $1, e.id, n.line_no, a.id, n.debit, n.credit,
                  CASE WHEN a.number = '1200' THEN i.partner_id END,
                  CASE WHEN a.number = '1200' THEN i.id END
           FROM invoice i
           JOIN invoice_version v ON v.invoice_id = i.id
           JOIN journal_entry e ON e.invoice_version_id = v.id
           JOIN (VALUES (8, '1200', 5, 0), (9, '4400', 0, 5))
             AS n (line_no, number, debit, credit) ON true
           JOIN account a ON a.number = n.number
           WHERE i.invoice_no = 'RE-2026-00001'`,
        ]);

        expect(await failing()).toEqual([
          'An invoice paid in full has nothing left open in the books',
        ]);
      });

      it('finds a reversal that is not the mirror of its entry', async () => {
        await corrupt([
          `INSERT INTO journal_entry (tenant_id, entry_date, rule_id, invoice_version_id, idempotency_key, reverses_id)
           SELECT $1, e.entry_date, 'REVERSAL', e.invoice_version_id, 'bad-reversal', e.id
           FROM journal_entry e ORDER BY e.created_at, e.id LIMIT 1`,
          // The same sides as the original instead of the opposite ones.
          `INSERT INTO journal_line (tenant_id, entry_id, line_no, account_id, debit_cents, credit_cents, partner_id, invoice_id)
           SELECT $1, r.id, l.line_no, l.account_id, l.debit_cents, l.credit_cents, l.partner_id, l.invoice_id
           FROM journal_entry r JOIN journal_line l ON l.entry_id = r.reverses_id
           WHERE r.idempotency_key = 'bad-reversal'`,
        ]);

        expect(await failing()).toContain(
          'Every reversal is the mirror image of its entry',
        );
      });

      it('finds a receivables line without a partner', async () => {
        await corrupt([
          `INSERT INTO journal_line (tenant_id, entry_id, line_no, account_id, debit_cents, credit_cents)
           SELECT $1, e.id, 8 + n, a.id, CASE n WHEN 1 THEN 5 ELSE 0 END, CASE n WHEN 1 THEN 0 ELSE 5 END
           FROM (SELECT id FROM journal_entry LIMIT 1) e, account a, generate_series(1, 2) n
           WHERE a.number = '1200'`,
        ]);

        expect(await failing()).toEqual([
          'Every line on receivables or payables names its partner',
        ]);
      });
    });
  });

  describe('verifyExport', () => {
    // Other test files verify at the same time, so each test here names
    // its database and looks for that one.
    const mine = () => `verify_test_${randomBytes(6).toString('hex')}`;
    const exists = async (name: string) => {
      const rows = await db.sequelize.query<{ datname: string }>(
        'SELECT datname FROM pg_database WHERE datname = $1',
        { bind: [name], type: QueryTypes.SELECT },
      );
      return rows.length === 1;
    };

    it('loads both exports into a database of its own, checks them, and removes it', async () => {
      delta();
      const name = mine();
      let existedMeanwhile = false;

      const report = await verifyExport(
        DEFAULT_DATABASE_URL,
        files.dir,
        async () => {
          existedMeanwhile = await exists(name);
        },
        name,
      );

      expect(report.ok).toBe(true);
      expect(report.batches.map((batch) => batch.batch)).toEqual([
        'base',
        'delta-2026-10-31',
      ]);
      expect(report.checks).toHaveLength(14);
      expect(report.checks.at(-1)).toEqual({
        name: 'Loading everything a second time changes nothing',
        ok: true,
        detail: 'every table has the same rows with the same content',
      });
      expect(existedMeanwhile).toBe(true);
      expect(await exists(name)).toBe(false);
      // Nothing was written to the database this test itself uses.
      expect(await snapshot(db.sequelize)).toMatch(/import_run=0:/);
    });

    it('reports a file that cannot be used, and still removes its database', async () => {
      files.write('fx_rates.csv', 'day,currency\r\n2026-03-17,USD\r\n');
      const name = mine();

      const report = await verifyExport(
        DEFAULT_DATABASE_URL,
        files.dir,
        undefined,
        name,
      );

      expect(report).toEqual({
        batches: [],
        checks: [
          {
            name: 'The export can be loaded',
            ok: false,
            detail: 'fx_rates.csv lacks the columns date, rate.',
          },
        ],
        ok: false,
      });
      expect(await exists(name)).toBe(false);
    });

    it('reports an export folder that does not exist', async () => {
      const missing = join(files.dir, 'nowhere');

      const report = await verifyExport(DEFAULT_DATABASE_URL, missing);

      expect(report.ok).toBe(false);
      expect(report.checks[0].detail).toBe(
        `The export folder ${missing} could not be read.`,
      );
    });

    it('reports an incomplete export', async () => {
      rmSync(join(files.dir, 'partners.csv'));

      const report = await verifyExport(DEFAULT_DATABASE_URL, files.dir);

      expect(report.checks[0]).toEqual({
        name: 'The export can be loaded',
        ok: false,
        detail: 'The export is incomplete. Missing: partners.csv.',
      });
    });
  });

  describe('the command', () => {
    it('prints what was loaded and every check, and returns 0', async () => {
      const lines: string[] = [];

      const code = await main({ EXPORT_DIR: files.dir }, (line) =>
        lines.push(line),
      );

      expect(code).toBe(0);
      expect(lines[0]).toBe(`Verifying the export in ${files.dir}`);
      expect(lines).toContain('Batch base');
      expect(lines).toContain(
        '  land     files 5, rows 17, filesAlreadyLanded 0',
      );
      expect(lines.filter((line) => line.startsWith('  PASS  '))).toHaveLength(
        14,
      );
      expect(lines).toContain('  PASS  Every journal entry balances');
      expect(lines).toContain(
        '        3 entries; debits 2,594.00, credits 2,594.00',
      );
      expect(lines.at(-1)).toBe('Result: all 14 checks passed');
    });

    it('prints the failure and returns 1', async () => {
      files.write('fx_rates.csv', 'day,currency\r\n2026-03-17,USD\r\n');
      const lines: string[] = [];

      const code = await main({ EXPORT_DIR: files.dir }, (line) =>
        lines.push(line),
      );

      expect(code).toBe(1);
      expect(lines).toContain('  FAIL  The export can be loaded');
      expect(lines).toContain(
        '        fx_rates.csv lacks the columns date, rate.',
      );
      expect(lines.at(-1)).toBe('Result: 1 of 1 checks FAILED');
    });

    it('looks for the export beside the backend when told nothing', () => {
      expect(exportDirFrom({})).toBe('../export');
      expect(exportDirFrom({ EXPORT_DIR: '/data/export' })).toBe(
        '/data/export',
      );
    });

    it('prints no content of any row', async () => {
      const lines: string[] = [];

      await main({ EXPORT_DIR: files.dir }, (line) => lines.push(line));

      const printed = lines.join('\n');
      for (const secret of [
        'Prüfstand',
        'test.example',
        'RE-2026-00001',
        'K00001',
      ]) {
        expect(printed).not.toContain(secret);
      }
    });
  });
});
