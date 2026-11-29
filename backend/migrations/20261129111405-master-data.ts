/**
 * Adds the master data (partner, account, fx_rate) and issue, the findings
 * about rows. Every row points to the source row it came from. Enforced by
 * the database: one partner per number, one account per number, one rate
 * per day and currency, a rate above zero, one finding of a kind per row.
 */
import { DataTypes, literal } from 'sequelize';
import { isolateByTenant } from './support/tenant-isolation.js';
import type { Migration, MigrationContext } from './types.js';

const TABLES = ['partner', 'account', 'fx_rate', 'issue'];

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

const rawRecordId = {
  type: DataTypes.UUID,
  allowNull: false,
  references: { model: 'raw_record', key: 'id' },
};

const createdAt = {
  type: DataTypes.DATE,
  allowNull: false,
  defaultValue: literal('now()'),
};

async function up(context: MigrationContext) {
  const { queryInterface, transaction } = context;
  const sql = (statement: string) =>
    queryInterface.sequelize.query(statement, { transaction });

  // Stored as exported, not corrected: empty is NULL, and a wrong-looking
  // value is kept and reported as an issue.
  await queryInterface.createTable(
    'partner',
    {
      id,
      tenant_id: tenantId,
      partner_no: { type: DataTypes.TEXT, allowNull: false },
      name: { type: DataTypes.TEXT, allowNull: false },
      type: { type: DataTypes.TEXT, allowNull: false },
      country: { type: DataTypes.TEXT, allowNull: true },
      vat_id: { type: DataTypes.TEXT, allowNull: true },
      iban: { type: DataTypes.TEXT, allowNull: true },
      email: { type: DataTypes.TEXT, allowNull: true },
      contact_person: { type: DataTypes.TEXT, allowNull: true },
      city: { type: DataTypes.TEXT, allowNull: true },
      created_on: { type: DataTypes.DATEONLY, allowNull: true },
      raw_record_id: rawRecordId,
      // Set by a merge decision, never by the import.
      merged_into_id: {
        type: DataTypes.UUID,
        allowNull: true,
        references: { model: 'partner', key: 'id' },
      },
      created_at: createdAt,
    },
    { transaction },
  );
  await sql(`
    ALTER TABLE partner
      ADD CONSTRAINT partner_no_unique UNIQUE (tenant_id, partner_no),
      ADD CONSTRAINT partner_type_check
      CHECK (type IN ('customer', 'supplier')),
      ADD CONSTRAINT partner_not_merged_into_itself
      CHECK (merged_into_id IS DISTINCT FROM id)
  `);

  await queryInterface.createTable(
    'account',
    {
      id,
      tenant_id: tenantId,
      // Text: a label ("0420" exists in other charts), never calculated with.
      number: { type: DataTypes.TEXT, allowNull: false },
      name: { type: DataTypes.TEXT, allowNull: false },
      type: { type: DataTypes.TEXT, allowNull: false },
      raw_record_id: rawRecordId,
      created_at: createdAt,
    },
    { transaction },
  );
  await sql(`
    ALTER TABLE account
      ADD CONSTRAINT account_number_unique UNIQUE (tenant_id, number),
      ADD CONSTRAINT account_type_check
      CHECK (type IN ('asset', 'liability', 'revenue', 'expense'))
  `);

  await queryInterface.createTable(
    'fx_rate',
    {
      id,
      tenant_id: tenantId,
      rate_date: { type: DataTypes.DATEONLY, allowNull: false },
      currency: { type: DataTypes.TEXT, allowNull: false },
      // Units per 1 EUR in ten-thousandths: 1.2345 is 12345.
      rate_e4: { type: DataTypes.INTEGER, allowNull: false },
      raw_record_id: rawRecordId,
      created_at: createdAt,
    },
    { transaction },
  );
  await sql(`
    ALTER TABLE fx_rate
      ADD CONSTRAINT fx_rate_day_unique UNIQUE (tenant_id, rate_date, currency),
      ADD CONSTRAINT fx_rate_currency_check CHECK (currency ~ '^[A-Z]{3}$'),
      -- A rate is divided by.
      ADD CONSTRAINT fx_rate_positive_check CHECK (rate_e4 > 0)
  `);

  await queryInterface.createTable(
    'issue',
    {
      id,
      tenant_id: tenantId,
      raw_record_id: rawRecordId,
      code: { type: DataTypes.TEXT, allowNull: false },
      severity: { type: DataTypes.TEXT, allowNull: false },
      detail: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
      created_at: createdAt,
    },
    { transaction },
  );
  await sql(`
    ALTER TABLE issue
      -- One finding of a kind per row: validating a row again does not
      -- report the same thing twice.
      ADD CONSTRAINT issue_once_per_row UNIQUE (raw_record_id, code),
      ADD CONSTRAINT issue_severity_check
      CHECK (severity IN ('info', 'warning', 'error'))
  `);
  await sql(`CREATE INDEX issue_by_code ON issue (tenant_id, code)`);

  for (const table of TABLES) {
    await isolateByTenant(context, table);
  }
}

async function down({ queryInterface, transaction }: MigrationContext) {
  for (const table of [...TABLES].reverse()) {
    await queryInterface.dropTable(table, { transaction });
  }
}

/** The master-data migration: partner, account, fx_rate and issue. */
export const migration: Migration = {
  name: '20261129111405-master-data',
  up,
  down,
};
