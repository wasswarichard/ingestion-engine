import type { MigrationContext } from '../types.js';
import { APP_ROLE, TENANT_SETTING } from '../001-foundation.js';

// The tenant of the current transaction, as SQL; NULL when none is set
// (see migration 001 for why NULLIF is needed).
const CURRENT_TENANT = `NULLIF(current_setting('${TENANT_SETTING}', true), '')::uuid`;

// Gives a new table the same isolation as the tables of migration 001:
// the application role may read, insert and update but not delete, and
// row-level security limits every statement to the current tenant's rows.
// Every table with a tenant_id column is passed through this.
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
