import type { Sequelize } from 'sequelize';
import { ImportRun } from '../db/models/index.js';
import { withTenant } from '../db/tenant.js';

// Returns the run that loads this batch for this tenant, creating it when
// the batch has not been started before. A batch has exactly one run
// (unique in the database), so asking again finds the same one.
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
