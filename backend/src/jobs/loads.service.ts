/**
 * The service that starts a load by putting a job on the queue. Sits on the
 * queueing side of the jobs layer; the application and the `load` command
 * use it.
 */
import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { isBatchName } from '../core/files/export-files.js';
import { JOBS_CONFIG, type JobsConfig } from './jobs.config.js';
import { LOAD_QUEUE, loadJobId, type LoadJobData } from './load.job.js';

/** The answer to a request to start a load. */
export interface StartedLoad {
  jobId: string;
  /** False when this batch was already queued or running. */
  queued: boolean;
}

/** Queues loads of export batches for the worker. */
@Injectable()
export class LoadsService {
  private readonly logger = new Logger(LoadsService.name);

  constructor(
    @InjectQueue(LOAD_QUEUE) private readonly queue: Queue<LoadJobData>,
    @Inject(JOBS_CONFIG) private readonly config: JobsConfig,
  ) {}

  /**
   * Queues the load of one batch of a tenant's export, unless a job for it
   * is already in the queue.
   *
   * @param batch `base` or `delta-YYYY-MM-DD`.
   * @throws RangeError when `batch` is not the name of a batch.
   */
  async start(tenantId: string, batch: string): Promise<StartedLoad> {
    if (!isBatchName(batch)) {
      throw new RangeError('not the name of a batch');
    }
    const jobId = loadJobId(tenantId, batch);
    if ((await this.queue.getJob(jobId)) !== undefined) {
      return { jobId, queued: false };
    }
    await this.queue.add(
      'load',
      { tenantId, batch },
      {
        jobId,
        attempts: this.config.attempts,
        backoff: { type: 'exponential', delay: this.config.backoffMs },
        // The record of a load is its run in the database, not the job.
        removeOnComplete: true,
        removeOnFail: true,
      },
    );
    this.logger.log('Load queued', { jobId, tenantId, batch });
    return { jobId, queued: true };
  }

  /** Whether a load of the batch is in the queue: waiting or being tried. */
  async isQueued(tenantId: string, batch: string): Promise<boolean> {
    return (await this.queue.getJob(loadJobId(tenantId, batch))) !== undefined;
  }
}
