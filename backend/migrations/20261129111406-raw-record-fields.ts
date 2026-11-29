import { DataTypes } from 'sequelize';
import type { Migration, MigrationContext } from './types.js';

// A row's values by column name, split once at landing and stored beside
// its text: no later stage needs the file's header again. NULL when the row
// could not be split. The write-once trigger of the foundation migration is extended to cover it.

const FUNCTION_HEADER = `
  CREATE OR REPLACE FUNCTION raw_record_write_once() RETURNS trigger
  LANGUAGE plpgsql AS $$
  BEGIN
    IF NEW.id <> OLD.id
       OR NEW.tenant_id <> OLD.tenant_id
       OR NEW.source_file_id <> OLD.source_file_id
       OR NEW.line_no <> OLD.line_no
       OR NEW.raw <> OLD.raw
       OR NEW.row_hash <> OLD.row_hash`;

const FUNCTION_FOOTER = ` THEN
      RAISE EXCEPTION 'raw_record: a row as it arrived cannot be changed';
    END IF;
    IF OLD.outcome IS NOT NULL THEN
      RAISE EXCEPTION 'raw_record: the outcome is written once';
    END IF;
    RETURN NEW;
  END
  $$`;

async function up({ queryInterface, transaction }: MigrationContext) {
  await queryInterface.addColumn(
    'raw_record',
    'fields',
    { type: DataTypes.JSONB, allowNull: true },
    { transaction },
  );
  await queryInterface.sequelize.query(
    `${FUNCTION_HEADER}
       OR NEW.fields IS DISTINCT FROM OLD.fields${FUNCTION_FOOTER}`,
    { transaction },
  );
}

async function down({ queryInterface, transaction }: MigrationContext) {
  // The function as the foundation migration created it, then the column.
  await queryInterface.sequelize.query(`${FUNCTION_HEADER}${FUNCTION_FOOTER}`, {
    transaction,
  });
  await queryInterface.removeColumn('raw_record', 'fields', { transaction });
}

export const migration: Migration = {
  name: '20261129111406-raw-record-fields',
  up,
  down,
};
