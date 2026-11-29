import type { MigrationContext } from '../types.js';
import { APP_ROLE, TENANT_SETTING } from '../20261129102540-foundation.js';

// NULL when none is set (see the foundation migration for the NULLIF).
const CURRENT_TENANT = `NULLIF(current_setting('${TENANT_SETTING}', true), '')::uuid`;

// Row-level security on; the application role may read, insert and update
// but not delete.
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
