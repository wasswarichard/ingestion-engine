import { DataTypes, literal } from 'sequelize';
import { APP_ROLE } from './001-foundation.js';
import { isolateByTenant } from './support/tenant-isolation.js';
import type { Migration, MigrationContext } from './types.js';

// 004: invoices and their versions.
//
//   invoice          the invoice as an identity: its number, its direction
//                    and its partner. One row per invoice number.
//   invoice_version  one state of that invoice as an export delivered it:
//                    dates, amounts, kind and status. A corrected invoice
//                    is a new version that names the one it replaces.
//
// A version is never changed or deleted. What the invoice "is now" is the
// version that no other version replaces; the view invoice_current gives
// exactly those.

const TABLES = ['invoice', 'invoice_version'];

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

// Money: a whole number of cents. BIGINT, so that no total can overflow.
const cents = { type: DataTypes.BIGINT, allowNull: false };

async function up(context: MigrationContext) {
  const { queryInterface, transaction } = context;
  const sql = (statement: string) =>
    queryInterface.sequelize.query(statement, { transaction });

  await queryInterface.createTable(
    'invoice',
    {
      id,
      tenant_id: tenantId,
      invoice_no: { type: DataTypes.TEXT, allowNull: false },
      // outgoing: we invoiced a customer. incoming: a supplier invoiced us.
      direction: { type: DataTypes.TEXT, allowNull: false },
      partner_id: {
        type: DataTypes.UUID,
        allowNull: false,
        references: { model: 'partner', key: 'id' },
      },
      created_at: createdAt,
    },
    { transaction },
  );
  await sql(`
    ALTER TABLE invoice
      ADD CONSTRAINT invoice_no_unique UNIQUE (tenant_id, invoice_no),
      ADD CONSTRAINT invoice_direction_check
      CHECK (direction IN ('outgoing', 'incoming'))
  `);
  await sql(`CREATE INDEX invoice_by_partner ON invoice (partner_id)`);

  await queryInterface.createTable(
    'invoice_version',
    {
      id,
      tenant_id: tenantId,
      invoice_id: {
        type: DataTypes.UUID,
        allowNull: false,
        references: { model: 'invoice', key: 'id' },
      },
      // 1 for the first version of an invoice, counting up.
      version_no: { type: DataTypes.INTEGER, allowNull: false },
      // The source row this version was read from.
      raw_record_id: {
        type: DataTypes.UUID,
        allowNull: false,
        references: { model: 'raw_record', key: 'id' },
      },
      // SHA-256 of the version's content after normalisation. Two rows
      // that differ only in how a date is written have the same hash.
      content_hash: { type: DataTypes.CHAR(64), allowNull: false },
      invoice_date: { type: DataTypes.DATEONLY, allowNull: false },
      due_date: { type: DataTypes.DATEONLY, allowNull: false },
      currency: { type: DataTypes.TEXT, allowNull: false },
      // In the invoice's own currency. Negative for a credit note.
      net_cents: cents,
      vat_cents: cents,
      gross_cents: cents,
      // A whole percentage: 19, 7 or 0.
      vat_rate: { type: DataTypes.INTEGER, allowNull: false },
      kind: { type: DataTypes.TEXT, allowNull: false },
      description: { type: DataTypes.TEXT, allowNull: true },
      // The status column of the export: 'open' or 'corrected'.
      source_status: { type: DataTypes.TEXT, allowNull: false },
      // The version this one replaces. NULL for a first version.
      supersedes_id: {
        type: DataTypes.UUID,
        allowNull: true,
        references: { model: 'invoice_version', key: 'id' },
      },
      created_at: createdAt,
    },
    { transaction },
  );
  await sql(`
    ALTER TABLE invoice_version
      -- The same content is the same version: loading an export again
      -- cannot create a second one.
      ADD CONSTRAINT invoice_version_content_unique
      UNIQUE (invoice_id, content_hash),
      ADD CONSTRAINT invoice_version_no_unique UNIQUE (invoice_id, version_no),
      -- A version is replaced at most once, so the versions of an invoice
      -- form one line and exactly one of them is current.
      ADD CONSTRAINT invoice_version_superseded_once UNIQUE (supersedes_id),
      ADD CONSTRAINT invoice_version_not_its_own_successor
      CHECK (supersedes_id IS DISTINCT FROM id),
      ADD CONSTRAINT invoice_version_no_check CHECK (version_no >= 1),
      ADD CONSTRAINT invoice_version_hash_check
      CHECK (content_hash ~ '^[0-9a-f]{64}$'),
      ADD CONSTRAINT invoice_version_currency_check
      CHECK (currency ~ '^[A-Z]{3}$'),
      ADD CONSTRAINT invoice_version_vat_rate_check
      CHECK (vat_rate BETWEEN 0 AND 100),
      ADD CONSTRAINT invoice_version_kind_check
      CHECK (kind IN ('invoice', 'credit_note')),
      ADD CONSTRAINT invoice_version_status_check
      CHECK (source_status IN ('open', 'corrected'))
  `);
  await sql(
    `CREATE INDEX invoice_version_by_invoice ON invoice_version (invoice_id)`,
  );

  // Financial history is append-only: a version, once stored, is evidence
  // of what an export said and cannot be altered.
  await sql(`
    CREATE FUNCTION invoice_version_immutable() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'invoice_version: a stored version cannot be changed';
    END
    $$
  `);
  await sql(`
    CREATE TRIGGER invoice_version_immutable
      BEFORE UPDATE ON invoice_version
      FOR EACH ROW EXECUTE FUNCTION invoice_version_immutable()
  `);

  for (const table of TABLES) {
    await isolateByTenant(context, table);
  }

  // The valid version of each invoice: the one no other version replaces.
  // security_invoker makes the view apply the row-level security of whoever
  // queries it; without it a view runs with its owner's rights and would
  // show every tenant's rows.
  await sql(`
    CREATE VIEW invoice_current WITH (security_invoker = true) AS
    SELECT version.*
    FROM invoice_version AS version
    WHERE NOT EXISTS (
      SELECT 1 FROM invoice_version AS newer
      WHERE newer.supersedes_id = version.id
    )
  `);
  await sql(`GRANT SELECT ON invoice_current TO ${APP_ROLE}`);
}

async function down({ queryInterface, transaction }: MigrationContext) {
  const sql = (statement: string) =>
    queryInterface.sequelize.query(statement, { transaction });
  await sql('DROP VIEW invoice_current');
  await queryInterface.dropTable('invoice_version', { transaction });
  await sql('DROP FUNCTION invoice_version_immutable()');
  await queryInterface.dropTable('invoice', { transaction });
}

export const migration: Migration = { name: '004-invoices', up, down };
