import { DataTypes, literal } from 'sequelize';
import type { Migration, MigrationContext } from './types.js';

// 001: the tables that hold evidence of what arrived and of how a load ran,
// and the tenant isolation every later table follows.
//
//   tenant       one customer
//   import_run   one load of one batch of files
//   run_stage    each stage of a run, with its status and counts
//   source_file  a file that was received, known by its SHA-256
//   raw_record   one row of a file exactly as it arrived, and its outcome
//
// Sequelize's createTable is used for what it can express. What it cannot
// (checks, the partial unique index, the write-once trigger, row-level
// security) is SQL.

// The role the application takes on for every unit of work. It is not the
// owner of the tables and it is not a superuser, so row-level security
// applies to it. It may read, insert and update; it may not delete.
export const APP_ROLE = 'ingestion_app';

// The setting that names the tenant of the current transaction.
export const TENANT_SETTING = 'app.tenant_id';

const TENANT_TABLES = ['import_run', 'run_stage', 'source_file', 'raw_record'];

// The tenant of the current transaction, as SQL. When none is set the
// setting is NULL on a fresh connection and '' on a connection that had one
// in an earlier transaction; NULLIF turns both into NULL, so the comparison
// in a policy is never true and no row is visible or writable.
const CURRENT_TENANT = `NULLIF(current_setting('${TENANT_SETTING}', true), '')::uuid`;

// Defaults are written as SQL on purpose. Sequelize's own DataTypes.UUIDV4
// and DataTypes.NOW are filled in by the model in JavaScript and create no
// default in the database, so a row inserted with SQL would have neither.
const id = {
  type: DataTypes.UUID,
  primaryKey: true,
  defaultValue: literal('gen_random_uuid()'),
};

const tenantId = {
  type: DataTypes.UUID,
  allowNull: false,
  references: { model: 'tenant', key: 'id' },
};

const createdAt = {
  type: DataTypes.DATE,
  allowNull: false,
  defaultValue: literal('now()'),
};

async function up({ queryInterface, transaction }: MigrationContext) {
  const sql = (statement: string) =>
    queryInterface.sequelize.query(statement, { transaction });

  await queryInterface.createTable(
    'tenant',
    {
      id,
      slug: { type: DataTypes.TEXT, allowNull: false, unique: true },
      name: { type: DataTypes.TEXT, allowNull: false },
      created_at: createdAt,
    },
    { transaction },
  );

  await queryInterface.createTable(
    'import_run',
    {
      id,
      tenant_id: tenantId,
      // Which export this run loads: 'base', then 'delta-2026-10-31', ...
      batch: { type: DataTypes.TEXT, allowNull: false },
      status: { type: DataTypes.TEXT, allowNull: false },
      started_at: { type: DataTypes.DATE, allowNull: true },
      finished_at: { type: DataTypes.DATE, allowNull: true },
      // Why the run failed, in the finance lead's language. Null otherwise.
      error: { type: DataTypes.TEXT, allowNull: true },
      created_at: createdAt,
    },
    { transaction },
  );
  await sql(`
    ALTER TABLE import_run
      ADD CONSTRAINT import_run_status_check
      CHECK (status IN ('pending', 'running', 'failed', 'done'))
  `);
  // A batch is loaded once per tenant. Loading it again finds this run.
  await sql(`
    CREATE UNIQUE INDEX import_run_batch_unique
      ON import_run (tenant_id, batch)
  `);
  // At most one run per tenant that is not finished. A failed run has to be
  // resumed before another one can start.
  await sql(`
    CREATE UNIQUE INDEX import_run_one_unfinished
      ON import_run (tenant_id)
      WHERE status <> 'done'
  `);

  await queryInterface.createTable(
    'run_stage',
    {
      id,
      tenant_id: tenantId,
      run_id: {
        type: DataTypes.UUID,
        allowNull: false,
        references: { model: 'import_run', key: 'id' },
      },
      stage: { type: DataTypes.TEXT, allowNull: false },
      status: { type: DataTypes.TEXT, allowNull: false },
      started_at: { type: DataTypes.DATE, allowNull: true },
      finished_at: { type: DataTypes.DATE, allowNull: true },
      // What the stage did, for the overview: rows read, loaded, rejected...
      counts: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
      error: { type: DataTypes.TEXT, allowNull: true },
    },
    { transaction },
  );
  await sql(`
    ALTER TABLE run_stage
      ADD CONSTRAINT run_stage_stage_check
      CHECK (stage IN
        ('land', 'parse', 'resolve', 'post', 'match', 'decide', 'report')),
      ADD CONSTRAINT run_stage_status_check
      CHECK (status IN ('pending', 'running', 'failed', 'done')),
      ADD CONSTRAINT run_stage_once_per_run UNIQUE (run_id, stage)
  `);

  await queryInterface.createTable(
    'source_file',
    {
      id,
      tenant_id: tenantId,
      run_id: {
        type: DataTypes.UUID,
        allowNull: false,
        references: { model: 'import_run', key: 'id' },
      },
      name: { type: DataTypes.TEXT, allowNull: false },
      kind: { type: DataTypes.TEXT, allowNull: false },
      sha256: { type: DataTypes.CHAR(64), allowNull: false },
      size_bytes: { type: DataTypes.BIGINT, allowNull: false },
      // Detected when the file was read: 'utf-8' or 'latin1'.
      encoding: { type: DataTypes.TEXT, allowNull: false },
      row_count: { type: DataTypes.INTEGER, allowNull: false },
      landed_at: createdAt,
    },
    { transaction },
  );
  await sql(`
    ALTER TABLE source_file
      ADD CONSTRAINT source_file_kind_check
      CHECK (kind IN ('partners', 'invoices', 'bank_transactions',
                      'fx_rates', 'chart_of_accounts')),
      ADD CONSTRAINT source_file_sha256_check
      CHECK (sha256 ~ '^[0-9a-f]{64}$'),
      -- The same bytes are the same file, whatever it is called. This is
      -- what makes "the export arrived again" a no-op.
      ADD CONSTRAINT source_file_content_unique UNIQUE (tenant_id, sha256)
  `);

  await queryInterface.createTable(
    'raw_record',
    {
      id,
      tenant_id: tenantId,
      source_file_id: {
        type: DataTypes.UUID,
        allowNull: false,
        references: { model: 'source_file', key: 'id' },
      },
      // Line in the file, the header being line 1. For the bank file: the
      // line on which the transaction starts.
      line_no: { type: DataTypes.INTEGER, allowNull: false },
      // The row exactly as it arrived, decoded to text.
      raw: { type: DataTypes.TEXT, allowNull: false },
      // SHA-256 of the row after normalisation (design.md section 4), so
      // two rows that differ only in date format have the same hash.
      row_hash: { type: DataTypes.CHAR(64), allowNull: false },
      // Null until the row has been processed, then written once.
      outcome: { type: DataTypes.TEXT, allowNull: true },
      outcome_reason: { type: DataTypes.TEXT, allowNull: true },
      duplicate_of_id: {
        type: DataTypes.UUID,
        allowNull: true,
        references: { model: 'raw_record', key: 'id' },
      },
      created_at: createdAt,
    },
    { transaction },
  );
  await sql(`
    ALTER TABLE raw_record
      ADD CONSTRAINT raw_record_line_unique UNIQUE (source_file_id, line_no),
      ADD CONSTRAINT raw_record_line_check CHECK (line_no >= 1),
      ADD CONSTRAINT raw_record_outcome_check
      CHECK (outcome IN ('loaded', 'duplicate', 'rejected')),
      -- A duplicate names the row it duplicates, and only a duplicate does.
      ADD CONSTRAINT raw_record_duplicate_check
      CHECK ((outcome IS NOT DISTINCT FROM 'duplicate')
             = (duplicate_of_id IS NOT NULL)),
      -- A rejected row always says why.
      ADD CONSTRAINT raw_record_rejected_check
      CHECK (outcome IS DISTINCT FROM 'rejected'
             OR outcome_reason IS NOT NULL)
  `);

  // The row as it arrived is evidence: it can never be changed, and its
  // outcome can be set once and not changed afterwards.
  await sql(`
    CREATE FUNCTION raw_record_write_once() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.id <> OLD.id
         OR NEW.tenant_id <> OLD.tenant_id
         OR NEW.source_file_id <> OLD.source_file_id
         OR NEW.line_no <> OLD.line_no
         OR NEW.raw <> OLD.raw
         OR NEW.row_hash <> OLD.row_hash THEN
        RAISE EXCEPTION 'raw_record: a row as it arrived cannot be changed';
      END IF;
      IF OLD.outcome IS NOT NULL THEN
        RAISE EXCEPTION 'raw_record: the outcome is written once';
      END IF;
      RETURN NEW;
    END
    $$
  `);
  await sql(`
    CREATE TRIGGER raw_record_write_once
      BEFORE UPDATE ON raw_record
      FOR EACH ROW EXECUTE FUNCTION raw_record_write_once()
  `);

  // Tenant isolation. The role is shared by every database of the server,
  // so it may already exist (another database, a parallel test).
  await sql(`
    DO $$
    BEGIN
      CREATE ROLE ${APP_ROLE} NOLOGIN;
    EXCEPTION
      WHEN duplicate_object OR unique_violation THEN NULL;
    END
    $$
  `);
  await sql(`GRANT SELECT ON tenant TO ${APP_ROLE}`);
  await sql(`ALTER TABLE tenant ENABLE ROW LEVEL SECURITY`);
  await sql(`
    CREATE POLICY tenant_isolation ON tenant
      USING (id = ${CURRENT_TENANT})
  `);
  for (const table of TENANT_TABLES) {
    // No DELETE: the application cannot remove evidence.
    await sql(`GRANT SELECT, INSERT, UPDATE ON ${table} TO ${APP_ROLE}`);
    await sql(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
    // USING limits what is visible; WITH CHECK limits what can be written.
    await sql(`
      CREATE POLICY tenant_isolation ON ${table}
        USING (tenant_id = ${CURRENT_TENANT})
        WITH CHECK (tenant_id = ${CURRENT_TENANT})
    `);
  }
}

async function down({ queryInterface, transaction }: MigrationContext) {
  for (const table of [...TENANT_TABLES].reverse()) {
    await queryInterface.dropTable(table, { transaction });
  }
  await queryInterface.dropTable('tenant', { transaction });
  await queryInterface.sequelize.query(
    'DROP FUNCTION raw_record_write_once()',
    { transaction },
  );
  // The role is not dropped: other databases on the server may use it.
}

export const migration: Migration = { name: '001-foundation', up, down };
