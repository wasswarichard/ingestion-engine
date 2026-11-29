import type { Sequelize } from 'sequelize';
import { loadInvoices } from './invoices.js';
import { landBatch } from './land.js';
import { loadMasterData } from './master-data.js';
import { postInvoices } from './post.js';
import { findOrCreateRun, setRunStatus } from './run.js';
import { runStage, StageFailure, type StageCounts } from './stage.js';

export interface BatchResult {
  batch: string;
  stages: { stage: string; counts: StageCounts }[];
}

// What the finance lead is told when a load stops for a reason that was
// not written for them.
export const UNEXPECTED_FAILURE =
  'The load stopped because of an unexpected error. Nothing was half-booked; it can be started again.';

// Takes one batch through its stages, in order. A stage that is already
// done is skipped, so calling this again after a failure continues at the
// stage that failed.
export async function runBatch(
  sequelize: Sequelize,
  tenantId: string,
  exportDir: string,
  batch: string,
): Promise<BatchResult> {
  const run = await findOrCreateRun(sequelize, tenantId, batch);
  await setRunStatus(sequelize, tenantId, run.id, 'running');

  const steps: [
    'land' | 'parse' | 'resolve' | 'post',
    () => Promise<StageCounts>,
  ][] = [
    ['land', () => landBatch(sequelize, tenantId, run.id, exportDir, batch)],
    ['parse', () => loadMasterData(sequelize, tenantId)],
    ['resolve', () => loadInvoices(sequelize, tenantId)],
    ['post', () => postInvoices(sequelize, tenantId)],
  ];
  const stages: BatchResult['stages'] = [];
  try {
    for (const [stage, work] of steps) {
      const counts = await runStage(sequelize, tenantId, run.id, stage, work);
      stages.push({ stage, counts });
    }
  } catch (error) {
    const message =
      error instanceof StageFailure ? error.message : UNEXPECTED_FAILURE;
    await setRunStatus(sequelize, tenantId, run.id, 'failed', message);
    throw error;
  }
  await setRunStatus(sequelize, tenantId, run.id, 'done');
  return { batch, stages };
}
