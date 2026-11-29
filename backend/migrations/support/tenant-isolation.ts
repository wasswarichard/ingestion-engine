/**
 * Helper for migrations: puts a table under tenant isolation. Schema layer;
 * used by every migration after the foundation for the tables it creates.
 */
import type { MigrationContext } from '../types.js';
import { APP_ROLE, TENANT_SETTING } from '../20261129102540-foundation.js';

// NULL when none is set (see the foundation migration for the NULLIF).
const CURRENT_TENANT = `NULLIF(current_setting('${TENANT_SETTING}', true), '')::uuid`;

/**
 * Limits a table to the tenant of the current transaction. Turns row-level
 * security on with a policy on `tenant_id` for reading and writing, and
 * lets the application role read, insert and update but not delete.
 *
 * @param table A table that has a `tenant_id` column.
 */
export async function isolateByTenant(
  { queryInterface, transaction }: MigrationContext,
  table: string,
): Promise<void> {
  const sql = (statement: string) =>
    queryInterface.sequelize.query(statement, { transaction });
  await sql(`GRANT SELECT, INSERT, UPDATE ON ${table} TO ${APP_ROLE}`);
  await sql(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
  await sql(`
    CREATE POLICY tenant_isolation ON ${table}
      USING (tenant_id = ${CURRENT_TENANT})
      WITH CHECK (tenant_id = ${CURRENT_TENANT})
  `);
}
