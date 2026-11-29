import { DelayedError, UnrecoverableError, type Job } from 'bullmq';
import type { Sequelize } from 'sequelize';
import { withTenantLock } from '../db/tenant-lock.js';
import { runBatch, type BatchResult } from '../pipeline/run-batch.js';
import { StageFailure } from '../pipeline/stage.js';
import type { JobsConfig } from './jobs.config.js';

export const LOAD_QUEUE = 'loads';

// All a job carries. Nothing of the export goes through the queue.
export interface LoadJobData {
  tenantId: string;
  batch: string;
}

// One job per batch of a tenant: starting it twice queues it once.
export function loadJobId(tenantId: string, batch: string): string {
  return `load_${tenantId}_${batch}`;
}

// Safe to run any number of times: a stage that is done is skipped, and
// each stage is one transaction. So a retry, or another worker taking over
// after a crash, continues where the last attempt stopped.
export async function processLoad(
  sequelize: Sequelize,
  config: JobsConfig,
  job: Job<LoadJobData>,
  token: string | undefined,
): Promise<BatchResult> {
  const { tenantId, batch } = job.data;
  let outcome;
  try {
    outcome = await withTenantLock(sequelize, tenantId, () =>
      runBatch(sequelize, tenantId, config.exportDir, batch),
    );
  } catch (error) {
    // Trying again does not repair a file: only the unexpected is retried.
    if (error instanceof StageFailure) {
      throw new UnrecoverableError(error.message);
    }
    throw error;
  }
  if (!outcome.acquired) {
    // Another load of this tenant is running. This is not a failed attempt.
    await job.moveToDelayed(Date.now() + config.busyDelayMs, token);
    throw new DelayedError();
  }
  return outcome.value;
}
