import { DataTypes } from 'sequelize';
import type { Migration, MigrationContext } from './types.js';

// 003: a row's values by column name, stored beside its original text.
//
// The original text stays the evidence. But to read "the value in column
// Brutto" from it, a later stage would need the file's header and its
// separator again. So landing stores the split once: for a CSV row the
// values by column name, for a bank transaction its JSON object. NULL
// means the row could not be split (wrong number of fields).
//
// Like the text, the values are fixed at landing: the write-once trigger of
// migration 001 is extended to refuse any change to them.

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
  // The function as migration 001 created it, then the column.
  await queryInterface.sequelize.query(`${FUNCTION_HEADER}${FUNCTION_FOOTER}`, {
    transaction,
  });
  await queryInterface.removeColumn('raw_record', 'fields', { transaction });
}

export const migration: Migration = {
  name: '003-raw-record-fields',
  up,
  down,
};
