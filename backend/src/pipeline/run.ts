import type { Sequelize } from 'sequelize';
import { ImportRun } from '../db/models/index.js';
import type { RunStatus } from '../db/models/import-run.model.js';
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

export async function setRunStatus(
  sequelize: Sequelize,
  tenantId: string,
  runId: string,
  status: RunStatus,
  error: string | null = null,
): Promise<void> {
  await withTenant(sequelize, tenantId, (transaction) =>
    ImportRun.update(
      {
        status,
        error,
        finishedAt: status === 'running' ? null : new Date(),
      },
      { where: { id: runId }, transaction },
    ),
  );
}
