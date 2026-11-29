/**
 * Adds the books (journal_entry, journal_line) plus account_mapping and
 * posting_hold. Enforced by the database, not the application: an entry has
 * at least two lines and its debits equal its credits (checked at commit),
 * a line is a debit or a credit, a booking cannot be changed, an entry is
 * reversed at most once, and the application role cannot delete.
 */
import { DataTypes, literal } from 'sequelize';
import { referenceWithinTenant } from './support/same-tenant.js';
import { isolateByTenant } from './support/tenant-isolation.js';
import type { Migration, MigrationContext } from './types.js';

const TABLES = [
  'journal_entry',
  'journal_line',
  'account_mapping',
  'posting_hold',
];

// [table, column, referenced table]
const REFERENCES: [string, string, string][] = [
  ['journal_entry', 'invoice_version_id', 'invoice_version'],
  ['journal_entry', 'reverses_id', 'journal_entry'],
  ['journal_line', 'entry_id', 'journal_entry'],
  ['journal_line', 'account_id', 'account'],
  ['journal_line', 'partner_id', 'partner'],
  ['journal_line', 'invoice_id', 'invoice'],
  ['account_mapping', 'account_id', 'account'],
  ['posting_hold', 'invoice_version_id', 'invoice_version'],
];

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

const reference = (table: string, allowNull: boolean) => ({
  type: DataTypes.UUID,
  allowNull,
  references: { model: table, key: 'id' },
});

async function up(context: MigrationContext) {
  const { queryInterface, transaction } = context;
  const sql = (statement: string) =>
    queryInterface.sequelize.query(statement, { transaction });

  await queryInterface.createTable(
    'journal_entry',
    {
      id,
      tenant_id: tenantId,
      entry_date: { type: DataTypes.DATEONLY, allowNull: false },
      rule_id: { type: DataTypes.TEXT, allowNull: false },
      invoice_version_id: reference('invoice_version', false),
      // Set on a reversal: the entry it cancels.
      reverses_id: reference('journal_entry', true),
      // Unique: running a stage again cannot book anything twice.
      idempotency_key: { type: DataTypes.TEXT, allowNull: false },
      created_at: createdAt,
    },
    { transaction },
  );
  await sql(`
    ALTER TABLE journal_entry
      ADD CONSTRAINT journal_entry_key_unique
      UNIQUE (tenant_id, idempotency_key),
      -- An entry is reversed at most once.
      ADD CONSTRAINT journal_entry_reversed_once UNIQUE (reverses_id),
      ADD CONSTRAINT journal_entry_not_its_own_reversal
      CHECK (reverses_id IS DISTINCT FROM id),
      ADD CONSTRAINT journal_entry_rule_check CHECK (rule_id <> '')
  `);
  await sql(`
    CREATE INDEX journal_entry_by_version
      ON journal_entry (invoice_version_id)
  `);

  await queryInterface.createTable(
    'journal_line',
    {
      id,
      tenant_id: tenantId,
      entry_id: reference('journal_entry', false),
      line_no: { type: DataTypes.INTEGER, allowNull: false },
      account_id: reference('account', false),
      // EUR cents. Exactly one of the two is above zero.
      debit_cents: { type: DataTypes.BIGINT, allowNull: false },
      credit_cents: { type: DataTypes.BIGINT, allowNull: false },
      original_currency: { type: DataTypes.TEXT, allowNull: true },
      original_cents: { type: DataTypes.BIGINT, allowNull: true },
      fx_rate_e4: { type: DataTypes.INTEGER, allowNull: true },
      fx_rate_date: { type: DataTypes.DATEONLY, allowNull: true },
      // The open item. An invoice's open amount is the sum of its lines.
      partner_id: reference('partner', true),
      invoice_id: reference('invoice', true),
    },
    { transaction },
  );
  await sql(`
    ALTER TABLE journal_line
      ADD CONSTRAINT journal_line_no_unique UNIQUE (entry_id, line_no),
      ADD CONSTRAINT journal_line_no_check CHECK (line_no >= 1),
      ADD CONSTRAINT journal_line_one_side_check
      CHECK (debit_cents >= 0 AND credit_cents >= 0
             AND (debit_cents > 0) <> (credit_cents > 0)),
      -- The four foreign-currency columns are filled together or not at all.
      ADD CONSTRAINT journal_line_original_check
      CHECK ((original_currency IS NULL) = (original_cents IS NULL)
             AND (original_currency IS NULL) = (fx_rate_e4 IS NULL)
             AND (original_currency IS NULL) = (fx_rate_date IS NULL)),
      ADD CONSTRAINT journal_line_invoice_needs_partner_check
      CHECK (invoice_id IS NULL OR partner_id IS NOT NULL)
  `);
  await sql(
    `CREATE INDEX journal_line_by_account ON journal_line (account_id)`,
  );
  await sql(
    `CREATE INDEX journal_line_by_invoice ON journal_line (invoice_id)`,
  );

  // Checked at commit: an entry and its lines are inserted one by one.
  await sql(`
    CREATE FUNCTION journal_entry_must_balance() RETURNS trigger
    LANGUAGE plpgsql AS $$
    DECLARE
      entry uuid;
      debits bigint;
      credits bigint;
      line_count integer;
    BEGIN
      IF TG_TABLE_NAME = 'journal_entry' THEN
        entry := NEW.id;
      ELSE
        entry := NEW.entry_id;
      END IF;
      SELECT coalesce(sum(debit_cents), 0), coalesce(sum(credit_cents), 0),
             count(*)
        INTO debits, credits, line_count
        FROM journal_line WHERE entry_id = entry;
      IF line_count < 2 THEN
        RAISE EXCEPTION 'journal_entry: an entry needs at least two lines';
      END IF;
      IF debits <> credits THEN
        RAISE EXCEPTION
          'journal_entry: debits (%) do not equal credits (%)', debits, credits;
      END IF;
      RETURN NULL;
    END
    $$
  `);
  for (const table of ['journal_entry', 'journal_line']) {
    await sql(`
      CREATE CONSTRAINT TRIGGER ${table}_must_balance
        AFTER INSERT ON ${table}
        DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION journal_entry_must_balance()
    `);
  }

  await sql(`
    CREATE FUNCTION journal_immutable() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'journal: a booking cannot be changed, only reversed';
    END
    $$
  `);
  for (const table of ['journal_entry', 'journal_line']) {
    await sql(`
      CREATE TRIGGER ${table}_immutable
        BEFORE UPDATE ON ${table}
        FOR EACH ROW EXECUTE FUNCTION journal_immutable()
    `);
  }

  await queryInterface.createTable(
    'account_mapping',
    {
      id,
      tenant_id: tenantId,
      description: { type: DataTypes.TEXT, allowNull: false },
      account_id: reference('account', false),
      source: { type: DataTypes.TEXT, allowNull: false },
      created_at: createdAt,
    },
    { transaction },
  );
  await sql(`
    ALTER TABLE account_mapping
      ADD CONSTRAINT account_mapping_description_unique
      UNIQUE (tenant_id, description),
      ADD CONSTRAINT account_mapping_source_check
      CHECK (source IN ('built_in', 'decision'))
  `);

  await queryInterface.createTable(
    'posting_hold',
    {
      id,
      tenant_id: tenantId,
      invoice_version_id: reference('invoice_version', false),
      reason: { type: DataTypes.TEXT, allowNull: false },
      detail: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
      created_at: createdAt,
      released_at: { type: DataTypes.DATE, allowNull: true },
    },
    { transaction },
  );
  await sql(`
    ALTER TABLE posting_hold
      ADD CONSTRAINT posting_hold_once UNIQUE (invoice_version_id, reason)
  `);
  await sql(`
    CREATE INDEX posting_hold_open
      ON posting_hold (tenant_id, reason) WHERE released_at IS NULL
  `);

  for (const table of TABLES) {
    await isolateByTenant(context, table);
  }
  for (const [table, column, referencedTable] of REFERENCES) {
    await referenceWithinTenant(context, table, column, referencedTable);
  }
}

async function down({ queryInterface, transaction }: MigrationContext) {
  const sql = (statement: string) =>
    queryInterface.sequelize.query(statement, { transaction });
  await queryInterface.dropTable('posting_hold', { transaction });
  await queryInterface.dropTable('account_mapping', { transaction });
  await queryInterface.dropTable('journal_line', { transaction });
  await queryInterface.dropTable('journal_entry', { transaction });
  await sql('DROP FUNCTION journal_immutable()');
  await sql('DROP FUNCTION journal_entry_must_balance()');
  // Added here because the journal was the first to refer to accounts.
  await sql('ALTER TABLE account DROP CONSTRAINT account_tenant_and_id_unique');
}

/** The journal migration: entries, lines, account mappings and holds. */
export const migration: Migration = {
  name: '20261129114500-journal',
  up,
  down,
};
