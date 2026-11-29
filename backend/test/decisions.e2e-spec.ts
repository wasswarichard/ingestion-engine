import { QueryTypes } from 'sequelize';
import {
  decide,
  DecisionError,
  previewDecision,
} from '../src/decisions/apply.js';
import { migrateUp } from '../src/db/migrate.js';
import { Decision, DecisionAnswer } from '../src/db/models/index.js';
import { ensureTenant, withTenant } from '../src/db/tenant.js';
import { raiseDecisions } from '../src/pipeline/decide.js';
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

const CHART =
  [
    'account,name,type',
    '1200,Forderungen,asset',
    '1406,Vorsteuer 19,asset',
    '1800,Bank,asset',
    '3300,Verbindlichkeiten,liability',
    '3806,USt 19,liability',
    '4400,Erlöse 19,revenue',
    '6300,Sonstige Aufwendungen,expense',
    '6310,Miete,expense',
    '6825,Beratung,expense',
  ].join('\r\n') + '\r\n';

const HEADER =
  'Rechnungsnr;Partnernr;Datum;Faellig;Waehrung;Netto;USt-Satz;USt;Brutto;Art;Beschreibung;Status';
const supplier = (
  nr: string,
  net: string,
  vat: string,
  gross: string,
  description: string,
) =>
  `ER-L00101-${nr};L00101;17.03.2026;01.05.2026;EUR;${net};19;${vat};${gross};Rechnung;${description};open`;

// Two supplier invoices for training (300.00 and 100.00 net), one for
// consulting, one with an obvious account, and a customer invoice whose
// gross is a cent above net plus VAT.
const INVOICES =
  [
    HEADER,
    supplier('00001', '300,00', '57,00', '357,00', 'Schulung + Reise'),
    supplier('00002', '100,00', '19,00', '119,00', 'Schulung + Reise'),
    supplier('00003', '200,00', '38,00', '238,00', 'Beratung Digitalisierung'),
    supplier('00004', '50,00', '9,50', '59,50', 'Miete Lagerhalle'),
    'RE-2026-00001;K00001;17.03.2026;01.05.2026;EUR;1.000,00;19;190,00;1.190,01;Rechnung;Testleistung;open',
  ].join('\r\n') + '\r\n';

const BANK = JSON.stringify(
  {
    account_iban: 'DE00',
    currency: 'EUR',
    transactions: [
      // Pays the first training invoice, which is held.
      {
        id: 'TX1',
        booking_date: '2026-04-01',
        value_date: '2026-04-01',
        amount: '-357.00',
        currency: 'EUR',
        counterparty_name: 'Lieferant',
        counterparty_iban: 'DE00000000000000000002',
        reference: 'ER-L00101-00001',
      },
    ],
  },
  null,
  1,
);

describe('decisions', () => {
  let db: ScratchDatabase;
  let files: SyntheticExport;
  let tenantId: string;

  beforeEach(async () => {
    db = await createScratchDatabase();
    await migrateUp(db.sequelize);
    tenantId = await ensureTenant(db.sequelize, 'test', 'Test GmbH');
    files = createSyntheticExport();
    files.write('chart_of_accounts.csv', CHART);
    files.write('invoices.csv', INVOICES);
    files.write('bank_transactions.json', BANK);
    await runBatch(db.sequelize, tenantId, files.dir, 'base');
  });

  afterEach(async () => {
    files.remove();
    await db.drop();
  });

  function decisions() {
    return withTenant(db.sequelize, tenantId, (transaction) =>
      Decision.findAll({ order: [['subjectKey', 'ASC']], transaction }),
    );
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

  const training = () => decisionFor('expense_account:Schulung + Reise');
  const cent = () => decisionFor('one_cent_difference');

  // The balance of an account: debits minus credits.
  async function balance(account: string) {
    const [row] = await db.sequelize.query<{ balance: string }>(
      `SELECT coalesce(sum(l.debit_cents) - sum(l.credit_cents), 0) AS balance
       FROM journal_line l JOIN account a ON a.id = l.account_id
       WHERE a.number = $1`,
      { bind: [account], type: QueryTypes.SELECT },
    );
    return Number(row.balance);
  }

  async function count(sql: string) {
    const [row] = await db.sequelize.query<{ n: string }>(
      `SELECT count(*) AS n FROM ${sql}`,
      { type: QueryTypes.SELECT },
    );
    return Number(row.n);
  }

  const openHolds = () => count('posting_hold WHERE released_at IS NULL');

  describe('raising', () => {
    it('raises one decision per subject, however many invoices wait for it', async () => {
      const all = await decisions();

      expect(
        all.map((decision) => [
          decision.subjectKey,
          decision.kind,
          decision.status,
          decision.subject,
          decision.proposal,
        ]),
      ).toEqual([
        [
          'expense_account:Beratung Digitalisierung',
          'expense_account',
          'open',
          {
            description: 'Beratung Digitalisierung',
            invoices: 1,
            netCents: 20000,
          },
          { account: '6825' },
        ],
        [
          'expense_account:Schulung + Reise',
          'expense_account',
          'open',
          { description: 'Schulung + Reise', invoices: 2, netCents: 40000 },
          { account: '6300' },
        ],
        [
          'one_cent_difference',
          'one_cent',
          'open',
          { invoices: 1, totalCents: 1 },
          { treatment: 'add_to_net' },
        ],
      ]);
    });

    it('raises nothing new when it is run again', async () => {
      const counts = await raiseDecisions(db.sequelize, tenantId);

      expect(counts).toEqual({ raised: 0, open: 3 });
      expect(await decisions()).toHaveLength(3);
    });

    it('raises nothing when nothing waits', async () => {
      const empty = await createScratchDatabase();
      try {
        await migrateUp(empty.sequelize);
        const other = await ensureTenant(empty.sequelize, 'e', 'E');

        expect(await raiseDecisions(empty.sequelize, other)).toEqual({
          raised: 0,
          open: 0,
        });
      } finally {
        await empty.drop();
      }
    });
  });

  describe('applying', () => {
    it('books what the decision unlocks, and the payments behind it', async () => {
      const decision = await training();

      const effect = await decide(
        db.sequelize,
        tenantId,
        decision.id,
        { account: '6300' },
        'finance_lead',
      );

      expect(effect).toEqual({
        invoicesBooked: 2,
        invoicesReversed: 0,
        paymentsBooked: 1,
        paymentsReversed: 0,
        accounts: [
          // Input VAT of both invoices: 57.00 and 19.00.
          { account: '1406', name: 'Vorsteuer 19', before: 950, after: 8550 },
          // We paid 357.00.
          { account: '1800', name: 'Bank', before: 0, after: -35700 },
          // Owed: 476.00 booked, 357.00 of it paid.
          {
            account: '3300',
            name: 'Verbindlichkeiten',
            before: -5950,
            after: -17850,
          },
          {
            account: '6300',
            name: 'Sonstige Aufwendungen',
            before: 0,
            after: 40000,
          },
        ],
      });
      expect(await balance('6300')).toBe(40000);
    });

    it('records the answer, who gave it and when', async () => {
      const decision = await training();
      await decide(
        db.sequelize,
        tenantId,
        decision.id,
        { account: '6300' },
        'finance_lead',
      );

      const decided = await training();
      expect(decided).toMatchObject({
        status: 'decided',
        choice: { account: '6300' },
        decidedBy: 'finance_lead',
      });
      expect(decided.decidedAt).toBeInstanceOf(Date);
      const answers = await withTenant(db.sequelize, tenantId, (transaction) =>
        DecisionAnswer.findAll({ transaction }),
      );
      expect(
        answers.map((answer) => [
          answer.answerNo,
          answer.choice,
          answer.decidedBy,
        ]),
      ).toEqual([[1, { account: '6300' }, 'finance_lead']]);
    });

    it('stores the answer as a rule that names the decision', async () => {
      const decision = await training();
      await decide(
        db.sequelize,
        tenantId,
        decision.id,
        { account: '6300' },
        'finance_lead',
      );

      const [mapping] = await db.sequelize.query<Record<string, unknown>>(
        `SELECT m.source, a.number, m.decision_id FROM account_mapping m
         JOIN account a ON a.id = m.account_id
         WHERE m.description = 'Schulung + Reise'`,
        { type: QueryTypes.SELECT },
      );
      expect(mapping).toEqual({
        source: 'decision',
        number: '6300',
        decision_id: decision.id,
      });
    });

    it('releases the holds it resolves and leaves the others', async () => {
      // Held: two training invoices, one consulting, one cent, and the
      // payment of a held invoice.
      expect(await openHolds()).toBe(5);
      const decision = await training();

      await decide(
        db.sequelize,
        tenantId,
        decision.id,
        { account: '6300' },
        'finance_lead',
      );

      expect(await openHolds()).toBe(2);
    });

    it('books the cent as decided, gross as stated', async () => {
      const decision = await cent();

      const effect = await decide(
        db.sequelize,
        tenantId,
        decision.id,
        { treatment: 'add_to_net' },
        'finance_lead',
      );

      expect(effect.invoicesBooked).toBe(1);
      expect(effect.accounts).toEqual([
        { account: '1200', name: 'Forderungen', before: 0, after: 119001 },
        { account: '3806', name: 'USt 19', before: 0, after: -19000 },
        { account: '4400', name: 'Erlöse 19', before: 0, after: -100001 },
      ]);
      const [entry] = await db.sequelize.query<{ rule_id: string }>(
        `SELECT rule_id FROM journal_entry WHERE rule_id LIKE '%CENT'`,
        { type: QueryTypes.SELECT },
      );
      expect(entry.rule_id).toBe('OUT-19+CENT');
    });

    it('leaves the books passing every check after all decisions', async () => {
      for (const decision of await decisions()) {
        await decide(
          db.sequelize,
          tenantId,
          decision.id,
          decision.proposal,
          'finance_lead',
        );
      }

      const checks = await runChecks(db.sequelize);
      expect(checks.filter((check) => !check.ok)).toEqual([]);
      expect(await openHolds()).toBe(0);
      expect(
        (await decisions()).every((decision) => decision.status === 'decided'),
      ).toBe(true);
    });

    it('applies to the next export too: the rule stays', async () => {
      const decision = await training();
      await decide(
        db.sequelize,
        tenantId,
        decision.id,
        { account: '6300' },
        'finance_lead',
      );
      files.write(
        'invoices_delta_2026-10-31.csv',
        [
          HEADER,
          supplier('00009', '10,00', '1,90', '11,90', 'Schulung + Reise'),
        ].join('\r\n') + '\r\n',
      );

      const result = await runBatch(
        db.sequelize,
        tenantId,
        files.dir,
        'delta-2026-10-31',
      );

      expect(
        result.stages.find((item) => item.stage === 'post')?.counts,
      ).toMatchObject({
        posted: 1,
      });
      expect(await balance('6300')).toBe(41000);
      expect((await training()).status).toBe('decided');
    });
  });

  describe('previewing', () => {
    it('shows exactly what applying would do, and changes nothing', async () => {
      const decision = await training();
      const before = await snapshot(db.sequelize);

      const preview = await previewDecision(
        db.sequelize,
        tenantId,
        decision.id,
        {
          account: '6300',
        },
      );

      expect(await snapshot(db.sequelize)).toBe(before);
      expect((await training()).status).toBe('open');
      const effect = await decide(
        db.sequelize,
        tenantId,
        decision.id,
        { account: '6300' },
        'finance_lead',
      );
      expect(preview).toEqual(effect);
    });

    it('fails like applying would for an answer that cannot be used', async () => {
      const decision = await training();

      await expect(
        previewDecision(db.sequelize, tenantId, decision.id, {
          account: '1200',
        }),
      ).rejects.toMatchObject({ code: 'invalid_choice' });
    });
  });

  describe('changing an answer', () => {
    it('reverses what the first answer booked and books it again', async () => {
      const decision = await training();
      await decide(
        db.sequelize,
        tenantId,
        decision.id,
        { account: '6300' },
        'finance_lead',
      );

      const effect = await decide(
        db.sequelize,
        tenantId,
        decision.id,
        { account: '6825' },
        'finance_lead',
      );

      expect(effect).toEqual({
        invoicesBooked: 2,
        invoicesReversed: 2,
        paymentsBooked: 0,
        paymentsReversed: 0,
        // Only the two expense accounts move, by the same amount.
        accounts: [
          {
            account: '6300',
            name: 'Sonstige Aufwendungen',
            before: 40000,
            after: 0,
          },
          { account: '6825', name: 'Beratung', before: 0, after: 40000 },
        ],
      });
    });

    it('keeps every answer, and shows the latest as current', async () => {
      const decision = await training();
      await decide(
        db.sequelize,
        tenantId,
        decision.id,
        { account: '6300' },
        'finance_lead',
      );
      await decide(
        db.sequelize,
        tenantId,
        decision.id,
        { account: '6825' },
        'tax_advisor_request',
      );

      const answers = await withTenant(db.sequelize, tenantId, (transaction) =>
        DecisionAnswer.findAll({ order: [['answerNo', 'ASC']], transaction }),
      );
      expect(answers.map((answer) => [answer.answerNo, answer.choice])).toEqual(
        [
          [1, { account: '6300' }],
          [2, { account: '6825' }],
        ],
      );
      expect((await training()).choice).toEqual({ account: '6825' });
    });

    it('keeps the old bookings visible, reversed', async () => {
      const decision = await training();
      await decide(
        db.sequelize,
        tenantId,
        decision.id,
        { account: '6300' },
        'finance_lead',
      );
      await decide(
        db.sequelize,
        tenantId,
        decision.id,
        { account: '6825' },
        'finance_lead',
      );

      const rules = await db.sequelize.query<{ rule_id: string; n: string }>(
        `SELECT e.rule_id, count(*) AS n FROM journal_entry e
         JOIN invoice_version v ON v.id = e.invoice_version_id
         WHERE v.description = 'Schulung + Reise'
         GROUP BY e.rule_id ORDER BY e.rule_id`,
        { type: QueryTypes.SELECT },
      );
      // Two invoices: booked, reversed, booked again.
      expect(rules.map((row) => [row.rule_id, Number(row.n)])).toEqual([
        ['IN-19', 4],
        ['REVERSAL', 2],
      ]);
      const checks = await runChecks(db.sequelize);
      expect(checks.filter((check) => !check.ok)).toEqual([]);
    });

    it('leaves the payment of a rebooked invoice where it was', async () => {
      const decision = await training();
      await decide(
        db.sequelize,
        tenantId,
        decision.id,
        { account: '6300' },
        'finance_lead',
      );
      const bankBefore = await balance('1800');
      const payablesBefore = await balance('3300');

      await decide(
        db.sequelize,
        tenantId,
        decision.id,
        { account: '6825' },
        'finance_lead',
      );

      expect(await balance('1800')).toBe(bankBefore);
      expect(await balance('3300')).toBe(payablesBefore);
      expect(await count('payment_match')).toBe(1);
    });
  });

  describe('what is refused', () => {
    it('an answer that is not an expense account of the chart', async () => {
      const decision = await training();
      const before = await snapshot(db.sequelize);

      const attempt = decide(
        db.sequelize,
        tenantId,
        decision.id,
        { account: '1200' },
        'finance_lead',
      );

      await expect(attempt).rejects.toBeInstanceOf(DecisionError);
      await expect(
        decide(
          db.sequelize,
          tenantId,
          decision.id,
          { account: '1200' },
          'finance_lead',
        ),
      ).rejects.toMatchObject({
        code: 'invalid_choice',
        message: 'This answer cannot be used: not_an_expense_account.',
      });
      expect(await snapshot(db.sequelize)).toBe(before);
    });

    it('the same answer a second time', async () => {
      const decision = await training();
      await decide(
        db.sequelize,
        tenantId,
        decision.id,
        { account: '6300' },
        'finance_lead',
      );
      const before = await snapshot(db.sequelize);

      await expect(
        decide(
          db.sequelize,
          tenantId,
          decision.id,
          { account: '6300' },
          'finance_lead',
        ),
      ).rejects.toMatchObject({ code: 'same_answer' });
      expect(await snapshot(db.sequelize)).toBe(before);
    });

    it('a decision that does not exist', async () => {
      await expect(
        decide(
          db.sequelize,
          tenantId,
          '00000000-0000-4000-8000-000000000000',
          { account: '6300' },
          'finance_lead',
        ),
      ).rejects.toMatchObject({ code: 'not_found' });
    });

    it('a decision of another tenant', async () => {
      const decision = await training();
      const other = await ensureTenant(db.sequelize, 'other', 'Other GmbH');

      await expect(
        decide(
          db.sequelize,
          other,
          decision.id,
          { account: '6300' },
          'intruder',
        ),
      ).rejects.toMatchObject({ code: 'not_found' });
      expect((await training()).status).toBe('open');
    });
  });

  it('books once when the same decision is made twice at the same moment', async () => {
    const decision = await training();

    const results = await Promise.allSettled([
      decide(db.sequelize, tenantId, decision.id, { account: '6300' }, 'first'),
      decide(
        db.sequelize,
        tenantId,
        decision.id,
        { account: '6300' },
        'second',
      ),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    const rejected = results.find((result) => result.status === 'rejected');
    expect(rejected).toMatchObject({ reason: { code: 'same_answer' } });
    expect(await balance('6300')).toBe(40000);
    expect(await count('decision_answer')).toBe(1);
  });

  it('stores nothing when applying fails halfway', async () => {
    const decision = await training();
    const before = await snapshot(db.sequelize);
    await db.sequelize.query(
      `ALTER TABLE journal_line ADD CONSTRAINT test_refuse CHECK (debit_cents <> 10000) NOT VALID`,
    );

    await expect(
      decide(
        db.sequelize,
        tenantId,
        decision.id,
        { account: '6300' },
        'finance_lead',
      ),
    ).rejects.toThrow(/test_refuse/);

    expect(await snapshot(db.sequelize)).toBe(before);
    expect((await training()).status).toBe('open');
    expect(await count('decision_answer')).toBe(0);
    expect(await count("account_mapping WHERE source = 'decision'")).toBe(0);
  });
});
