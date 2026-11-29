import type { Sequelize, Transaction } from 'sequelize';
import { QueryTypes } from 'sequelize';
import {
  APP_ROLE,
  TENANT_SETTING,
} from '../../migrations/20261129102540-foundation.js';

// Becomes the application role with the tenant set, so row-level security
// applies. Both are LOCAL: they end with the transaction, so a pooled
// connection cannot carry a tenant into the next request.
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

// Runs as the owner: creating a customer is not something the application
// role may do.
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
