import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { isBatchName } from '../core/files/export-files.js';
import { JOBS_CONFIG, type JobsConfig } from './jobs.config.js';
import { LOAD_QUEUE, loadJobId, type LoadJobData } from './load.job.js';

export interface StartedLoad {
  jobId: string;
  // False when this batch was already queued or running.
  queued: boolean;
}

@Injectable()
export class LoadsService {
  private readonly logger = new Logger(LoadsService.name);

  constructor(
    @InjectQueue(LOAD_QUEUE) private readonly queue: Queue<LoadJobData>,
    @Inject(JOBS_CONFIG) private readonly config: JobsConfig,
  ) {}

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
}
