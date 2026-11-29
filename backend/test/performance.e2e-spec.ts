import { QueryTypes } from 'sequelize';
import { migrateUp } from '../src/db/migrate.js';
import { Account } from '../src/db/models/index.js';
import { ensureTenant, withTenant } from '../src/db/tenant.js';
import { runBatch } from '../src/pipeline/run-batch.js';
import { insertAll } from '../src/pipeline/writes.js';
import { runChecks } from '../src/verify/checks.js';
import { buildRecords } from './support/records.js';
import {
  createScratchDatabase,
  type ScratchDatabase,
} from './support/scratch-database.js';
import {
  createSyntheticExport,
  INVOICES,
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
    '5400,Wareneingang,expense',
  ].join('\r\n') + '\r\n';

// The first export with as many customer invoices as wanted, each paid.
function exportOf(invoices: number): { invoices: string; bank: string } {
  const numbers = Array.from(
    { length: invoices },
    (_, index) => `RE-2026-${String(index + 1).padStart(5, '0')}`,
  );
  return {
    invoices:
      [
        INVOICES[0],
        ...numbers.map(
          (number) =>
            `${number};K00001;17.03.2026;01.05.2026;EUR;1.000,00;19;190,00;1.190,00;Rechnung;Testleistung;open`,
        ),
      ].join('\r\n') + '\r\n',
    bank: JSON.stringify(
      {
        transactions: numbers.map((number, index) => ({
          id: `TX${index + 1}`,
          booking_date: '2026-04-01',
          value_date: '2026-04-01',
          amount: '1190.00',
          currency: 'EUR',
          counterparty_name: 'Jemand',
          counterparty_iban: 'DE00000000000000000001',
          reference: number,
        })),
      },
      null,
      1,
    ),
  };
}

describe('how a load scales', () => {
  let db: ScratchDatabase;
  let files: SyntheticExport;
  let tenantId: string;

  beforeEach(async () => {
    db = await createScratchDatabase();
    await migrateUp(db.sequelize);
    tenantId = await ensureTenant(db.sequelize, 'test', 'Test GmbH');
    files = createSyntheticExport();
    files.write('chart_of_accounts.csv', CHART);
  });

  afterEach(async () => {
    files.remove();
    await db.drop();
  });

  // Loads the export and returns how many statements it took, by table.
  async function statementsToLoad(invoices: number) {
    const data = exportOf(invoices);
    files.write('invoices.csv', data.invoices);
    files.write('bank_transactions.json', data.bank);
    const writes = new Map<string, number>();
    let total = 0;
    db.sequelize.options.logging = (sql: string) => {
      total += 1;
      const table = /(?:INSERT INTO|UPDATE) "?([a-z_]+)"?/.exec(sql)?.[1];
      if (table !== undefined) {
        writes.set(table, (writes.get(table) ?? 0) + 1);
      }
    };
    try {
      await runBatch(db.sequelize, tenantId, files.dir, 'base');
    } finally {
      db.sequelize.options.logging = false;
    }
    return { total, writes: Object.fromEntries(writes) };
  }

  it('takes the same number of statements for 5 invoices and for 60', async () => {
    const few = await statementsToLoad(5);
    await db.drop();
    db = await createScratchDatabase();
    await migrateUp(db.sequelize);
    tenantId = await ensureTenant(db.sequelize, 'test', 'Test GmbH');

    const many = await statementsToLoad(60);

    // Rows are written a chunk per statement, never one statement per row.
    expect(many.writes).toEqual(few.writes);
    expect(many.total).toBe(few.total);
    const [rows] = await db.sequelize.query<{ entries: number; lines: number }>(
      `SELECT (SELECT count(*) FROM journal_entry)::int AS entries,
              (SELECT count(*) FROM journal_line)::int AS lines`,
      { type: QueryTypes.SELECT },
    );
    // 60 invoices of three lines and 60 payments of two.
    expect(rows).toEqual({ entries: 120, lines: 300 });
    expect(
      (await runChecks(db.sequelize)).filter((check) => !check.ok),
    ).toEqual([]);
  });

  it('writes one statement per table for the invoices and their bookings', async () => {
    const { writes } = await statementsToLoad(60);

    expect(writes).toMatchObject({
      invoice: 1,
      invoice_version: 1,
      // Once for the invoices, once for the payments.
      journal_entry: 2,
      journal_line: 2,
      bank_transaction: 1,
      payment_match: 1,
    });
  });

  it('tells the database what the tables hold after each stage', async () => {
    await statementsToLoad(5);

    const analysed = await db.sequelize.query<{ relname: string }>(
      `SELECT relname FROM pg_stat_user_tables
       WHERE last_analyze IS NOT NULL ORDER BY relname`,
      { type: QueryTypes.SELECT },
    );

    expect(analysed.map((row) => row.relname)).toEqual([
      'account',
      'bank_transaction',
      'decision',
      'fx_rate',
      'invoice',
      'invoice_version',
      'issue',
      'journal_entry',
      'journal_line',
      'partner',
      'payment_match',
      'posting_hold',
      'raw_record',
      'source_file',
    ]);
  });

  it('writes rows a chunk at a time, in the order given', async () => {
    const records = await withTenant(db.sequelize, tenantId, (transaction) =>
      buildRecords(db.sequelize, tenantId, transaction),
    );
    const accounts = ['7001', '7002', '7003', '7004', '7005'].map((number) => ({
      tenantId,
      number,
      name: `Konto ${number}`,
      type: 'expense' as const,
      rawRecordId: records.freeRaw,
    }));
    let statements = 0;
    db.sequelize.options.logging = (sql: string) => {
      statements += /INSERT INTO "account"/.test(sql) ? 1 : 0;
    };

    try {
      await withTenant(db.sequelize, tenantId, async (transaction) => {
        await insertAll(Account, accounts, transaction, 2);
        await insertAll(Account, [], transaction, 2);
      });
    } finally {
      db.sequelize.options.logging = false;
    }

    // Five rows in chunks of two.
    expect(statements).toBe(3);
    const stored = await db.sequelize.query<{ number: string }>(
      `SELECT number FROM account WHERE number LIKE '70%' ORDER BY number`,
      { type: QueryTypes.SELECT },
    );
    expect(stored.map((row) => row.number)).toEqual(
      accounts.map((account) => account.number),
    );
  });
});
