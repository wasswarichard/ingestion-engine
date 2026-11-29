import type { MigrationContext } from '../types.js';

// Row-level security checks the row that is written, not what it points
// to: a plain foreign key would accept another tenant's row. A foreign key
// over (tenant_id, column) requires the referenced row to be of the same
// tenant. A NULL column is not checked.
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
