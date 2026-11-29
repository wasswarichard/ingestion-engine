import { QueryTypes } from 'sequelize';
import { decide, previewDecision } from '../src/decisions/apply.js';
import { migrateUp } from '../src/db/migrate.js';
import { Decision } from '../src/db/models/index.js';
import { ensureTenant, withTenant } from '../src/db/tenant.js';
import { runBatch } from '../src/pipeline/run-batch.js';
import { runChecks, snapshot } from '../src/verify/checks.js';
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
  '1800,Bank,asset',
  '3300,Verbindlichkeiten,liability',
  '3806,USt 19,liability',
  '4120,Drittland,revenue',
  '4125,EU,revenue',
  '4400,Erlöse 19,revenue',
  '6300,Sonstige Aufwendungen,expense',
  '6855,Nebenkosten des Geldverkehrs,expense',
]);

// K00001 and K00005 share VAT id and account. K00006 has no country. Two
// partners begin with "Becker Service".
const PARTNERS = lines([
  'partner_no,name,type,country,vat_id,iban,email,contact_person,city,created',
  'K00001,Pruefstand Sued GmbH,customer,DE,DE000000001,DE00000000000000000001,,,,',
  'K00002,Weber Systeme GmbH,customer,DE,DE000000002,DE00000000000000000002,,,,',
  'K00003,Becker Service GmbH,customer,DE,DE000000003,DE00000000000000000003,,,,',
  'K00004,Becker Service AG,customer,DE,DE000000004,DE00000000000000000004,,,,',
  'K00005,Pruefstand Sued,customer,DE,DE000000001,DE00000000000000000001,,,,',
  'K00006,Ohne Land GmbH,customer,,DE000000006,DE00000000000000000006,,,,',
  'L00101,Lieferant KG,supplier,DE,DE000000007,DE00000000000000000007,,,,',
]);

// 1.2500 on the day of the invoice, 1.1900 on the day of the payment.
const RATES = lines([
  'date,currency,rate',
  '2026-03-17,USD,1.2500',
  '2026-04-01,USD,1.1900',
]);

const HEADER =
  'Rechnungsnr;Partnernr;Datum;Faellig;Waehrung;Netto;USt-Satz;USt;Brutto;Art;Beschreibung;Status';

// 00001: USD 1,487.50, which is EUR 1,190.00 at 1.2500. 00002 and 00003:
// EUR 1,190.00. 00004: zero-rated, to the partner without a country.
const INVOICES = lines([
  HEADER,
  'RE-2026-00001;K00001;17.03.2026;01.05.2026;USD;1.250,00;19;237,50;1.487,50;Rechnung;Testleistung;open',
  'RE-2026-00002;K00002;17.03.2026;01.05.2026;EUR;1.000,00;19;190,00;1.190,00;Rechnung;Testleistung;open',
  'RE-2026-00003;K00002;17.03.2026;01.05.2026;EUR;1.000,00;19;190,00;1.190,00;Rechnung;Testleistung;open',
  'RE-2026-00004;K00006;17.03.2026;01.05.2026;EUR;500,00;0;0,00;500,00;Rechnung;Testleistung;open',
]);

// The later export lowers 00003, which was paid in full, by 119.00.
const DELTA = lines([
  HEADER,
  'RE-2026-00003;K00002;17.03.2026;01.05.2026;EUR;900,00;19;171,00;1.071,00;Rechnung;Testleistung;corrected',
]);

interface Tx {
  id: string;
  date?: string;
  amount: string;
  currency?: string;
  name?: string;
  iban?: string | null;
  reference: string;
}

const TRANSACTIONS: Tx[] = [
  // In dollars, at 1.1900: EUR 1,250.00 arrive for EUR 1,190.00 booked.
  { id: 'TX1', amount: '1487.50', currency: 'USD', reference: 'RE-2026-00001' },
  // 10.00 too much.
  { id: 'TX2', amount: '1200.00', reference: 'RE-2026-00002' },
  { id: 'TX3', amount: '1190.00', reference: 'RE-2026-00003' },
  // No invoice number: one partner fits the name, two fit, none fits.
  { id: 'TX4', amount: '650.46', name: 'Weber Systeme', reference: 'Rechnung' },
  { id: 'TX5', amount: '61.68', name: 'Becker Service', reference: 'Rechnung' },
  {
    id: 'TX6',
    amount: '-81.50',
    name: 'Unbekannt AG',
    iban: null,
    reference: 'Rückerstattung Gutschrift',
  },
];

describe('the other kinds of decision', () => {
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
    files.write('fx_rates.csv', RATES);
    files.write('invoices.csv', INVOICES);
  });

  afterEach(async () => {
    files.remove();
    await db.drop();
  });

  async function load(transactions: Tx[] = TRANSACTIONS) {
    // One line per value, as the bank writes it: a row is known by its line.
    files.write(
      'bank_transactions.json',
      JSON.stringify(
        {
          account_iban: 'DE00',
          currency: 'EUR',
          transactions: transactions.map((tx) => ({
            id: tx.id,
            booking_date: tx.date ?? '2026-04-01',
            value_date: tx.date ?? '2026-04-01',
            amount: tx.amount,
            currency: tx.currency ?? 'EUR',
            counterparty_name: tx.name ?? 'Jemand',
            counterparty_iban:
              tx.iban === undefined ? 'DE00000000000000000009' : tx.iban,
            reference: tx.reference,
          })),
        },
        null,
        1,
      ),
    );
    await runBatch(db.sequelize, tenantId, files.dir, 'base');
  }

  async function decisions() {
    const all = await withTenant(db.sequelize, tenantId, (transaction) =>
      Decision.findAll({ transaction }),
    );
    return all.sort((a, b) => (a.subjectKey < b.subjectKey ? -1 : 1));
  }

  async function decisionFor(subjectKey: string) {
    const found = (await decisions()).find(
      (decision) => decision.subjectKey === subjectKey,
    );
    if (found === undefined) {
      throw new Error(`no decision ${subjectKey}`);
    }
    return found;
  }

  async function answer(subjectKey: string, choice: unknown) {
    const decision = await decisionFor(subjectKey);
    return decide(db.sequelize, tenantId, decision.id, choice, 'finance_lead');
  }

  const select = <Row extends object>(sql: string, bind: unknown[] = []) =>
    db.sequelize.query<Row>(sql, { bind, type: QueryTypes.SELECT });

  // Every booking of a transaction, oldest first, as
  // "rule: account side cents [invoice | (partner number)]".
  async function bookings(txId: string) {
    const rows = await select<{ entry: string }>(
      `SELECT e.rule_id || ': ' || string_agg(
                a.number || CASE WHEN l.debit_cents > 0
                                 THEN ' debit ' || l.debit_cents
                                 ELSE ' credit ' || l.credit_cents END
                || coalesce(' ' || i.invoice_no, ' (' || p.partner_no || ')', ''),
                ', ' ORDER BY l.line_no) AS entry
       FROM bank_transaction t
       JOIN journal_entry e ON e.bank_transaction_id = t.id
       JOIN journal_line l ON l.entry_id = e.id
       JOIN account a ON a.id = l.account_id
       LEFT JOIN invoice i ON i.id = l.invoice_id
       LEFT JOIN partner p ON p.id = l.partner_id
       WHERE t.tx_id = $1
       GROUP BY e.id, e.rule_id, e.created_at
       ORDER BY e.created_at, e.rule_id`,
      [txId],
    );
    return rows.map((row) => row.entry);
  }

  async function holds() {
    const rows = await select<{ h: string }>(
      `SELECT coalesce(t.tx_id, i.invoice_no) || ': ' || h.reason AS h
       FROM posting_hold h
       LEFT JOIN bank_transaction t ON t.id = h.bank_transaction_id
       LEFT JOIN invoice_version v ON v.id = h.invoice_version_id
       LEFT JOIN invoice i ON i.id = v.invoice_id
       WHERE h.released_at IS NULL ORDER BY 1`,
    );
    return rows.map((row) => row.h);
  }

  async function failing() {
    const checks = await runChecks(db.sequelize);
    return checks.filter((check) => !check.ok).map((check) => check.name);
  }

  const NOTHING_BOOKED = {
    invoicesBooked: 0,
    invoicesReversed: 0,
    paymentsBooked: 0,
    paymentsReversed: 0,
    accounts: [],
  };

  it('raises one question per subject, with a proposal only where there is a basis', async () => {
    await load();

    const all = await decisions();

    expect(
      all.map((decision) => [
        decision.subjectKey,
        decision.kind,
        decision.proposal,
      ]),
    ).toEqual([
      ['fx_difference_account', 'fx_difference_account', null],
      ['overpayments', 'overpayments', null],
      ['partner_country:K00006', 'partner_country', { country: 'DE' }],
      ['partner_merge:K00001+K00005', 'partner_merge', { keep: 'K00001' }],
      ['payment:TX4', 'unassigned_payment', { partnerNo: 'K00002' }],
      ['payment:TX5', 'unassigned_payment', null],
      ['payment:TX6', 'unassigned_payment', null],
    ]);
    expect(all.map((decision) => decision.subject)).toEqual([
      { payments: 1, stated: [{ currency: 'USD', cents: 148750 }] },
      { payments: 1, totalCents: 1000 },
      { partnerNo: 'K00006' },
      { partners: ['K00001', 'K00005'] },
      {
        txId: 'TX4',
        bookingDate: '2026-04-01',
        amountCents: 65046,
        currency: 'EUR',
        counterpartyName: 'Weber Systeme',
        reference: 'Rechnung',
        reason: 'no_invoice_reference',
        candidates: ['K00002'],
      },
      expect.objectContaining({ candidates: ['K00003', 'K00004'] }),
      expect.objectContaining({ amountCents: -8150, candidates: [] }),
    ]);
    expect(await holds()).toEqual([
      'RE-2026-00004: zero_rate_needs_foreign_country',
      'TX1: foreign_currency_payment',
      'TX4: no_invoice_reference',
      'TX5: no_invoice_reference',
      'TX6: no_invoice_reference',
    ]);
    expect(await failing()).toEqual([]);
  });

  describe('the account for exchange-rate differences', () => {
    it('books the payment in dollars at the rate of its day, the difference on the account', async () => {
      await load();

      const effect = await answer('fx_difference_account', { account: '6300' });

      expect(effect).toEqual({
        invoicesBooked: 0,
        invoicesReversed: 0,
        paymentsBooked: 1,
        paymentsReversed: 0,
        accounts: [
          // Three invoices of 1,190.00 less the 2,390.00 paid before; then
          // the dollar invoice is settled at its booked 1,190.00.
          {
            account: '1200',
            name: 'Forderungen',
            before: 118000,
            after: -1000,
          },
          // 1,487.50 / 1.1900 = 1,250.00 arrive.
          { account: '1800', name: 'Bank', before: 239000, after: 364000 },
          // 60.00 more than booked: a gain.
          {
            account: '6300',
            name: 'Sonstige Aufwendungen',
            before: 0,
            after: -6000,
          },
        ],
      });
      expect(await bookings('TX1')).toEqual([
        'PAY-IN+FX: 1800 debit 125000, 1200 credit 119000 RE-2026-00001, 6300 credit 6000',
      ]);
      expect(await failing()).toEqual([]);
    });

    it('keeps the dollars, the rate and its day on the booking', async () => {
      await load();
      await answer('fx_difference_account', { account: '6300' });

      const stated = await select(
        `SELECT a.number, l.original_currency, l.original_cents::int,
                l.fx_rate_e4, l.fx_rate_date::text
         FROM journal_line l
         JOIN journal_entry e ON e.id = l.entry_id
         JOIN account a ON a.id = l.account_id
         WHERE e.rule_id = 'PAY-IN+FX' ORDER BY l.line_no`,
      );

      const dollars = {
        original_currency: 'USD',
        original_cents: 148750,
        fx_rate_e4: 11900,
        fx_rate_date: '2026-04-01',
      };
      expect(stated).toEqual([
        { number: '1800', ...dollars },
        { number: '1200', ...dollars },
        {
          number: '6300',
          original_currency: null,
          original_cents: null,
          fx_rate_e4: null,
          fx_rate_date: null,
        },
      ]);
    });

    it('settles a dollar invoice in two halves, closing it to the cent', async () => {
      await load([
        {
          id: 'TX1',
          amount: '743.75',
          currency: 'USD',
          reference: 'RE-2026-00001',
        },
        {
          id: 'TX2',
          date: '2026-04-02',
          amount: '743.75',
          currency: 'USD',
          reference: 'RE-2026-00001',
        },
      ]);

      await answer('fx_difference_account', { account: '6300' });

      // 743.75 / 1.1900 = 625.00 arrive each time, for 595.00 booked.
      expect(await bookings('TX1')).toEqual([
        'PAY-IN+FX: 1800 debit 62500, 1200 credit 59500 RE-2026-00001, 6300 credit 3000',
      ]);
      expect(await bookings('TX2')).toEqual([
        'PAY-IN+FX: 1800 debit 62500, 1200 credit 59500 RE-2026-00001, 6300 credit 3000',
      ]);
      expect(await failing()).toEqual([]);
    });

    it('leaves a payment waiting when there is no rate on or before its day', async () => {
      await load([
        {
          id: 'TX1',
          date: '2026-03-10',
          amount: '1487.50',
          currency: 'USD',
          reference: 'RE-2026-00001',
        },
      ]);

      const effect = await answer('fx_difference_account', { account: '6300' });

      expect(effect).toEqual(NOTHING_BOOKED);
      expect(await holds()).toContain('TX1: no_exchange_rate');
      // No question can supply a rate: the check counts it as what the
      // export lacks, and passes.
      const checks = await runChecks(db.sequelize);
      expect(checks.filter((check) => !check.ok)).toEqual([]);
      expect(
        checks.find(
          (check) => check.name === 'Everything that waits is accounted for',
        )?.detail,
      ).toContain('1 for what the export lacks');
    });

    it('moves the difference when the account is changed, and nothing else', async () => {
      await load();
      await answer('fx_difference_account', { account: '6300' });

      const effect = await answer('fx_difference_account', { account: '6855' });

      expect(effect).toEqual({
        invoicesBooked: 0,
        invoicesReversed: 0,
        paymentsBooked: 1,
        paymentsReversed: 1,
        accounts: [
          {
            account: '6300',
            name: 'Sonstige Aufwendungen',
            before: -6000,
            after: 0,
          },
          {
            account: '6855',
            name: 'Nebenkosten des Geldverkehrs',
            before: 0,
            after: -6000,
          },
        ],
      });
      expect(await bookings('TX1')).toEqual([
        'PAY-IN+FX: 1800 debit 125000, 1200 credit 119000 RE-2026-00001, 6300 credit 6000',
        'PAY-IN+FX: 1800 debit 125000, 1200 credit 119000 RE-2026-00001, 6855 credit 6000',
        'REVERSAL: 1800 credit 125000, 1200 debit 119000 RE-2026-00001, 6300 debit 6000',
      ]);
      const [matches] = await select<{ n: number }>(
        `SELECT count(*)::int AS n FROM payment_match m
         JOIN bank_transaction t ON t.id = m.bank_transaction_id
         WHERE t.tx_id = 'TX1'`,
      );
      expect(matches.n).toBe(1);
      expect(await failing()).toEqual([]);
    });

    it('does not touch a bank charge booked on the same account', async () => {
      await load([
        ...TRANSACTIONS,
        { id: 'TX7', amount: '-10.74', iban: null, reference: 'Kontoführung' },
      ]);
      await answer('fx_difference_account', { account: '6855' });

      await answer('fx_difference_account', { account: '6300' });

      expect(await bookings('TX7')).toEqual([
        'FEE: 1800 credit 1074, 6855 debit 1074',
      ]);
    });

    it('is noticed by the check when the rate table says something else', async () => {
      await load();
      await answer('fx_difference_account', { account: '6300' });

      await db.sequelize.query(
        `UPDATE fx_rate SET rate_e4 = 12000 WHERE rate_date = '2026-04-01'`,
      );

      expect(await failing()).toEqual([
        'The bank account in the books agrees with the statement',
      ]);
    });
  });

  describe('a payment that names no invoice', () => {
    it('goes on the account of the customer it is assigned to', async () => {
      await load();

      const effect = await answer('payment:TX4', { partnerNo: 'K00002' });

      expect(effect).toEqual({
        invoicesBooked: 0,
        invoicesReversed: 0,
        paymentsBooked: 1,
        paymentsReversed: 0,
        accounts: [
          {
            account: '1200',
            name: 'Forderungen',
            before: 118000,
            after: 52954,
          },
          { account: '1800', name: 'Bank', before: 239000, after: 304046 },
        ],
      });
      expect(await bookings('TX4')).toEqual([
        'PAY-ACCT: 1800 debit 65046, 1200 credit 65046 (K00002)',
      ]);
      expect(await holds()).not.toContain('TX4: no_invoice_reference');
      expect(await failing()).toEqual([]);
    });

    it.each([
      ['K00003', 'PAY-ACCT: 1800 credit 8150, 1200 debit 8150 (K00003)'],
      ['L00101', 'PAY-ACCT: 1800 credit 8150, 3300 debit 8150 (L00101)'],
    ])(
      'books money paid out to %s on their account',
      async (partnerNo, expected) => {
        await load();

        await answer('payment:TX6', { partnerNo });

        expect(await bookings('TX6')).toEqual([expected]);
      },
    );

    it('is booked again for another partner when the answer is changed', async () => {
      await load();
      await answer('payment:TX4', { partnerNo: 'K00002' });

      const effect = await answer('payment:TX4', { partnerNo: 'L00101' });

      expect(effect).toEqual({
        invoicesBooked: 0,
        invoicesReversed: 0,
        paymentsBooked: 1,
        paymentsReversed: 1,
        accounts: [
          {
            account: '1200',
            name: 'Forderungen',
            before: 52954,
            after: 118000,
          },
          {
            account: '3300',
            name: 'Verbindlichkeiten',
            before: 0,
            after: -65046,
          },
        ],
      });
      expect(await bookings('TX4')).toEqual([
        'PAY-ACCT: 1800 debit 65046, 1200 credit 65046 (K00002)',
        'PAY-ACCT: 1800 debit 65046, 3300 credit 65046 (L00101)',
        'REVERSAL: 1800 credit 65046, 1200 debit 65046 (K00002)',
      ]);
      expect(await failing()).toEqual([]);
    });

    it('refuses a partner the customer does not have', async () => {
      await load();

      await expect(
        answer('payment:TX4', { partnerNo: 'K99999' }),
      ).rejects.toMatchObject({
        code: 'invalid_choice',
        message: 'This answer cannot be used: unknown_partner.',
      });
    });

    it.each([
      // An invoice that does not exist; money received for a supplier's
      // invoice; more than one number and a sum that does not fit.
      ['RE-2026-09999', '100.00', 'unknown_invoice'],
      ['RE-2026-00002 RE-2026-00003', '100.00', 'amounts_do_not_add_up'],
    ])(
      'is asked about, and goes on account, when it names %s and cannot pay it',
      async (reference, amount, reason) => {
        await load([{ id: 'TX9', amount, name: 'Weber Systeme', reference }]);

        expect(await holds()).toContain(`TX9: ${reason}`);
        expect((await decisionFor('payment:TX9')).subject).toMatchObject({
          reason,
          candidates: ['K00002'],
        });
        expect(await failing()).toEqual([]);

        await answer('payment:TX9', { partnerNo: 'K00002' });

        expect(await bookings('TX9')).toEqual([
          'PAY-ACCT: 1800 debit 10000, 1200 credit 10000 (K00002)',
        ]);
        expect(await holds()).not.toContain(`TX9: ${reason}`);
        expect(await failing()).toEqual([]);
      },
    );

    it('is noticed by the check when it waits for a reason nobody foresaw', async () => {
      await load();

      await db.sequelize.query(
        `UPDATE posting_hold SET reason = 'mystery'
         WHERE reason = 'no_invoice_reference'
           AND bank_transaction_id = (SELECT id FROM bank_transaction WHERE tx_id = 'TX5')`,
      );

      expect(await failing()).toEqual([
        'Everything that waits is accounted for',
      ]);
    });

    it('is noticed by the check when it waits and nobody is asked', async () => {
      await load();

      await db.sequelize.query(
        `DELETE FROM decision WHERE subject_key = 'payment:TX5'`,
      );

      expect(await failing()).toEqual([
        'Everything that waits is accounted for',
      ]);
    });
  });

  describe('credits that are already in the books', () => {
    it('records what happens to the overpayments and books nothing', async () => {
      await load();
      const before = await snapshot(db.sequelize);

      const effect = await answer('overpayments', { treatment: 'refund' });

      expect(effect).toEqual(NOTHING_BOOKED);
      expect(await decisionFor('overpayments')).toMatchObject({
        status: 'decided',
        choice: { treatment: 'refund' },
      });
      // Only the decision and its answer are new.
      expect(await snapshot(db.sequelize)).not.toBe(before);
      expect(await bookings('TX2')).toEqual([
        'PAY-OVER: 1800 debit 120000, 1200 credit 119000 RE-2026-00002, 1200 credit 1000 (K00002)',
      ]);
    });

    it('asks about an invoice that was lowered after it had been paid', async () => {
      await load();
      files.write('invoices_delta_2026-10-31.csv', DELTA);

      await runBatch(db.sequelize, tenantId, files.dir, 'delta-2026-10-31');

      const decision = await decisionFor('reduced_after_payment:RE-2026-00003');
      expect(decision).toMatchObject({
        kind: 'reduced_after_payment',
        status: 'open',
        proposal: null,
        subject: {
          invoiceNo: 'RE-2026-00003',
          partnerNo: 'K00002',
          currency: 'EUR',
          overpaidCents: 11900,
        },
      });
      expect(
        await answer('reduced_after_payment:RE-2026-00003', {
          treatment: 'keep_as_credit',
        }),
      ).toEqual(NOTHING_BOOKED);
      expect(await failing()).toEqual([]);
    });
  });

  describe('the partner listed twice', () => {
    async function mergedInto() {
      const rows = await select<{ partner_no: string; into: string | null }>(
        `SELECT p.partner_no, k.partner_no AS into
         FROM partner p LEFT JOIN partner k ON k.id = p.merged_into_id
         WHERE p.partner_no IN ('K00001', 'K00005') ORDER BY 1`,
      );
      return rows.map((row) => `${row.partner_no} -> ${row.into}`);
    }

    it('points the other record to the one that is kept, and books nothing', async () => {
      await load();

      const effect = await answer('partner_merge:K00001+K00005', {
        keep: 'K00001',
      });

      expect(effect).toEqual(NOTHING_BOOKED);
      expect(await mergedInto()).toEqual([
        'K00001 -> null',
        'K00005 -> K00001',
      ]);
    });

    it('turns around, or is undone, when the answer is changed', async () => {
      await load();
      await answer('partner_merge:K00001+K00005', { keep: 'K00001' });

      await answer('partner_merge:K00001+K00005', { keep: 'K00005' });
      expect(await mergedInto()).toEqual([
        'K00001 -> K00005',
        'K00005 -> null',
      ]);

      await answer('partner_merge:K00001+K00005', { keep: null });
      expect(await mergedInto()).toEqual(['K00001 -> null', 'K00005 -> null']);
    });

    it('refuses a partner that is not one of the two', async () => {
      await load();

      await expect(
        answer('partner_merge:K00001+K00005', { keep: 'K00002' }),
      ).rejects.toMatchObject({ code: 'invalid_choice' });
    });

    it('survives the next load of the partner file', async () => {
      await load();
      await answer('partner_merge:K00001+K00005', { keep: 'K00001' });
      files.write('invoices_delta_2026-10-31.csv', DELTA);

      await runBatch(db.sequelize, tenantId, files.dir, 'delta-2026-10-31');

      expect(await mergedInto()).toEqual([
        'K00001 -> null',
        'K00005 -> K00001',
      ]);
    });
  });

  describe('the partner without a country', () => {
    const live = () =>
      select<{ rule_id: string }>(
        `SELECT e.rule_id FROM journal_entry e
         JOIN invoice_version v ON v.id = e.invoice_version_id
         JOIN invoice i ON i.id = v.invoice_id
         WHERE i.invoice_no = 'RE-2026-00004' AND e.reverses_id IS NULL
           AND NOT EXISTS (SELECT 1 FROM journal_entry r WHERE r.reverses_id = e.id)`,
      );

    it('books the zero-rated invoice that waited for it', async () => {
      await load();

      const effect = await answer('partner_country:K00006', { country: 'AT' });

      expect(effect).toMatchObject({ invoicesBooked: 1, invoicesReversed: 0 });
      expect(effect.accounts).toEqual([
        { account: '1200', name: 'Forderungen', before: 118000, after: 168000 },
        { account: '4125', name: 'EU', before: 0, after: -50000 },
      ]);
      expect(await live()).toEqual([{ rule_id: 'OUT-EU0' }]);
    });

    it('leaves the partner as exported', async () => {
      await load();
      await answer('partner_country:K00006', { country: 'AT' });

      const [partner] = await select<{ country: string | null }>(
        `SELECT country FROM partner WHERE partner_no = 'K00006'`,
      );

      expect(partner.country).toBeNull();
    });

    it('books the invoice again under the rule of the new country', async () => {
      await load();
      await answer('partner_country:K00006', { country: 'AT' });

      const effect = await answer('partner_country:K00006', { country: 'US' });

      expect(effect).toMatchObject({ invoicesBooked: 1, invoicesReversed: 1 });
      expect(effect.accounts).toEqual([
        { account: '4120', name: 'Drittland', before: 0, after: -50000 },
        { account: '4125', name: 'EU', before: -50000, after: 0 },
      ]);
      expect(await live()).toEqual([{ rule_id: 'OUT-X0' }]);
    });

    it('lets the invoice wait again when the country is Germany after all', async () => {
      await load();
      await answer('partner_country:K00006', { country: 'AT' });

      const effect = await answer('partner_country:K00006', { country: 'DE' });

      expect(effect).toMatchObject({ invoicesBooked: 0, invoicesReversed: 1 });
      expect(await live()).toEqual([]);
      expect(await holds()).toContain(
        'RE-2026-00004: zero_rate_needs_foreign_country',
      );
      expect(await failing()).toEqual([]);
    });
  });

  it('previews every kind exactly as it is then applied', async () => {
    await load();
    const answers: [string, unknown][] = [
      ['fx_difference_account', { account: '6300' }],
      ['payment:TX4', { partnerNo: 'K00002' }],
      ['overpayments', { treatment: 'keep_as_credit' }],
      ['partner_merge:K00001+K00005', { keep: 'K00001' }],
      ['partner_country:K00006', { country: 'AT' }],
    ];

    for (const [subjectKey, choice] of answers) {
      const decision = await decisionFor(subjectKey);
      const before = await snapshot(db.sequelize);
      const preview = await previewDecision(
        db.sequelize,
        tenantId,
        decision.id,
        choice,
      );
      expect(await snapshot(db.sequelize)).toBe(before);

      expect(await answer(subjectKey, choice)).toEqual(preview);
    }
    expect(await failing()).toEqual([]);
  });

  it('sees a row changed in place, not only a row added', async () => {
    await load();
    const before = await snapshot(db.sequelize);

    await db.sequelize.query(
      `UPDATE decision SET subject = '{}' WHERE subject_key = 'overpayments'`,
    );

    expect(await snapshot(db.sequelize)).not.toBe(before);
  });

  it('asks nothing twice when the export is loaded again', async () => {
    await load();
    await answer('fx_difference_account', { account: '6300' });
    await answer('payment:TX4', { partnerNo: 'K00002' });
    files.write('invoices_delta_2026-10-31.csv', DELTA);

    const result = await runBatch(
      db.sequelize,
      tenantId,
      files.dir,
      'delta-2026-10-31',
    );

    // The one new question is about the invoice the delta lowered.
    expect(result.stages.at(-1)?.counts).toEqual({ raised: 1, open: 6 });
    expect(await bookings('TX1')).toHaveLength(1);
    expect(await bookings('TX4')).toHaveLength(1);
  });
});
