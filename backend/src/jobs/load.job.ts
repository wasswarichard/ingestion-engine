/**
 * The load job: its queue, what it carries and what one attempt does. Sits
 * between the queue (BullMQ) and the pipeline; the worker in
 * `load.worker.ts` calls it.
 */
import { DelayedError, UnrecoverableError, type Job } from 'bullmq';
import type { Sequelize } from 'sequelize';
import { withTenantLock } from '../db/tenant-lock.js';
import { runBatch, type BatchResult } from '../pipeline/run-batch.js';
import { StageFailure } from '../pipeline/stage.js';
import type { JobsConfig } from './jobs.config.js';

/** Name of the BullMQ queue that holds the loads. */
export const LOAD_QUEUE = 'loads';

/**
 * All a load job carries: whose export and which batch of it. Nothing of
 * the export itself goes through the queue (see D70).
 */
export interface LoadJobData {
  tenantId: string;
  batch: string;
}

/**
 * Builds the id of the job that loads one batch of one tenant. The id is
 * the same each time, so starting a load twice queues it once.
 */
export function loadJobId(tenantId: string, batch: string): string {
  return `load_${tenantId}_${batch}`;
}

/**
 * Loads one batch of a tenant's export into the books, as one attempt of a
 * queued job.
 *
 * Safe to run any number of times: a stage that is done is skipped and each
 * stage is one transaction, so a retry, or another worker taking over after
 * a crash, continues where the last attempt stopped (see D70).
 *
 * @param token The worker's claim on the job, needed to put the job back
 * when the tenant is busy.
 * @returns The result of the pipeline run for this batch.
 * @throws UnrecoverableError when a stage fails because of the export
 * itself; BullMQ does not retry it.
 * @throws DelayedError when another load of the tenant holds the tenant
 * lock. The job is moved back by `busyDelayMs` and BullMQ does not count
 * an attempt.
 */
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
