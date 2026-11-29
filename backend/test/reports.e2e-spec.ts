import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decide } from '../src/decisions/apply.js';
import { migrateUp } from '../src/db/migrate.js';
import { Decision } from '../src/db/models/index.js';
import { ensureTenant, withTenant } from '../src/db/tenant.js';
import { runBatch } from '../src/pipeline/run-batch.js';
import { traceAccount, traceInvoice } from '../src/reports/lineage.js';
import { main } from '../src/reports/main.js';
import { openItems } from '../src/reports/open-items.js';
import { quality } from '../src/reports/quality.js';
import { trialBalance } from '../src/reports/trial-balance.js';
import type { IsoDate } from '../src/core/parse/date.js';
import {
  createScratchDatabase,
  type ScratchDatabase,
} from './support/scratch-database.js';
import {
  createSyntheticExport,
  type SyntheticExport,
} from './support/synthetic-export.js';

const lines = (rows: string[]) => rows.join('\r\n') + '\r\n';

const CHART = lines([
  'account,name,type',
  '1200,Forderungen,asset',
  '1406,Vorsteuer 19,asset',
  '1800,Bank,asset',
  '3300,Verbindlichkeiten,liability',
  '3806,USt 19,liability',
  '4400,Erlöse 19,revenue',
  '6310,Miete,expense',
]);

// K00001 and K00005 are one company listed twice.
const PARTNERS = lines([
  'partner_no,name,type,country,vat_id,iban,email,contact_person,city,created',
  'K00001,Pruefstand Sued GmbH,customer,DE,DE000000001,DE00000000000000000001,,,,',
  'K00005,Pruefstand Sued,customer,DE,DE000000001,DE00000000000000000001,,,,',
  'L00101,Lieferant KG,supplier,DE,DE000000007,DE00000000000000000007,,,,',
]);

// Two customer invoices of 1,190.00 and a supplier's of 119.00 (rent, which
// has an account).
const INVOICES = lines([
  'Rechnungsnr;Partnernr;Datum;Faellig;Waehrung;Netto;USt-Satz;USt;Brutto;Art;Beschreibung;Status',
  'RE-2026-00001;K00001;17.03.2026;01.05.2026;EUR;1.000,00;19;190,00;1.190,00;Rechnung;Testleistung;open',
  'RE-2026-00002;K00005;17.03.2026;01.05.2026;EUR;1.000,00;19;190,00;1.190,00;Rechnung;Testleistung;open',
  'ER-L00101-00001;L00101;19.03.2026;18.04.2026;EUR;100,00;19;19,00;119,00;Rechnung;Miete Lagerhalle;open',
]);

// The first invoice is paid with 10.00 too much.
const BANK = JSON.stringify(
  {
    transactions: [
      {
        id: 'TX1',
        booking_date: '2026-04-01',
        value_date: '2026-04-01',
        amount: '1200.00',
        currency: 'EUR',
        counterparty_name: 'Pruefstand Sued GmbH',
        counterparty_iban: 'DE00000000000000000001',
        reference: 'RE-2026-00001',
      },
    ],
  },
  null,
  1,
);

const JUNE = '2026-06-15' as IsoDate;

describe('the reports', () => {
  let db: ScratchDatabase;
  let files: SyntheticExport;
  let tenantId: string;

  beforeEach(async () => {
    db = await createScratchDatabase();
    await migrateUp(db.sequelize);
    tenantId = await ensureTenant(db.sequelize, 'test', 'Test GmbH');
    files = createSyntheticExport();
    files.write('chart_of_accounts.csv', CHART);
    files.write('partners.csv', PARTNERS);
    files.write('invoices.csv', INVOICES);
    files.write('bank_transactions.json', BANK);
    await runBatch(db.sequelize, tenantId, files.dir, 'base');
  });

  afterEach(async () => {
    files.remove();
    await db.drop();
  });

  describe('the trial balance', () => {
    it('gives every account of the chart what is booked on it', async () => {
      const report = await trialBalance(db.sequelize, tenantId);

      expect(
        report.accounts.map((account) => [
          account.number,
          account.debitCents,
          account.creditCents,
          account.balanceCents,
        ]),
      ).toEqual([
        // Two invoices of 1,190.00; one payment of 1,200.00.
        ['1200', 238000, 120000, 118000],
        ['1406', 1900, 0, 1900],
        ['1800', 120000, 0, 120000],
        ['3300', 0, 11900, -11900],
        ['3806', 0, 38000, -38000],
        ['4400', 0, 200000, -200000],
        ['6310', 10000, 0, 10000],
      ]);
      expect(report.accounts[0]).toMatchObject({
        name: 'Forderungen',
        type: 'asset',
      });
    });

    it('has equal totals', async () => {
      const report = await trialBalance(db.sequelize, tenantId);

      expect(report.debitCents).toBe(369900);
      expect(report.creditCents).toBe(369900);
    });

    it('shows nothing of another tenant', async () => {
      const other = await ensureTenant(db.sequelize, 'other', 'Other GmbH');

      expect(await trialBalance(db.sequelize, other)).toEqual({
        accounts: [],
        debitCents: 0,
        creditCents: 0,
      });
    });
  });

  describe('the open items', () => {
    it('lists what each partner owes and is owed, with its age', async () => {
      const report = await openItems(db.sequelize, tenantId, JUNE);

      expect(report.asOf).toBe('2026-06-15');
      expect(report.receivables.items).toEqual([
        // Paid 10.00 too much: a credit, with no invoice and no due date.
        {
          side: 'receivable',
          partnerNo: 'K00001',
          partnerName: 'Pruefstand Sued GmbH',
          invoiceNo: null,
          dueDate: null,
          daysOverdue: null,
          bucket: 'not_due',
          openCents: -1000,
        },
        // Due on 1 May: 45 days before 15 June.
        {
          side: 'receivable',
          partnerNo: 'K00005',
          partnerName: 'Pruefstand Sued',
          invoiceNo: 'RE-2026-00002',
          dueDate: '2026-05-01',
          daysOverdue: 45,
          bucket: '31_60',
          openCents: 119000,
        },
      ]);
      expect(report.payables.items).toEqual([
        // Due on 18 April: 58 days.
        expect.objectContaining({
          side: 'payable',
          partnerNo: 'L00101',
          invoiceNo: 'ER-L00101-00001',
          daysOverdue: 58,
          bucket: '31_60',
          openCents: 11900,
        }),
      ]);
    });

    it('adds up to the receivables and payables accounts', async () => {
      const report = await openItems(db.sequelize, tenantId, JUNE);
      const balance = await trialBalance(db.sequelize, tenantId);
      const of = (number: string) =>
        balance.accounts.find((account) => account.number === number)
          ?.balanceCents;

      expect(report.receivables.totalCents).toBe(of('1200'));
      expect(report.payables.totalCents).toBe(-(of('3300') as number));
      expect(report.receivables).toMatchObject({
        totalCents: 118000,
        partners: 2,
        byBucket: {
          not_due: -1000,
          '1_30': 0,
          '31_60': 119000,
          '61_90': 0,
          over_90: 0,
        },
      });
    });

    it('counts ages to the day of the last bank transaction when told no day', async () => {
      const report = await openItems(db.sequelize, tenantId);

      expect(report.asOf).toBe('2026-04-01');
      // Nothing is due yet on 1 April.
      expect(report.receivables.byBucket.not_due).toBe(118000);
      expect(report.payables.byBucket.not_due).toBe(11900);
    });

    it('shows a partner listed twice as the one that is kept', async () => {
      const merge = await withTenant(db.sequelize, tenantId, (transaction) =>
        Decision.findOne({ where: { kind: 'partner_merge' }, transaction }),
      );
      await decide(
        db.sequelize,
        tenantId,
        (merge as Decision).id,
        { keep: 'K00001' },
        'finance_lead',
      );

      const report = await openItems(db.sequelize, tenantId, JUNE);

      expect(
        report.receivables.items.map((item) => [
          item.partnerNo,
          item.invoiceNo,
          item.openCents,
        ]),
      ).toEqual([
        ['K00001', 'RE-2026-00002', 119000],
        ['K00001', null, -1000],
      ]);
      expect(report.receivables.partners).toBe(1);
      expect(report.receivables.totalCents).toBe(118000);
    });
  });

  describe('the quality summary', () => {
    it('counts what was loaded, booked and left waiting', async () => {
      const report = await quality(db.sequelize, tenantId);

      expect(
        report.files.map((file) => [
          file.name,
          file.rows,
          file.loaded,
          file.duplicates,
          file.rejected,
        ]),
      ).toEqual(
        expect.arrayContaining([
          ['chart_of_accounts.csv', 7, 7, 0, 0],
          ['partners.csv', 3, 3, 0, 0],
          ['invoices.csv', 3, 3, 0, 0],
          ['bank_transactions.json', 1, 1, 0, 0],
        ]),
      );
      expect(report.files.every((file) => file.batch === 'base')).toBe(true);
      expect(report.files[0].sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(report.invoices).toEqual({
        invoices: 3,
        versions: 3,
        corrections: 0,
        booked: 3,
        waiting: [],
        byRule: [
          { name: 'IN-19', count: 1 },
          { name: 'OUT-19', count: 2 },
        ],
      });
      expect(report.bank).toEqual({
        transactions: 1,
        booked: 1,
        waiting: [],
        byRule: [{ name: 'PAY-OVER', count: 1 }],
        matchedBy: [{ name: 'M-OVER', count: 1 }],
        bookedTotals: [{ currency: 'EUR', cents: 120000, transactions: 1 }],
        waitingTotals: [],
      });
      expect(report.decisions).toEqual([
        { kind: 'overpayments', open: 1, decided: 0 },
        { kind: 'partner_merge', open: 1, decided: 0 },
      ]);
      // Three bookings of three lines and the payment's three.
      expect(report.lineage).toEqual({ lines: 12, traced: 12 });
      expect(report.findings).toContainEqual({
        severity: 'warning',
        code: 'overpayment',
        count: 1,
      });
    });

    it('counts what waits, by reason', async () => {
      files.write(
        'invoices_delta_2026-10-31.csv',
        lines([
          INVOICES.split('\r\n')[0],
          'ER-L00101-00002;L00101;19.03.2026;18.04.2026;EUR;100,00;19;19,00;119,00;Rechnung;Etwas Neues;open',
        ]),
      );
      await runBatch(db.sequelize, tenantId, files.dir, 'delta-2026-10-31');

      const report = await quality(db.sequelize, tenantId);

      expect(report.invoices).toMatchObject({
        invoices: 4,
        booked: 3,
        waiting: [{ name: 'no_account_mapping', count: 1 }],
      });
      expect(report.files.at(-1)).toMatchObject({
        batch: 'delta-2026-10-31',
        name: 'invoices_delta_2026-10-31.csv',
        rows: 1,
        loaded: 1,
      });
    });
  });

  describe('where a number came from', () => {
    it('follows an invoice from its line in the file to its booking and its payment', async () => {
      const trace = await traceInvoice(db.sequelize, tenantId, 'RE-2026-00001');

      expect(trace).toEqual({
        invoiceNo: 'RE-2026-00001',
        partnerNo: 'K00001',
        versions: [
          {
            versionNo: 1,
            sourceStatus: 'open',
            currency: 'EUR',
            grossCents: 119000,
            // The header is line 1.
            source: { file: 'invoices.csv', line: 2 },
            entries: [
              {
                entryDate: '2026-03-17',
                rule: 'OUT-19',
                stands: true,
                lines: [
                  { account: '1200', side: 'debit', cents: 119000 },
                  { account: '4400', side: 'credit', cents: 100000 },
                  { account: '3806', side: 'credit', cents: 19000 },
                ],
              },
            ],
          },
        ],
        payments: [
          {
            txId: 'TX1',
            bookingDate: '2026-04-01',
            cents: 119000,
            rule: 'M-OVER',
            // The transaction's opening brace is on the third line.
            source: { file: 'bank_transactions.json', line: 3 },
          },
        ],
        waitingFor: [],
      });
    });

    it('shows a replaced version with its reversed booking, and why an invoice waits', async () => {
      files.write(
        'invoices_delta_2026-10-31.csv',
        lines([
          INVOICES.split('\r\n')[0],
          'RE-2026-00002;K00005;17.03.2026;01.05.2026;EUR;900,00;19;171,00;1.071,00;Rechnung;Testleistung;corrected',
          'ER-L00101-00002;L00101;19.03.2026;18.04.2026;EUR;100,00;19;19,00;119,00;Rechnung;Etwas Neues;open',
        ]),
      );
      await runBatch(db.sequelize, tenantId, files.dir, 'delta-2026-10-31');

      const corrected = await traceInvoice(
        db.sequelize,
        tenantId,
        'RE-2026-00002',
      );
      const waiting = await traceInvoice(
        db.sequelize,
        tenantId,
        'ER-L00101-00002',
      );

      expect(
        corrected?.versions.map((version) => [
          version.versionNo,
          version.sourceStatus,
          version.grossCents,
          version.source,
          version.entries.map((entry) => [entry.rule, entry.stands]),
        ]),
      ).toEqual([
        [
          1,
          'open',
          119000,
          { file: 'invoices.csv', line: 3 },
          [
            ['OUT-19', false],
            ['REVERSAL', false],
          ],
        ],
        [
          2,
          'corrected',
          107100,
          { file: 'invoices_delta_2026-10-31.csv', line: 2 },
          [['OUT-19', true]],
        ],
      ]);
      expect(waiting).toMatchObject({
        versions: [expect.objectContaining({ entries: [] })],
        waitingFor: ['no_account_mapping'],
      });
    });

    it('knows no invoice of another number, or of another tenant', async () => {
      const other = await ensureTenant(db.sequelize, 'other', 'Other GmbH');

      expect(
        await traceInvoice(db.sequelize, tenantId, 'RE-2026-09999'),
      ).toBeNull();
      expect(
        await traceInvoice(db.sequelize, other, 'RE-2026-00001'),
      ).toBeNull();
    });

    it('lists the lines of an account with what caused each and where it was read', async () => {
      const trace = await traceAccount(db.sequelize, tenantId, '1200');

      expect(trace?.total).toBe(4);
      expect(
        trace?.lines.map((line) => [
          line.entryDate,
          line.rule,
          line.debitCents,
          line.creditCents,
          line.subjectKind,
          line.subject,
          `${line.source.file}:${line.source.line}`,
        ]),
      ).toEqual([
        [
          '2026-03-17',
          'OUT-19',
          119000,
          0,
          'invoice',
          'RE-2026-00001',
          'invoices.csv:2',
        ],
        [
          '2026-03-17',
          'OUT-19',
          119000,
          0,
          'invoice',
          'RE-2026-00002',
          'invoices.csv:3',
        ],
        [
          '2026-04-01',
          'PAY-OVER',
          0,
          119000,
          'bank_transaction',
          'TX1',
          'bank_transactions.json:3',
        ],
        [
          '2026-04-01',
          'PAY-OVER',
          0,
          1000,
          'bank_transaction',
          'TX1',
          'bank_transactions.json:3',
        ],
      ]);
    });

    it('gives the lines a page at a time', async () => {
      const page = await traceAccount(db.sequelize, tenantId, '1200', {
        limit: 2,
        offset: 1,
      });

      expect(page?.total).toBe(4);
      expect(page?.lines.map((line) => line.subject)).toEqual([
        'RE-2026-00002',
        'TX1',
      ]);
    });

    it.each([
      [{ limit: 0 }],
      [{ limit: 501 }],
      [{ limit: 1.5 }],
      [{ offset: -3 }],
      [{ offset: 0.5 }],
    ])('falls back to the first 50 lines for %j', async (page) => {
      const trace = await traceAccount(db.sequelize, tenantId, '1200', page);

      expect(trace?.lines).toHaveLength(4);
    });

    it('tells an account without bookings from one that is not in the chart', async () => {
      await db.sequelize.query(
        `INSERT INTO account (tenant_id, number, name, type, raw_record_id)
         SELECT tenant_id, '7000', 'Leer', 'expense', raw_record_id
         FROM account LIMIT 1`,
      );

      expect(await traceAccount(db.sequelize, tenantId, '7000')).toEqual({
        account: '7000',
        total: 0,
        lines: [],
      });
      expect(await traceAccount(db.sequelize, tenantId, '9999')).toBeNull();
    });
  });

  describe('the results command', () => {
    let out: string;
    const printed: string[] = [];
    const env = () => ({ EXPORT_DIR: files.dir });

    beforeEach(() => {
      out = mkdtempSync(join(tmpdir(), 'results-'));
      printed.length = 0;
    });

    afterEach(() => {
      rmSync(out, { recursive: true, force: true });
    });

    it('writes the results file from a load of its own', async () => {
      const path = join(out, 'results.md');

      const code = await main(env(), path, (line) => printed.push(line));

      expect(code).toBe(0);
      expect(printed).toEqual([`Wrote ${path}`]);
      const text = readFileSync(path, 'utf8');
      expect(text).toContain('14 of 14 checks pass.');
      expect(text).toContain(
        '| 1200 | Forderungen | 2,380.00 | 1,200.00 | 1,180.00 |',
      );
      expect(text).toContain('| **Total** | 1,180.00 | 119.00 |');
      expect(text).toContain('12 of 12 journal lines lead back');
    });

    it('writes the same file every time', async () => {
      const first: string[] = [];
      const second: string[] = [];

      await main(env(), undefined, (line) => first.push(line));
      await main(env(), undefined, (line) => second.push(line));

      expect(second).toEqual(first);
      expect(first[0]).toMatch(/^# Results/);
    });

    it('quotes no row of the export', async () => {
      const text: string[] = [];

      await main(env(), undefined, (line) => text.push(line));

      for (const secret of [
        'Pruefstand',
        'Lieferant KG',
        'DE000000001',
        'RE-2026-00001',
        'TX1',
      ]) {
        expect(text.join('\n')).not.toContain(secret);
      }
    });

    it('says so, and returns 1, when the export cannot be loaded', async () => {
      files.write('bank_transactions.json', 'not a bank statement');
      const text: string[] = [];

      const code = await main(env(), undefined, (line) => text.push(line));

      expect(code).toBe(1);
      expect(text.join('\n')).toContain('## The export could not be loaded');
      expect(text.join('\n')).toContain(
        'bank_transactions.json could not be read as a bank statement',
      );
    });
  });
});
