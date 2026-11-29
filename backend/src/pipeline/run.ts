/**
 * The record of one load of one batch (`import_run`): created when the load
 * starts, and given its final status when it ends. Used by the batch runner
 * and by verify.
 */
import type { Sequelize } from 'sequelize';
import { ImportRun } from '../db/models/index.js';
import type { RunStatus } from '../db/models/import-run.model.js';
import { withTenant } from '../db/tenant.js';

/**
 * Returns the load of a batch, starting its record when there is none. A
 * batch has exactly one run (unique in the database), so loading it again
 * continues the same run.
 *
 * @param batch - The name of the batch, as `planExport` gives it.
 */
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

/**
 * Records where a load stands: running, done or failed. Any status but
 * `running` also sets the time it finished.
 *
 * @param error - The reason shown to the finance lead when the load failed;
 *   left out, it clears an earlier reason.
 */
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

/** What the finance lead reads when a load was interrupted too often. */
export const ABANDONED_FAILURE =
  'The load was interrupted several times and has been stopped. Nothing was half-booked; it can be started again.';

/**
 * Marks a load that is recorded as running, but that nothing runs any
 * more, as failed. A run that has ended, as done or as failed, is left as
 * it is.
 */
export async function abandonRun(
  sequelize: Sequelize,
  tenantId: string,
  batch: string,
): Promise<void> {
  await withTenant(sequelize, tenantId, (transaction) =>
    ImportRun.update(
      { status: 'failed', error: ABANDONED_FAILURE, finishedAt: new Date() },
      { where: { batch, status: 'running' }, transaction },
    ),
  );
}
