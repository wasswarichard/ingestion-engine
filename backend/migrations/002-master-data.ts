import { DataTypes, literal } from 'sequelize';
import { isolateByTenant } from './support/tenant-isolation.js';
import type { Migration, MigrationContext } from './types.js';

// 002: the master data the books refer to, and the findings about rows.
//
//   partner   a customer or supplier, as exported
//   account   one account of the customer's chart
//   fx_rate   one reference rate for one day and currency
//   issue     a finding about a source row: what is wrong or noteworthy
//
// Every row of these tables points to the source row it came from.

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

// The source row a record was read from: the path back to file and line.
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

  // Master data is stored as exported, not corrected: where the export is
  // empty the column is NULL, and a value that looks wrong (a VAT id of
  // "n/a") is kept and reported as an issue.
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
      // Set by a merge decision: this partner is the same company as the
      // one named here. Never set by the import itself.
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
      // Text, not a number: an account number is a label ("0420" exists in
      // other charts) and is never calculated with.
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
      // Units of the currency per 1 EUR, in ten-thousandths: 1.0889 is
      // stored as 10889. A whole number, so no rate is ever a fraction.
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
      // What was found, as a stable code ('country_missing'). The wording
      // shown to the finance lead belongs to the interface.
      code: { type: DataTypes.TEXT, allowNull: false },
      severity: { type: DataTypes.TEXT, allowNull: false },
      // Which field, which other record: what the interface needs to
      // explain the finding.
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
  // The overview counts findings by kind.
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

export const migration: Migration = { name: '002-master-data', up, down };
