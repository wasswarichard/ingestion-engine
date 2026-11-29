/**
 * Adds the tenant to every reference created by the migrations before it
 * (foundation, master-data, invoices). Enforced by the database afterwards:
 * a row cannot point at another tenant's record. Later migrations do this
 * for their own tables.
 */
import { referenceWithinTenant } from './support/same-tenant.js';
import type { Migration, MigrationContext } from './types.js';

// [table, column, referenced table]
const REFERENCES: [string, string, string][] = [
  // foundation
  ['run_stage', 'run_id', 'import_run'],
  ['source_file', 'run_id', 'import_run'],
  ['raw_record', 'source_file_id', 'source_file'],
  ['raw_record', 'duplicate_of_id', 'raw_record'],
  // master-data
  ['partner', 'raw_record_id', 'raw_record'],
  ['partner', 'merged_into_id', 'partner'],
  ['account', 'raw_record_id', 'raw_record'],
  ['fx_rate', 'raw_record_id', 'raw_record'],
  ['issue', 'raw_record_id', 'raw_record'],
  // invoices
  ['invoice', 'partner_id', 'partner'],
  ['invoice_version', 'invoice_id', 'invoice'],
  ['invoice_version', 'raw_record_id', 'raw_record'],
  ['invoice_version', 'supersedes_id', 'invoice_version'],
];

const REFERENCED_TABLES = [
  'import_run',
  'source_file',
  'raw_record',
  'partner',
  'invoice',
  'invoice_version',
];

async function up(context: MigrationContext) {
  for (const [table, column, referencedTable] of REFERENCES) {
    await referenceWithinTenant(context, table, column, referencedTable);
  }
}

async function down({ queryInterface, transaction }: MigrationContext) {
  const sql = (statement: string) =>
    queryInterface.sequelize.query(statement, { transaction });
  for (const [table, column] of REFERENCES) {
    await sql(
      `ALTER TABLE ${table} DROP CONSTRAINT ${table}_${column}_same_tenant`,
    );
  }
  for (const table of REFERENCED_TABLES) {
    await sql(
      `ALTER TABLE ${table} DROP CONSTRAINT ${table}_tenant_and_id_unique`,
    );
  }
}

/** The migration that ties the earlier references to the tenant. */
export const migration: Migration = {
  name: '20261129113000-same-tenant-references',
  up,
  down,
};
