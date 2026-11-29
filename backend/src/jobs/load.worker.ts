/**
 * The worker of the load queue: takes loads from BullMQ, runs them through
 * `processLoad` and logs what happened to each, with ids and counts only.
 * Runs in the worker process, not in the application.
 */
import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { Worker } from 'bullmq';
import type { Sequelize } from 'sequelize-typescript';
import { SchemaGate } from '../db/schema.gate.js';
import './redis-client.js';
import { JOBS_CONFIG, type JobsConfig } from './jobs.config.js';
import { abandonRun } from '../pipeline/run.js';
import { LOAD_QUEUE, processLoad, type LoadJobData } from './load.job.js';

/** What BullMQ says when it gives a job up after too many takeovers. */
export const STALLED_TOO_OFTEN = 'job stalled more than allowable limit';

type LoggedJob = { id?: string; data: LoadJobData; attemptsMade: number };

function fields(job: LoggedJob) {
  return {
    jobId: job.id,
    tenantId: job.data.tenantId,
    batch: job.data.batch,
    attempt: job.attemptsMade + 1,
  };
}

/**
 * Builds the log fields for a failed attempt of a load: ids, the attempt
 * number and the reason. The reason is the error's name only, because a
 * message may quote a statement or a value.
 *
 * @param job `undefined` when the queue lost track of the job.
 * @param attempts How often a load is tried in all.
 * @returns The fields, with `willRetry` false for an unrecoverable error,
 * after the last attempt and when there is no job.
 */
export function failureFields(
  job: LoggedJob | undefined,
  error: Error,
  attempts: number,
): Record<string, unknown> {
  if (job === undefined) {
    return { reason: error.name, willRetry: false };
  }
  return {
    ...fields(job),
    // The failed attempt is already counted.
    attempt: job.attemptsMade,
    reason: error.name,
    willRetry:
      error.name !== 'UnrecoverableError' &&
      error.message !== STALLED_TOO_OFTEN &&
      job.attemptsMade < attempts,
  };
}

/**
 * Runs queued loads in the worker process and writes one log line for each
 * start, finish, failed attempt and takeover.
 */
@Injectable()
export class LoadWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LoadWorker.name);
  private worker: Worker<LoadJobData> | undefined;

  constructor(
    @InjectConnection() private readonly sequelize: Sequelize,
    @Inject(JOBS_CONFIG) private readonly config: JobsConfig,
    private readonly schema: SchemaGate,
  ) {}

  /**
   * Starts taking loads from the queue, once the database schema is the one
   * this code expects (see D71).
   */
  async onModuleInit(): Promise<void> {
    await this.schema.ready();
    const { config } = this;
    const worker = new Worker<LoadJobData>(
      LOAD_QUEUE,
      (job, token) => processLoad(this.sequelize, config, job, token),
      {
        connection: config.connection,
        prefix: config.prefix,
        concurrency: config.concurrency,
        lockDuration: config.lockDurationMs,
        stalledInterval: config.lockDurationMs,
        // A load is taken over from a stopped worker as often as it is
        // tried; BullMQ's own limit is once.
        maxStalledCount: config.attempts,
      },
    );
    worker.on('active', (job) => {
      this.logger.log('Load started', fields(job));
    });
    worker.on('completed', (job) => {
      this.logger.log('Load finished', fields(job));
    });
    worker.on('failed', (job, error) => {
      const failure = failureFields(job, error, config.attempts);
      this.logger.error('Load attempt failed', failure);
      if (job !== undefined && failure.willRetry === false) {
        // Given up by the queue. When the pipeline itself failed, the run
        // already says so and this changes nothing.
        void this.giveUp(job.data);
      }
    });
    worker.on('stalled', (jobId) => {
      this.logger.warn('Load taken over from a worker that stopped', { jobId });
    });
    worker.on('error', (error) => {
      this.logger.error('Queue connection error', { reason: error.name });
    });
    this.worker = worker;
  }

  /**
   * Records that a load the queue has given up is no longer running, so
   * the finance lead does not see it as running for ever.
   */
  private async giveUp(data: LoadJobData): Promise<void> {
    try {
      await abandonRun(this.sequelize, data.tenantId, data.batch);
    } catch (error) {
      this.logger.error('Could not record a load as given up', {
        reason: (error as Error).name,
      });
    }
  }

  /**
   * Stops taking loads and waits for a running one to reach the end of its
   * attempt.
   */
  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
  }
}
