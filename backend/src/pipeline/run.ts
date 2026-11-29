import type { Sequelize } from 'sequelize';
import { ImportRun } from '../db/models/index.js';
import { withTenant } from '../db/tenant.js';

// A batch has exactly one run (unique in the database).
export async function findOrCreateRun(
  sequelize: Sequelize,
  tenantId: string,
  batch: string,
): Promise<ImportRun> {
  return withTenant(sequelize, tenantId, async (transaction) => {
    const [run] = await ImportRun.findOrCreate({
      where: { batch },
      defaults: { tenantId, batch, status: 'running', startedAt: new Date() },
      transaction,
    });
    return run;
  });
}
