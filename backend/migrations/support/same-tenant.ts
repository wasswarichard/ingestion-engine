/**
 * Helper for migrations: makes a reference stay within one tenant. Schema
 * layer; used by every migration that adds a reference between tenant
 * tables.
 */
import type { MigrationContext } from '../types.js';

/**
 * Makes the database refuse a row that points at another tenant's record.
 * Row-level security checks the row that is written, not what it points to;
 * a foreign key over (tenant_id, column) makes the referenced row belong to
 * the same tenant. Adds the unique (tenant_id, id) the key needs to the
 * referenced table when it is not there yet.
 *
 * @param column The column of `table` that holds the referenced row's id.
 */
export async function referenceWithinTenant(
  { queryInterface, transaction }: MigrationContext,
  table: string,
  column: string,
  referencedTable: string,
): Promise<void> {
  const sql = (statement: string) =>
    queryInterface.sequelize.query(statement, { transaction });
  await sql(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = '${referencedTable}_tenant_and_id_unique'
      ) THEN
        ALTER TABLE ${referencedTable}
          ADD CONSTRAINT ${referencedTable}_tenant_and_id_unique
          UNIQUE (tenant_id, id);
      END IF;
    END
    $$
  `);
  await sql(`
    ALTER TABLE ${table}
      ADD CONSTRAINT ${table}_${column}_same_tenant
      FOREIGN KEY (tenant_id, ${column})
      REFERENCES ${referencedTable} (tenant_id, id)
  `);
}
