import { QueryTypes } from 'sequelize';
import { migrateUp } from '../src/db/migrate.js';
import { ImportRun } from '../src/db/models/index.js';
import { ensureTenant, withTenant } from '../src/db/tenant.js';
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
  '3801,USt 7,liability',
  '3806,USt 19,liability',
  '4125,EU steuerfrei,revenue',
  '4300,Erlöse 7,revenue',
  '4400,Erlöse 19,revenue',
  '6310,Miete,expense',
  '6825,Beratung,expense',
];

const PARTNERS = [
  'partner_no,name,type,country,vat_id,iban,email,contact_person,city,created',
  'K00001,Inland GmbH,customer,DE,DE000000001,DE00000000000000000001,a@test.example,A,Köln,01.02.2024',
  'K00002,Ausland GmbH,customer,AT,ATU00000002,AT000000000000000002,b@test.example,B,Wien,01.02.2024',
  'L00101,Lieferant KG,supplier,DE,DE000000003,DE00000000000000000003,c@test.example,C,Ulm,01.02.2024',
];

const HEADER =
  'Rechnungsnr;Partnernr;Datum;Faellig;Waehrung;Netto;USt-Satz;USt;Brutto;Art;Beschreibung;Status';

// number; partner; net; rate; vat; gross; and optionally more.
const row = (
  nr: string,
  partner: string,
  net: string,
  rate: string,
  vat: string,
  gross: string,
  extra: Partial<{
    status: string;
    kind: string;
    currency: string;
    description: string;
    date: string;
  }> = {},
) =>
  [
    nr,
    partner,
    extra.date ?? '17.03.2026',
    '01.05.2026',
    extra.currency ?? 'EUR',
    net,
    rate,
    vat,
    gross,
    extra.kind ?? 'Rechnung',
    extra.description ?? 'Testleistung',
    extra.status ?? 'open',
  ].join(';');

const OUT_19 = row(
  'RE-2026-00001',
  'K00001',
  '1.000,00',
  '19',
  '190,00',
  '1.190,00',
);
const OUT_19_CORRECTED = row(
  'RE-2026-00001',
  'K00001',
  '900,00',
  '19',
  '171,00',
  '1.071,00',
  { status: 'corrected' },
);
const OUT_07 = row('RE-2026-00002', 'K00001', '200,00', '7', '14,00', '214,00');
const OUT_EU = row('RE-2026-00003', 'K00002', '500,00', '0', '0,00', '500,00');
const IN_MAPPED = row(
  'ER-L00101-00001',
  'L00101',
  '100,00',
  '19',
  '19,00',
  '119,00',
  { description: 'Miete Lagerhalle' },
);
const IN_UNMAPPED = row(
  'ER-L00101-00002',
  'L00101',
  '300,00',
  '19',
  '57,00',
  '357,00',
  { description: 'Schulung + Reise' },
);
const OFF_BY_A_CENT = row(
  'RE-2026-00004',
  'K00001',
  '1.000,00',
  '19',
  '190,00',
  '1.190,01',
);

describe('stage 4: posting invoices to the journal', () => {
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
      'partners.csv',
      Buffer.from(PARTNERS.join('\r\n') + '\r\n', 'latin1'),
    );
    // 1.2500 USD per EUR on Monday 16 March; none on the weekend before.
    files.write(
      'fx_rates.csv',
      'date,currency,rate\r\n2026-03-13,USD,1.2000\r\n2026-03-16,USD,1.2500\r\n',
    );
  });

  afterEach(async () => {
    files.remove();
    await db.drop();
  });

  function invoices(lines: string[], name = 'invoices.csv') {
    files.write(name, [HEADER, ...lines].join('\r\n') + '\r\n');
  }

  async function loadBase(lines: string[]) {
    invoices(lines);
    const run = await findOrCreateRun(db.sequelize, tenantId, 'base');
    await landBatch(db.sequelize, tenantId, run.id, files.dir, 'base');
    await loadMasterData(db.sequelize, tenantId);
    await loadInvoices(db.sequelize, tenantId);
    return postInvoices(db.sequelize, tenantId);
  }

  async function loadDelta(lines: string[]) {
    await withTenant(db.sequelize, tenantId, (transaction) =>
      ImportRun.update(
        { status: 'done' },
        { where: { batch: 'base' }, transaction },
      ),
    );
    invoices(lines, 'invoices_delta_2026-10-31.csv');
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
    return postInvoices(db.sequelize, tenantId);
  }

  // Every entry of an invoice as "rule: account side cents, ...", oldest first.
  async function entries(invoiceNo: string) {
    const rows = await db.sequelize.query<{ entry: string }>(
      `SELECT e.rule_id || ': ' || string_agg(
                a.number || CASE WHEN l.debit_cents > 0
                                 THEN ' debit ' || l.debit_cents
                                 ELSE ' credit ' || l.credit_cents END,
                ', ' ORDER BY l.line_no) AS entry
       FROM journal_entry e
       JOIN journal_line l ON l.entry_id = e.id
       JOIN account a ON a.id = l.account_id
       JOIN invoice_version v ON v.id = e.invoice_version_id
       JOIN invoice i ON i.id = v.invoice_id
       WHERE i.invoice_no = $1
       GROUP BY e.id, e.rule_id, e.created_at, v.version_no, e.reverses_id
       ORDER BY v.version_no, e.reverses_id IS NOT NULL, e.created_at`,
      { bind: [invoiceNo], type: QueryTypes.SELECT },
    );
    return rows.map((item) => item.entry);
  }

  // The balance of each account that has bookings: debits minus credits.
  async function balances() {
    const rows = await db.sequelize.query<{ number: string; balance: string }>(
      `SELECT a.number, sum(l.debit_cents) - sum(l.credit_cents) AS balance
       FROM journal_line l JOIN account a ON a.id = l.account_id
       GROUP BY a.number ORDER BY a.number`,
      { type: QueryTypes.SELECT },
    );
    return Object.fromEntries(
      rows.map((item) => [item.number, Number(item.balance)]),
    );
  }

  // Open holds as "invoice number: reason".
  async function holds() {
    const rows = await db.sequelize.query<{ hold: string }>(
      `SELECT i.invoice_no || ': ' || h.reason AS hold
       FROM posting_hold h
       JOIN invoice_version v ON v.id = h.invoice_version_id
       JOIN invoice i ON i.id = v.invoice_id
       WHERE h.released_at IS NULL
       ORDER BY 1`,
      { type: QueryTypes.SELECT },
    );
    return rows.map((item) => item.hold);
  }

  async function count(table: string) {
    const [item] = await db.sequelize.query<{ n: string }>(
      `SELECT count(*) AS n FROM ${table}`,
      { type: QueryTypes.SELECT },
    );
    return Number(item.n);
  }

  it('books each kind of invoice by its rule', async () => {
    const counts = await loadBase([OUT_19, OUT_07, OUT_EU, IN_MAPPED]);

    expect(counts).toEqual({ posted: 4, reversed: 0, held: 0, nothing: 0 });
    expect(await entries('RE-2026-00001')).toEqual([
      'OUT-19: 1200 debit 119000, 4400 credit 100000, 3806 credit 19000',
    ]);
    expect(await entries('RE-2026-00002')).toEqual([
      'OUT-07: 1200 debit 21400, 4300 credit 20000, 3801 credit 1400',
    ]);
    expect(await entries('RE-2026-00003')).toEqual([
      'OUT-EU0: 1200 debit 50000, 4125 credit 50000',
    ]);
    expect(await entries('ER-L00101-00001')).toEqual([
      'IN-19: 3300 credit 11900, 6310 debit 10000, 1406 debit 1900',
    ]);
  });

  it('leaves the books balanced, account by account as expected', async () => {
    await loadBase([OUT_19, OUT_07, OUT_EU, IN_MAPPED]);

    const result = await balances();
    expect(result).toEqual({
      '1200': 119000 + 21400 + 50000,
      '1406': 1900,
      '3300': -11900,
      '3801': -1400,
      '3806': -19000,
      '4125': -50000,
      '4300': -20000,
      '4400': -100000,
      '6310': 10000,
    });
    expect(Object.values(result).reduce((sum, value) => sum + value, 0)).toBe(
      0,
    );
  });

  it('puts the date, the source version and partner and invoice on the booking', async () => {
    await loadBase([OUT_19]);

    const [line] = await db.sequelize.query<Record<string, unknown>>(
      `SELECT e.entry_date, e.idempotency_key = 'invoice-version:' || v.id AS keyed,
              i.invoice_no, p.partner_no, r.line_no
       FROM journal_entry e
       JOIN invoice_version v ON v.id = e.invoice_version_id
       JOIN raw_record r ON r.id = v.raw_record_id
       JOIN journal_line l ON l.entry_id = e.id AND l.invoice_id IS NOT NULL
       JOIN invoice i ON i.id = l.invoice_id
       JOIN partner p ON p.id = l.partner_id`,
      { type: QueryTypes.SELECT },
    );
    // From the booking back to the line of the file it came from.
    expect(line).toEqual({
      entry_date: '2026-03-17',
      keyed: true,
      invoice_no: 'RE-2026-00001',
      partner_no: 'K00001',
      line_no: 2,
    });
    const others = await db.sequelize.query(
      `SELECT 1 FROM journal_line l JOIN account a ON a.id = l.account_id
       WHERE a.number NOT IN ('1200', '3300')
         AND (l.partner_id IS NOT NULL OR l.invoice_id IS NOT NULL)`,
      { type: QueryTypes.SELECT },
    );
    expect(others).toEqual([]);
  });

  it('books nothing twice when it is run again', async () => {
    await loadBase([OUT_19, OUT_07, IN_UNMAPPED]);
    const before = [
      await count('journal_entry'),
      await count('journal_line'),
      await count('posting_hold'),
    ];

    const again = await postInvoices(db.sequelize, tenantId);

    expect(again).toEqual({
      posted: 0,
      reversed: 0,
      held: 1,
      nothing: 0,
      held_no_account_mapping: 1,
    });
    expect([
      await count('journal_entry'),
      await count('journal_line'),
      await count('posting_hold'),
    ]).toEqual(before);
  });

  it('exchanges the sides for a credit note', async () => {
    await loadBase([
      row(
        'RE-2026-00005',
        'K00001',
        '-1.000,00',
        '19',
        '-190,00',
        '-1.190,00',
        { kind: 'Gutschrift' },
      ),
    ]);

    expect(await entries('RE-2026-00005')).toEqual([
      'OUT-19: 1200 credit 119000, 4400 debit 100000, 3806 debit 19000',
    ]);
  });

  describe('what waits instead of being booked', () => {
    it('holds a supplier invoice whose description has no account, and books the rest', async () => {
      const counts = await loadBase([IN_MAPPED, IN_UNMAPPED, OUT_19]);

      expect(counts).toEqual({
        posted: 2,
        reversed: 0,
        held: 1,
        nothing: 0,
        held_no_account_mapping: 1,
      });
      expect(await holds()).toEqual(['ER-L00101-00002: no_account_mapping']);
      expect(await entries('ER-L00101-00002')).toEqual([]);
    });

    it('holds an invoice whose gross is a cent off', async () => {
      const counts = await loadBase([OFF_BY_A_CENT]);

      expect(counts).toMatchObject({
        posted: 0,
        held: 1,
        held_gross_off_by_one_cent: 1,
      });
      expect(await holds()).toEqual(['RE-2026-00004: gross_off_by_one_cent']);
    });

    it('holds a dollar invoice dated before the first rate', async () => {
      await loadBase([
        row('RE-2026-00006', 'K00002', '125,00', '0', '0,00', '125,00', {
          currency: 'USD',
          date: '01.03.2026',
        }),
      ]);

      expect(await holds()).toEqual(['RE-2026-00006: no_exchange_rate']);
    });

    it('books a held invoice once a mapping exists, and releases the hold', async () => {
      await loadBase([IN_UNMAPPED]);
      // What a decision of the finance lead will store.
      await withTenant(db.sequelize, tenantId, (transaction) =>
        db.sequelize.query(
          `INSERT INTO account_mapping (tenant_id, description, account_id, source)
           SELECT $1, 'Schulung + Reise', id, 'decision' FROM account WHERE number = '6825'`,
          { bind: [tenantId], transaction },
        ),
      );

      const counts = await postInvoices(db.sequelize, tenantId);

      expect(counts).toEqual({ posted: 1, reversed: 0, held: 0, nothing: 0 });
      expect(await entries('ER-L00101-00002')).toEqual([
        'IN-19: 3300 credit 35700, 6825 debit 30000, 1406 debit 5700',
      ]);
      expect(await holds()).toEqual([]);
      const [released] = await db.sequelize.query<{ n: string }>(
        `SELECT count(*) AS n FROM posting_hold WHERE released_at IS NOT NULL`,
        { type: QueryTypes.SELECT },
      );
      expect(Number(released.n)).toBe(1);
    });

    it('does not replace a mapping the finance lead has decided', async () => {
      await loadBase([IN_MAPPED]);
      await db.sequelize.query(
        `UPDATE account_mapping SET source = 'decision',
           account_id = (SELECT id FROM account WHERE number = '6825')
         WHERE description = 'Miete Lagerhalle'`,
      );

      await postInvoices(db.sequelize, tenantId);

      const [mapping] = await db.sequelize.query<{
        number: string;
        source: string;
      }>(
        `SELECT a.number, m.source FROM account_mapping m
         JOIN account a ON a.id = m.account_id
         WHERE m.description = 'Miete Lagerhalle'`,
        { type: QueryTypes.SELECT },
      );
      expect(mapping).toEqual({ number: '6825', source: 'decision' });
    });

    it('creates built-in mappings only for accounts the chart has', async () => {
      await loadBase([IN_MAPPED]);

      const rows = await db.sequelize.query<{ description: string }>(
        `SELECT description FROM account_mapping ORDER BY 1`,
        { type: QueryTypes.SELECT },
      );
      // Of the thirteen, only the two that map to 6310 and 6825 exist here.
      expect(rows.map((item) => item.description)).toEqual([
        'Miete Lagerhalle',
        'Rechtsberatung Vertrag',
      ]);
    });

    it('books nothing for an invoice of zero and holds nothing', async () => {
      const counts = await loadBase([
        row('RE-2026-00007', 'K00001', '0,00', '19', '0,00', '0,00'),
      ]);

      expect(counts).toEqual({ posted: 0, reversed: 0, held: 0, nothing: 1 });
      expect(await count('journal_entry')).toBe(0);
      expect(await holds()).toEqual([]);
    });
  });

  describe('foreign currency', () => {
    const USD = (date: string) =>
      row('RE-2026-00008', 'K00002', '125,00', '0', '0,00', '125,00', {
        currency: 'USD',
        date,
      });

    async function foreignLine() {
      const [line] = await db.sequelize.query<Record<string, unknown>>(
        `SELECT l.debit_cents, l.original_currency, l.original_cents,
                l.fx_rate_e4, l.fx_rate_date
         FROM journal_line l JOIN account a ON a.id = l.account_id
         WHERE a.number = '1200'`,
        { type: QueryTypes.SELECT },
      );
      return line;
    }

    it('books in EUR at the rate of the invoice date and keeps the original', async () => {
      await loadBase([USD('16.03.2026')]);

      // 125.00 USD at 1.2500 is 100.00 EUR.
      expect(await foreignLine()).toEqual({
        debit_cents: '10000',
        original_currency: 'USD',
        original_cents: '12500',
        fx_rate_e4: 12500,
        fx_rate_date: '2026-03-16',
      });
    });

    it('uses the last rate before a day that has none, and says which', async () => {
      // Sunday 15 March: the rate of Friday the 13th, 1.2000.
      await loadBase([USD('15.03.2026')]);

      // 125.00 USD at 1.2000 is 104.1666..., to 104.17 EUR.
      expect(await foreignLine()).toMatchObject({
        debit_cents: '10417',
        fx_rate_e4: 12000,
        fx_rate_date: '2026-03-13',
      });
    });

    it('stores no original for an invoice in EUR', async () => {
      await loadBase([OUT_19]);

      expect(await foreignLine()).toMatchObject({
        original_currency: null,
        original_cents: null,
        fx_rate_e4: null,
        fx_rate_date: null,
      });
    });
  });

  describe('corrections', () => {
    it('books only the valid version when both arrive together', async () => {
      const counts = await loadBase([OUT_19, OUT_19_CORRECTED]);

      expect(counts).toEqual({ posted: 1, reversed: 0, held: 0, nothing: 0 });
      expect(await entries('RE-2026-00001')).toEqual([
        'OUT-19: 1200 debit 107100, 4400 credit 90000, 3806 credit 17100',
      ]);
    });

    it('reverses the booking when a later export corrects the invoice, and books the correction', async () => {
      await loadBase([OUT_19, OUT_07]);

      const counts = await loadDelta([OUT_19_CORRECTED]);

      expect(counts).toEqual({ posted: 1, reversed: 1, held: 0, nothing: 0 });
      expect(await entries('RE-2026-00001')).toEqual([
        'OUT-19: 1200 debit 119000, 4400 credit 100000, 3806 credit 19000',
        'REVERSAL: 1200 credit 119000, 4400 debit 100000, 3806 debit 19000',
        'OUT-19: 1200 debit 107100, 4400 credit 90000, 3806 credit 17100',
      ]);
      // What remains on the accounts is the corrected invoice plus the
      // untouched second one.
      expect(await balances()).toEqual({
        '1200': 107100 + 21400,
        '3801': -1400,
        '3806': -17100,
        '4300': -20000,
        '4400': -90000,
      });
    });

    it('links the reversal to the entry it cancels, with the same date', async () => {
      await loadBase([OUT_19]);
      await loadDelta([OUT_19_CORRECTED]);

      const [pair] = await db.sequelize.query<Record<string, unknown>>(
        `SELECT r.entry_date = o.entry_date AS same_date,
                r.invoice_version_id = o.invoice_version_id AS same_version,
                r.idempotency_key = 'reversal:' || o.id AS keyed,
                (SELECT count(*) FROM journal_line l WHERE l.entry_id = r.id
                   AND l.partner_id IS NOT NULL AND l.invoice_id IS NOT NULL)::int AS open_item_lines
         FROM journal_entry r JOIN journal_entry o ON o.id = r.reverses_id`,
        { type: QueryTypes.SELECT },
      );
      expect(pair).toEqual({
        same_date: true,
        same_version: true,
        keyed: true,
        open_item_lines: 1,
      });
    });

    it('does not reverse twice', async () => {
      await loadBase([OUT_19]);
      await loadDelta([OUT_19_CORRECTED]);

      const again = await postInvoices(db.sequelize, tenantId);

      expect(again).toEqual({ posted: 0, reversed: 0, held: 0, nothing: 0 });
      expect(await count('journal_entry')).toBe(3);
    });

    it('releases the hold of a version that has been replaced', async () => {
      await loadBase([OFF_BY_A_CENT]);

      await loadDelta([
        row('RE-2026-00004', 'K00001', '1.000,00', '19', '190,00', '1.190,00', {
          status: 'corrected',
        }),
      ]);

      expect(await holds()).toEqual([]);
      expect(await entries('RE-2026-00004')).toEqual([
        'OUT-19: 1200 debit 119000, 4400 credit 100000, 3806 credit 19000',
      ]);
    });

    it('keeps a replaced foreign-currency booking and its reversal at the same rate', async () => {
      await loadBase([
        row('RE-2026-00008', 'K00002', '125,00', '0', '0,00', '125,00', {
          currency: 'USD',
          date: '16.03.2026',
        }),
      ]);
      await loadDelta([
        row('RE-2026-00008', 'K00002', '250,00', '0', '0,00', '250,00', {
          currency: 'USD',
          date: '16.03.2026',
          status: 'corrected',
        }),
      ]);

      expect(await entries('RE-2026-00008')).toEqual([
        'OUT-EU0: 1200 debit 10000, 4125 credit 10000',
        'REVERSAL: 1200 credit 10000, 4125 debit 10000',
        'OUT-EU0: 1200 debit 20000, 4125 credit 20000',
      ]);
      const rates = await db.sequelize.query<{ fx_rate_e4: number }>(
        `SELECT DISTINCT fx_rate_e4 FROM journal_line`,
        { type: QueryTypes.SELECT },
      );
      expect(rates).toEqual([{ fx_rate_e4: 12500 }]);
    });
  });

  it('books nothing at all when something unexpected fails', async () => {
    invoices([OUT_19, OUT_07]);
    const run = await findOrCreateRun(db.sequelize, tenantId, 'base');
    await landBatch(db.sequelize, tenantId, run.id, files.dir, 'base');
    await loadMasterData(db.sequelize, tenantId);
    await loadInvoices(db.sequelize, tenantId);
    await db.sequelize.query(
      `ALTER TABLE journal_line ADD CONSTRAINT test_refuse CHECK (credit_cents <> 1400) NOT VALID`,
    );

    await expect(postInvoices(db.sequelize, tenantId)).rejects.toThrow(
      /test_refuse/,
    );

    expect(await count('journal_entry')).toBe(0);
    expect(await count('journal_line')).toBe(0);
    expect(await count('account_mapping')).toBe(0);
  });
});
