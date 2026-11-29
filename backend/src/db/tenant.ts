/**
 * Entry points for working as one customer (tenant). Database layer: every
 * read and write of a tenant's data goes through withTenant, so row-level
 * security applies to it.
 */
import type { Sequelize, Transaction } from 'sequelize';
import { QueryTypes } from 'sequelize';
import {
  APP_ROLE,
  TENANT_SETTING,
} from '../../migrations/20261129102540-foundation.js';

/**
 * Runs the work in one transaction that sees and writes only this tenant's
 * rows. The transaction switches to the application role and sets the
 * tenant, so row-level security applies. Both end with the transaction, so
 * a pooled connection cannot carry a tenant into the next request.
 *
 * @param work Must pass the transaction it receives to every query.
 * @returns What the work returns, once the transaction has committed.
 */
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

/**
 * Finds the customer with this slug, or creates it. Runs as the owner:
 * creating a customer is not something the application role may do.
 *
 * @param name Used only when the tenant is created; an existing tenant
 * keeps its name.
 * @returns The tenant's id.
 */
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
