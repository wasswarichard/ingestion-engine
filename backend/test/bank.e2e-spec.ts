import { QueryTypes } from 'sequelize';
import { migrateUp } from '../src/db/migrate.js';
import { ImportRun } from '../src/db/models/index.js';
import { ensureTenant, withTenant } from '../src/db/tenant.js';
import { matchBank } from '../src/pipeline/bank.js';
import { loadInvoices } from '../src/pipeline/invoices.js';
import { landBatch } from '../src/pipeline/land.js';
import { loadMasterData } from '../src/pipeline/master-data.js';
import { postInvoices } from '../src/pipeline/post.js';
import { findOrCreateRun } from '../src/pipeline/run.js';
import {
  createScratchDatabase,
  type ScratchDatabase,
} from './support/scratch-database.js';
import {
  createSyntheticExport,
  type SyntheticExport,
} from './support/synthetic-export.js';

const CHART = [
  'account,name,type',
  '1200,Forderungen,asset',
  '1406,Vorsteuer 19,asset',
  '1800,Bank,asset',
  '3300,Verbindlichkeiten,liability',
  '3806,USt 19,liability',
  '4400,Erlöse 19,revenue',
  '6310,Miete,expense',
  '6855,Nebenkosten des Geldverkehrs,expense',
];

const HEADER =
  'Rechnungsnr;Partnernr;Datum;Faellig;Waehrung;Netto;USt-Satz;USt;Brutto;Art;Beschreibung;Status';
const invoice = (
  nr: string,
  gross: [string, string, string],
  extra: Partial<{
    description: string;
    status: string;
    currency: string;
  }> = {},
) =>
  `${nr};${nr.startsWith('RE') ? 'K00001' : 'L00101'};17.03.2026;01.05.2026;${extra.currency ?? 'EUR'};${gross[0]};19;${gross[1]};${gross[2]};Rechnung;${extra.description ?? 'Miete Lagerhalle'};${extra.status ?? 'open'}`;

// Two invoices we sent (1,190.00 and 238.00), one we received (119.00),
// and one we received whose description has no account, so it is held.
const A = invoice('RE-2026-00001', ['1.000,00', '190,00', '1.190,00']);
const B = invoice('RE-2026-00002', ['200,00', '38,00', '238,00']);
const C = invoice('ER-L00101-00001', ['100,00', '19,00', '119,00']);
const D_HELD = invoice('ER-L00101-00002', ['300,00', '57,00', '357,00'], {
  description: 'Schulung + Reise',
});

interface Tx {
  id: string;
  amount: string;
  reference: string;
  currency?: string;
  iban?: string;
  date?: string;
}

describe('stage 5: the bank statement', () => {
  let db: ScratchDatabase;
  let files: SyntheticExport;
  let tenantId: string;

  beforeEach(async () => {
    db = await createScratchDatabase();
    await migrateUp(db.sequelize);
    tenantId = await ensureTenant(db.sequelize, 'test', 'Test GmbH');
    files = createSyntheticExport();
    files.write('chart_of_accounts.csv', CHART.join('\r\n') + '\r\n');
    files.write(
      'invoices.csv',
      [HEADER, A, B, C, D_HELD].join('\r\n') + '\r\n',
    );
  });

  afterEach(async () => {
    files.remove();
    await db.drop();
  });

  function statement(transactions: Tx[]) {
    files.write(
      'bank_transactions.json',
      JSON.stringify(
        {
          account_iban: 'DE00000000000000000000',
          currency: 'EUR',
          transactions: transactions.map((tx) => ({
            id: tx.id,
            booking_date: tx.date ?? '2026-04-01',
            value_date: tx.date ?? '2026-04-01',
            amount: tx.amount,
            currency: tx.currency ?? 'EUR',
            counterparty_name: 'Testpartner',
            counterparty_iban: tx.iban ?? 'DE00000000000000000001',
            reference: tx.reference,
          })),
        },
        null,
        1,
      ),
    );
  }

  // Lands the export and runs every stage up to and including the bank.
  async function run(transactions: Tx[]) {
    statement(transactions);
    const importRun = await findOrCreateRun(db.sequelize, tenantId, 'base');
    await landBatch(db.sequelize, tenantId, importRun.id, files.dir, 'base');
    await loadMasterData(db.sequelize, tenantId);
    await loadInvoices(db.sequelize, tenantId);
    await postInvoices(db.sequelize, tenantId);
    return matchBank(db.sequelize, tenantId);
  }

  // The booking of a transaction as "rule: account side cents [invoice]".
  async function booking(txId: string) {
    const rows = await db.sequelize.query<{ entry: string }>(
      `SELECT e.rule_id || ': ' || string_agg(
                a.number || CASE WHEN l.debit_cents > 0
                                 THEN ' debit ' || l.debit_cents
                                 ELSE ' credit ' || l.credit_cents END
                || coalesce(' ' || i.invoice_no, '')
                || CASE WHEN l.partner_id IS NOT NULL AND l.invoice_id IS NULL
                        THEN ' (partner)' ELSE '' END,
                ', ' ORDER BY l.line_no) AS entry
       FROM bank_transaction t
       JOIN journal_entry e ON e.bank_transaction_id = t.id
       JOIN journal_line l ON l.entry_id = e.id
       JOIN account a ON a.id = l.account_id
       LEFT JOIN invoice i ON i.id = l.invoice_id
       WHERE t.tx_id = $1
       GROUP BY e.id, e.rule_id`,
      { bind: [txId], type: QueryTypes.SELECT },
    );
    return rows.map((row) => row.entry);
  }

  // Matches as "transaction -> invoice amount rule".
  async function matches() {
    const rows = await db.sequelize.query<{ m: string }>(
      `SELECT t.tx_id || ' -> ' || i.invoice_no || ' ' || m.amount_cents
              || ' ' || m.rule_id AS m
       FROM payment_match m
       JOIN bank_transaction t ON t.id = m.bank_transaction_id
       JOIN invoice i ON i.id = m.invoice_id
       ORDER BY t.tx_id, i.invoice_no`,
      { type: QueryTypes.SELECT },
    );
    return rows.map((row) => row.m);
  }

  // Open holds as "transaction: reason".
  async function holds() {
    const rows = await db.sequelize.query<{ h: string }>(
      `SELECT t.tx_id || ': ' || h.reason AS h
       FROM posting_hold h JOIN bank_transaction t ON t.id = h.bank_transaction_id
       WHERE h.released_at IS NULL ORDER BY 1`,
      { type: QueryTypes.SELECT },
    );
    return rows.map((row) => row.h);
  }

  // What is open per invoice: the balance of its lines on 1200 or 3300.
  async function openItems() {
    const rows = await db.sequelize.query<{ invoice_no: string; open: string }>(
      `SELECT i.invoice_no, sum(l.debit_cents) - sum(l.credit_cents) AS open
       FROM journal_line l JOIN invoice i ON i.id = l.invoice_id
       GROUP BY i.invoice_no ORDER BY i.invoice_no`,
      { type: QueryTypes.SELECT },
    );
    return Object.fromEntries(
      rows.map((row) => [row.invoice_no, Number(row.open)]),
    );
  }

  async function count(table: string) {
    const [row] = await db.sequelize.query<{ n: string }>(
      `SELECT count(*) AS n FROM ${table}`,
      { type: QueryTypes.SELECT },
    );
    return Number(row.n);
  }

  it('books a payment that names one invoice with its exact amount', async () => {
    const counts = await run([
      { id: 'TX1', amount: '1190.00', reference: 'RE-2026-00001' },
    ]);

    expect(counts).toEqual({
      rows: 1,
      loaded: 1,
      duplicates: 0,
      rejected: 0,
      matched: 1,
      fees: 0,
      held: 0,
      'matched_M-EXACT': 1,
    });
    expect(await booking('TX1')).toEqual([
      'PAY-IN: 1800 debit 119000, 1200 credit 119000 RE-2026-00001',
    ]);
    expect(await matches()).toEqual(['TX1 -> RE-2026-00001 119000 M-EXACT']);
    expect(await openItems()).toMatchObject({
      'RE-2026-00001': 0,
      'RE-2026-00002': 23800,
    });
  });

  it('books a payment we made against the invoice we received', async () => {
    await run([
      {
        id: 'TX1',
        amount: '-119.00',
        reference: 'ER-L00101-00001',
        iban: 'DE00000000000000000002',
      },
    ]);

    expect(await booking('TX1')).toEqual([
      'PAY-OUT: 1800 credit 11900, 3300 debit 11900 ER-L00101-00001',
    ]);
    // Payables: a credit when booked, a debit when paid.
    expect(await openItems()).toMatchObject({ 'ER-L00101-00001': 0 });
  });

  it('reads the number without its hyphen and from inside a sentence', async () => {
    const counts = await run([
      { id: 'TX1', amount: '1190.00', reference: 'RE2026-00001' },
      { id: 'TX2', amount: '238.00', reference: 'Zahlung RE-2026-00002 danke' },
    ]);

    expect(counts).toMatchObject({ matched: 2, 'matched_M-NORM': 2 });
    expect(await matches()).toEqual([
      'TX1 -> RE-2026-00001 119000 M-NORM',
      'TX2 -> RE-2026-00002 23800 M-NORM',
    ]);
  });

  it('splits one payment over the two invoices it names', async () => {
    const counts = await run([
      {
        id: 'TX1',
        amount: '1428.00',
        reference: 'RE-2026-00001 + RE-2026-00002',
      },
    ]);

    expect(counts).toMatchObject({ matched: 1, 'matched_M-SUM': 1 });
    expect(await booking('TX1')).toEqual([
      'PAY-IN: 1800 debit 142800, 1200 credit 119000 RE-2026-00001, 1200 credit 23800 RE-2026-00002',
    ]);
    expect(await matches()).toEqual([
      'TX1 -> RE-2026-00001 119000 M-SUM',
      'TX1 -> RE-2026-00002 23800 M-SUM',
    ]);
  });

  it('books half a payment and leaves the other half open', async () => {
    const counts = await run([
      { id: 'TX1', amount: '595.00', reference: 'RE-2026-00001' },
    ]);

    expect(counts).toMatchObject({ matched: 1, 'matched_M-PART': 1 });
    expect(await booking('TX1')).toEqual([
      'PAY-IN: 1800 debit 59500, 1200 credit 59500 RE-2026-00001',
    ]);
    expect(await openItems()).toMatchObject({ 'RE-2026-00001': 59500 });
  });

  it('settles the invoice when the second half arrives', async () => {
    await run([
      {
        id: 'TX1',
        amount: '595.00',
        reference: 'RE-2026-00001',
        date: '2026-04-01',
      },
      {
        id: 'TX2',
        amount: '595.00',
        reference: 'RE-2026-00001',
        date: '2026-05-01',
      },
    ]);

    expect(await matches()).toEqual([
      'TX1 -> RE-2026-00001 59500 M-PART',
      'TX2 -> RE-2026-00001 59500 M-EXACT',
    ]);
    expect(await openItems()).toMatchObject({ 'RE-2026-00001': 0 });
  });

  it('books an overpayment, keeps the excess as the partner’s credit, and reports it', async () => {
    const counts = await run([
      { id: 'TX1', amount: '1200.00', reference: 'RE-2026-00001' },
    ]);

    expect(counts).toMatchObject({ matched: 1, 'matched_M-OVER': 1 });
    expect(await booking('TX1')).toEqual([
      'PAY-OVER: 1800 debit 120000, 1200 credit 119000 RE-2026-00001, 1200 credit 1000 (partner)',
    ]);
    expect(await openItems()).toMatchObject({ 'RE-2026-00001': 0 });
    const issues = await db.sequelize.query<{ code: string; severity: string }>(
      `SELECT i.code, i.severity FROM issue i
       JOIN bank_transaction t ON t.raw_record_id = i.raw_record_id`,
      { type: QueryTypes.SELECT },
    );
    expect(issues).toEqual([{ code: 'overpayment', severity: 'warning' }]);
  });

  it('books the bank’s own charges to their account', async () => {
    statement([]);
    files.write(
      'bank_transactions.json',
      JSON.stringify({
        account_iban: 'DE00',
        currency: 'EUR',
        transactions: [
          {
            id: 'TX1',
            booking_date: '2026-04-01',
            value_date: '2026-04-01',
            amount: '-10.74',
            currency: 'EUR',
            counterparty_name: 'Testbank',
            counterparty_iban: '',
            reference: 'Kontoführung',
          },
        ],
      }),
    );
    const importRun = await findOrCreateRun(db.sequelize, tenantId, 'base');
    await landBatch(db.sequelize, tenantId, importRun.id, files.dir, 'base');
    await loadMasterData(db.sequelize, tenantId);

    const counts = await matchBank(db.sequelize, tenantId);

    expect(counts).toMatchObject({ matched: 0, fees: 1, held: 0 });
    expect(await booking('TX1')).toEqual([
      'FEE: 1800 credit 1074, 6855 debit 1074',
    ]);
    expect(await matches()).toEqual([]);
  });

  it('holds what no rule can place, each with its reason', async () => {
    const counts = await run([
      { id: 'TX1', amount: '650.46', reference: 'Rechnung' },
      {
        id: 'TX2',
        amount: '1190.00',
        reference: 'RE-2026-00001',
        currency: 'USD',
      },
      { id: 'TX3', amount: '100.00', reference: 'RE-2026-09999' },
      { id: 'TX4', amount: '-357.00', reference: 'ER-L00101-00002' },
      { id: 'TX5', amount: '-1190.00', reference: 'RE-2026-00001' },
      {
        id: 'TX6',
        amount: '1000.00',
        reference: 'RE-2026-00001 + RE-2026-00002',
      },
    ]);

    expect(await holds()).toEqual([
      'TX1: no_invoice_reference',
      'TX2: foreign_currency_payment',
      'TX3: unknown_invoice',
      'TX4: invoice_not_booked',
      'TX5: direction_does_not_fit',
      'TX6: amounts_do_not_add_up',
    ]);
    expect(counts).toMatchObject({
      matched: 0,
      held: 6,
      held_no_invoice_reference: 1,
      held_foreign_currency_payment: 1,
      held_unknown_invoice: 1,
      held_invoice_not_booked: 1,
      held_direction_does_not_fit: 1,
      held_amounts_do_not_add_up: 1,
    });
    expect(await count('journal_entry')).toBe(3);
    expect(await matches()).toEqual([]);
  });

  it('holds a payment when the chart has no bank account', async () => {
    files.write(
      'chart_of_accounts.csv',
      CHART.filter((line) => !line.startsWith('1800')).join('\r\n') + '\r\n',
    );

    await run([{ id: 'TX1', amount: '1190.00', reference: 'RE-2026-00001' }]);

    expect(await holds()).toEqual(['TX1: account_not_in_chart']);
    expect(await matches()).toEqual([]);
  });

  it('books nothing twice when it is run again', async () => {
    await run([
      { id: 'TX1', amount: '1190.00', reference: 'RE-2026-00001' },
      { id: 'TX2', amount: '650.46', reference: 'Rechnung' },
    ]);
    const before = [
      await count('journal_entry'),
      await count('payment_match'),
      await count('posting_hold'),
      await count('bank_transaction'),
    ];

    const again = await matchBank(db.sequelize, tenantId);

    expect(again).toEqual({
      rows: 0,
      loaded: 0,
      duplicates: 0,
      rejected: 0,
      matched: 0,
      fees: 0,
      held: 1,
      held_no_invoice_reference: 1,
    });
    expect([
      await count('journal_entry'),
      await count('payment_match'),
      await count('posting_hold'),
      await count('bank_transaction'),
    ]).toEqual(before);
  });

  it('books a held payment once its invoice is booked, and releases the hold', async () => {
    await run([
      {
        id: 'TX1',
        amount: '-357.00',
        reference: 'ER-L00101-00002',
        iban: 'DE00000000000000000002',
      },
    ]);
    expect(await holds()).toEqual(['TX1: invoice_not_booked']);
    // What the finance lead's decision will store.
    await withTenant(db.sequelize, tenantId, (transaction) =>
      db.sequelize.query(
        `INSERT INTO account_mapping (tenant_id, description, account_id, source)
         SELECT $1, 'Schulung + Reise', id, 'decision' FROM account WHERE number = '6310'`,
        { bind: [tenantId], transaction },
      ),
    );
    await postInvoices(db.sequelize, tenantId);

    const counts = await matchBank(db.sequelize, tenantId);

    expect(counts).toMatchObject({ matched: 1, held: 0 });
    expect(await holds()).toEqual([]);
    expect(await booking('TX1')).toEqual([
      'PAY-OUT: 1800 credit 35700, 3300 debit 35700 ER-L00101-00002',
    ]);
  });

  it('keeps one open hold when the reason changes', async () => {
    await run([{ id: 'TX1', amount: '100.00', reference: 'RE-2026-00003' }]);
    expect(await holds()).toEqual(['TX1: unknown_invoice']);
    // The invoice arrives in the next export, for a different amount than
    // was paid in this export's second invoice reference.
    await withTenant(db.sequelize, tenantId, (transaction) =>
      ImportRun.update(
        { status: 'done' },
        { where: { batch: 'base' }, transaction },
      ),
    );
    files.write(
      'invoices_delta_2026-10-31.csv',
      [
        HEADER,
        invoice('RE-2026-00003', ['50,00', '9,50', '59,50'], {
          currency: 'USD',
        }),
      ].join('\r\n') + '\r\n',
    );
    const delta = await findOrCreateRun(
      db.sequelize,
      tenantId,
      'delta-2026-10-31',
    );
    await landBatch(
      db.sequelize,
      tenantId,
      delta.id,
      files.dir,
      'delta-2026-10-31',
    );
    await loadInvoices(db.sequelize, tenantId);
    await postInvoices(db.sequelize, tenantId);

    await matchBank(db.sequelize, tenantId);

    expect(await holds()).toEqual(['TX1: currency_differs']);
    const [released] = await db.sequelize.query<{ n: string }>(
      `SELECT count(*) AS n FROM posting_hold
       WHERE bank_transaction_id IS NOT NULL AND released_at IS NOT NULL`,
      { type: QueryTypes.SELECT },
    );
    expect(Number(released.n)).toBe(1);
  });

  it('leaves the customer in credit when an invoice is reduced after it was paid', async () => {
    await run([{ id: 'TX1', amount: '1190.00', reference: 'RE-2026-00001' }]);
    await withTenant(db.sequelize, tenantId, (transaction) =>
      ImportRun.update(
        { status: 'done' },
        { where: { batch: 'base' }, transaction },
      ),
    );
    files.write(
      'invoices_delta_2026-10-31.csv',
      [
        HEADER,
        invoice('RE-2026-00001', ['900,00', '171,00', '1.071,00'], {
          status: 'corrected',
        }),
      ].join('\r\n') + '\r\n',
    );
    const delta = await findOrCreateRun(
      db.sequelize,
      tenantId,
      'delta-2026-10-31',
    );
    await landBatch(
      db.sequelize,
      tenantId,
      delta.id,
      files.dir,
      'delta-2026-10-31',
    );
    await loadInvoices(db.sequelize, tenantId);
    await postInvoices(db.sequelize, tenantId);
    await matchBank(db.sequelize, tenantId);

    // 1,190.00 booked and reversed, 1,071.00 booked, 1,190.00 paid.
    expect(await openItems()).toMatchObject({ 'RE-2026-00001': -11900 });
  });

  describe('rows of the statement', () => {
    it('rejects a transaction it cannot use and loads the others', async () => {
      const counts = await run([
        { id: 'TX1', amount: '1190.00', reference: 'RE-2026-00001' },
        { id: 'TX2', amount: '1.190,00', reference: 'RE-2026-00002' },
        { id: 'TX3', amount: '0.00', reference: 'RE-2026-00002' },
      ]);

      expect(counts).toMatchObject({
        rows: 3,
        loaded: 1,
        rejected: 2,
        matched: 1,
      });
      const outcomes = await db.sequelize.query<{ o: string }>(
        `SELECT r.outcome || coalesce(' ' || r.outcome_reason, '') AS o
         FROM raw_record r JOIN source_file f ON f.id = r.source_file_id
         WHERE f.kind = 'bank_transactions' ORDER BY r.line_no`,
        { type: QueryTypes.SELECT },
      );
      expect(outcomes.map((row) => row.o)).toEqual([
        'loaded',
        'rejected amount_invalid',
        'rejected amount_zero',
      ]);
    });

    it('recognises a transaction listed twice, and refuses a contradicting one', async () => {
      const counts = await run([
        { id: 'TX1', amount: '1190.00', reference: 'RE-2026-00001' },
        { id: 'TX1', amount: '1190.00', reference: 'RE-2026-00001' },
        { id: 'TX1', amount: '238.00', reference: 'RE-2026-00002' },
      ]);

      expect(counts).toMatchObject({
        rows: 3,
        loaded: 1,
        duplicates: 1,
        rejected: 1,
        matched: 1,
      });
      expect(await count('bank_transaction')).toBe(1);
      expect(await matches()).toEqual(['TX1 -> RE-2026-00001 119000 M-EXACT']);
    });
  });

  it('books nothing at all when something unexpected fails', async () => {
    statement([
      { id: 'TX1', amount: '1190.00', reference: 'RE-2026-00001' },
      { id: 'TX2', amount: '238.00', reference: 'RE-2026-00002' },
    ]);
    const importRun = await findOrCreateRun(db.sequelize, tenantId, 'base');
    await landBatch(db.sequelize, tenantId, importRun.id, files.dir, 'base');
    await loadMasterData(db.sequelize, tenantId);
    await loadInvoices(db.sequelize, tenantId);
    await postInvoices(db.sequelize, tenantId);
    const before = await count('journal_entry');
    await db.sequelize.query(
      `ALTER TABLE payment_match ADD CONSTRAINT test_refuse CHECK (amount_cents <> 23800) NOT VALID`,
    );

    await expect(matchBank(db.sequelize, tenantId)).rejects.toThrow(
      /test_refuse/,
    );

    expect(await count('journal_entry')).toBe(before);
    expect(await count('payment_match')).toBe(0);
    expect(await count('bank_transaction')).toBe(0);
  });
});
