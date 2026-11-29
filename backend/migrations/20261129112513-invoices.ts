/**
 * Adds invoice (number, direction, partner), invoice_version (what an
 * export said about it) and the view invoice_current, which gives the valid
 * versions. Enforced by the database: a version cannot be changed, the same
 * content is stored once per invoice, and a version is replaced at most
 * once, so exactly one version of an invoice is current.
 */
import { DataTypes, literal } from 'sequelize';
import { APP_ROLE } from './20261129102540-foundation.js';
import { isolateByTenant } from './support/tenant-isolation.js';
import type { Migration, MigrationContext } from './types.js';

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

// BIGINT, so that no total can overflow.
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
      version_no: { type: DataTypes.INTEGER, allowNull: false },
      raw_record_id: {
        type: DataTypes.UUID,
        allowNull: false,
        references: { model: 'raw_record', key: 'id' },
      },
      // SHA-256 of the normalised content: rows that differ only in date format
      // have the same hash.
      content_hash: { type: DataTypes.CHAR(64), allowNull: false },
      invoice_date: { type: DataTypes.DATEONLY, allowNull: false },
      due_date: { type: DataTypes.DATEONLY, allowNull: false },
      currency: { type: DataTypes.TEXT, allowNull: false },
      // In the invoice's own currency. Negative for a credit note.
      net_cents: cents,
      vat_cents: cents,
      gross_cents: cents,
      vat_rate: { type: DataTypes.INTEGER, allowNull: false },
      kind: { type: DataTypes.TEXT, allowNull: false },
      description: { type: DataTypes.TEXT, allowNull: true },
      source_status: { type: DataTypes.TEXT, allowNull: false },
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

  // security_invoker: without it a view runs with its owner's rights and
  // would show every tenant's rows.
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

/** The invoices migration: invoice, invoice_version and invoice_current. */
export const migration: Migration = {
  name: '20261129112513-invoices',
  up,
  down,
};
