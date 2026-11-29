/**
 * Adds bank_transaction and payment_match, and lets a journal entry or a
 * hold be about a bank transaction. Enforced by the database: an entry or a
 * hold is about an invoice version or a bank transaction, exactly one of
 * the two; a transaction is matched to an invoice at most once; a match
 * cannot be changed.
 */
import { DataTypes, literal } from 'sequelize';
import { referenceWithinTenant } from './support/same-tenant.js';
import { isolateByTenant } from './support/tenant-isolation.js';
import type { Migration, MigrationContext } from './types.js';

const TABLES = ['bank_transaction', 'payment_match'];

// [table, column, referenced table]
const REFERENCES: [string, string, string][] = [
  ['bank_transaction', 'raw_record_id', 'raw_record'],
  ['payment_match', 'bank_transaction_id', 'bank_transaction'],
  ['payment_match', 'invoice_id', 'invoice'],
  ['journal_entry', 'bank_transaction_id', 'bank_transaction'],
  ['posting_hold', 'bank_transaction_id', 'bank_transaction'],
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
    'bank_transaction',
    {
      id,
      tenant_id: tenantId,
      tx_id: { type: DataTypes.TEXT, allowNull: false },
      booking_date: { type: DataTypes.DATEONLY, allowNull: false },
      value_date: { type: DataTypes.DATEONLY, allowNull: false },
      // Above zero: money received. Below zero: money paid.
      amount_cents: { type: DataTypes.BIGINT, allowNull: false },
      currency: { type: DataTypes.TEXT, allowNull: false },
      counterparty_name: { type: DataTypes.TEXT, allowNull: true },
      counterparty_iban: { type: DataTypes.TEXT, allowNull: true },
      reference: { type: DataTypes.TEXT, allowNull: true },
      raw_record_id: reference('raw_record', false),
      created_at: createdAt,
    },
    { transaction },
  );
  await sql(`
    ALTER TABLE bank_transaction
      ADD CONSTRAINT bank_transaction_tx_unique UNIQUE (tenant_id, tx_id),
      ADD CONSTRAINT bank_transaction_currency_check
      CHECK (currency ~ '^[A-Z]{3}$'),
      ADD CONSTRAINT bank_transaction_amount_check CHECK (amount_cents <> 0)
  `);

  await queryInterface.createTable(
    'payment_match',
    {
      id,
      tenant_id: tenantId,
      bank_transaction_id: reference('bank_transaction', false),
      invoice_id: reference('invoice', false),
      // One transaction can pay two invoices: each match has its share.
      amount_cents: { type: DataTypes.BIGINT, allowNull: false },
      rule_id: { type: DataTypes.TEXT, allowNull: false },
      created_at: createdAt,
    },
    { transaction },
  );
  await sql(`
    ALTER TABLE payment_match
      ADD CONSTRAINT payment_match_once UNIQUE (bank_transaction_id, invoice_id),
      ADD CONSTRAINT payment_match_amount_check CHECK (amount_cents > 0),
      ADD CONSTRAINT payment_match_rule_check CHECK (rule_id <> '')
  `);
  await sql(
    `CREATE INDEX payment_match_by_invoice ON payment_match (invoice_id)`,
  );
  await sql(`
    CREATE TRIGGER payment_match_immutable
      BEFORE UPDATE ON payment_match
      FOR EACH ROW EXECUTE FUNCTION journal_immutable()
  `);

  for (const table of ['journal_entry', 'posting_hold']) {
    await queryInterface.addColumn(
      table,
      'bank_transaction_id',
      reference('bank_transaction', true),
      { transaction },
    );
    await sql(
      `ALTER TABLE ${table} ALTER COLUMN invoice_version_id DROP NOT NULL`,
    );
    await sql(`
      ALTER TABLE ${table}
        ADD CONSTRAINT ${table}_one_subject_check
        CHECK (num_nonnulls(invoice_version_id, bank_transaction_id) = 1)
    `);
  }
  await sql(`
    CREATE INDEX journal_entry_by_bank_transaction
      ON journal_entry (bank_transaction_id)
  `);
  await sql(`
    ALTER TABLE posting_hold
      ADD CONSTRAINT posting_hold_once_per_transaction
      UNIQUE (bank_transaction_id, reason)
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
  // Bookings about a bank transaction cannot outlive its table. Done by the
  // owner; the journal's trigger forbids changes, not this removal.
  await sql('DELETE FROM posting_hold WHERE bank_transaction_id IS NOT NULL');
  await sql(`
    DELETE FROM journal_line WHERE entry_id IN
      (SELECT id FROM journal_entry WHERE bank_transaction_id IS NOT NULL)
  `);
  await sql('DELETE FROM journal_entry WHERE bank_transaction_id IS NOT NULL');
  for (const table of ['posting_hold', 'journal_entry']) {
    await sql(
      `ALTER TABLE ${table} DROP CONSTRAINT ${table}_one_subject_check`,
    );
    await queryInterface.removeColumn(table, 'bank_transaction_id', {
      transaction,
    });
    await sql(
      `ALTER TABLE ${table} ALTER COLUMN invoice_version_id SET NOT NULL`,
    );
  }
  await queryInterface.dropTable('payment_match', { transaction });
  await queryInterface.dropTable('bank_transaction', { transaction });
}

/** The bank migration: bank transactions and payment matches. */
export const migration: Migration = { name: '20261129150000-bank', up, down };
