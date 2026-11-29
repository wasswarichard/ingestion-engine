import { QueryTypes, type Sequelize, type Transaction } from 'sequelize';

// Builds, with plain SQL, one complete chain of records for a tenant: a
// run, a file, source rows, a partner, two accounts, an invoice with one
// version, a balanced journal entry, and a bank transaction. Tests of what the database itself
// refuses start from this, without going through the pipeline.

export type RecordIds = Record<
  | 'run'
  | 'file'
  | 'raw'
  | 'freeRaw'
  | 'partner'
  | 'receivables'
  | 'revenue'
  | 'invoice'
  | 'version'
  | 'entry'
  | 'bankTx',
  string
>;

const HASH = (char: string) => char.repeat(64);

export async function buildRecords(
  sequelize: Sequelize,
  tenantId: string,
  transaction: Transaction,
): Promise<RecordIds> {
  const insert = async (sql: string, bind: unknown[]) => {
    const rows = await sequelize.query<{ id: string }>(sql, {
      type: QueryTypes.SELECT,
      bind,
      transaction,
    });
    return rows[0].id;
  };
  const run = await insert(
    `INSERT INTO import_run (tenant_id, batch, status)
     VALUES ($1, 'base', 'done') RETURNING id`,
    [tenantId],
  );
  const file = await insert(
    `INSERT INTO source_file
       (tenant_id, run_id, name, kind, sha256, size_bytes, encoding, row_count)
     VALUES ($1, $2, 'f.csv', 'invoices', $3, 1, 'utf-8', 9) RETURNING id`,
    [tenantId, run, HASH('a')],
  );
  let line = 1;
  const rawRecord = () => {
    line += 1;
    return insert(
      `INSERT INTO raw_record (tenant_id, source_file_id, line_no, raw, row_hash)
       VALUES ($1, $2, $3, 'x', $4) RETURNING id`,
      [tenantId, file, line, HASH('a')],
    );
  };
  const raw = await rawRecord();
  const partner = await insert(
    `INSERT INTO partner (tenant_id, partner_no, name, type, raw_record_id)
     VALUES ($1, 'K00001', 'n', 'customer', $2) RETURNING id`,
    [tenantId, await rawRecord()],
  );
  const account = async (number: string, type: string) =>
    insert(
      `INSERT INTO account (tenant_id, number, name, type, raw_record_id)
       VALUES ($1, $2, 'n', $3, $4) RETURNING id`,
      [tenantId, number, type, await rawRecord()],
    );
  const receivables = await account('1200', 'asset');
  const revenue = await account('4400', 'revenue');
  const invoice = await insert(
    `INSERT INTO invoice (tenant_id, invoice_no, direction, partner_id)
     VALUES ($1, 'RE-2026-00001', 'outgoing', $2) RETURNING id`,
    [tenantId, partner],
  );
  const version = await insert(
    `INSERT INTO invoice_version
       (tenant_id, invoice_id, version_no, raw_record_id, content_hash,
        invoice_date, due_date, currency, net_cents, vat_cents, gross_cents,
        vat_rate, kind, source_status)
     VALUES ($1, $2, 1, $3, $4, '2026-03-17', '2026-05-01', 'EUR',
             100, 0, 100, 0, 'invoice', 'open') RETURNING id`,
    [tenantId, invoice, await rawRecord(), HASH('b')],
  );
  const entry = await insert(
    `INSERT INTO journal_entry
       (tenant_id, entry_date, rule_id, invoice_version_id, idempotency_key)
     VALUES ($1, '2026-03-17', 'OUT-EU0', $2, 'first') RETURNING id`,
    [tenantId, version],
  );
  await sequelize.query(
    `INSERT INTO journal_line
       (tenant_id, entry_id, line_no, account_id, debit_cents, credit_cents)
     VALUES ($1, $2, 1, $3, 100, 0), ($1, $2, 2, $4, 0, 100)`,
    { bind: [tenantId, entry, receivables, revenue], transaction },
  );
  const bankTx = await insert(
    `INSERT INTO bank_transaction
       (tenant_id, tx_id, booking_date, value_date, amount_cents, currency,
        raw_record_id)
     VALUES ($1, 'TX1', '2026-04-01', '2026-04-01', 100, 'EUR', $2)
     RETURNING id`,
    [tenantId, await rawRecord()],
  );
  return {
    bankTx,
    run,
    file,
    raw,
    freeRaw: await rawRecord(),
    partner,
    receivables,
    revenue,
    invoice,
    version,
    entry,
  };
}
