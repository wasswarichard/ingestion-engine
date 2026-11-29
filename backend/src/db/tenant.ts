import type { Sequelize, Transaction } from 'sequelize';
import { QueryTypes } from 'sequelize';
import { APP_ROLE, TENANT_SETTING } from '../../migrations/001-foundation.js';

// Runs one unit of work for one tenant, in one transaction.
//
// Inside it the connection gives up the owner's rights and becomes the
// application role, and the tenant is set. Row-level security then limits
// every statement to that tenant's rows, including statements that forget
// to filter. Both settings are LOCAL: PostgreSQL discards them when the
// transaction ends, so the pooled connection goes back clean and the next
// request cannot inherit this tenant.
//
// Every read and write of tenant data goes through this function. The
// work must pass the transaction to every query it makes.
export async function withTenant<T>(
  sequelize: Sequelize,
  tenantId: string,
  work: (transaction: Transaction) => Promise<T>,
): Promise<T> {
  return sequelize.transaction(async (transaction) => {
    await sequelize.query(`SELECT set_config('${TENANT_SETTING}', $1, true)`, {
      bind: [tenantId],
      transaction,
    });
    await sequelize.query(`SET LOCAL ROLE ${APP_ROLE}`, { transaction });
    return work(transaction);
  });
}

// Returns the id of the tenant with this slug, creating it on first use.
// It runs as the owner: creating a customer is not something the
// application role may do.
export async function ensureTenant(
  sequelize: Sequelize,
  slug: string,
  name: string,
): Promise<string> {
  const rows = await sequelize.query<{ id: string }>(
    `INSERT INTO tenant (slug, name) VALUES ($1, $2)
     ON CONFLICT (slug) DO UPDATE SET slug = EXCLUDED.slug
     RETURNING id`,
    { bind: [slug, name], type: QueryTypes.SELECT },
  );
  // INSERT ... ON CONFLICT DO UPDATE ... RETURNING always returns exactly
  // one row: the new tenant, or the existing one.
  return rows[0].id;
}
