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
import { LOAD_QUEUE, processLoad, type LoadJobData } from './load.job.js';

type LoggedJob = { id?: string; data: LoadJobData; attemptsMade: number };

function fields(job: LoggedJob) {
  return {
    jobId: job.id,
    tenantId: job.data.tenantId,
    batch: job.data.batch,
    attempt: job.attemptsMade + 1,
  };
}

// The error's name only: a message may quote a statement or a value. The
// queue reports no job when it lost track of one.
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
      error.name !== 'UnrecoverableError' && job.attemptsMade < attempts,
  };
}

@Injectable()
export class LoadWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LoadWorker.name);
  private worker: Worker<LoadJobData> | undefined;

  constructor(
    @InjectConnection() private readonly sequelize: Sequelize,
    @Inject(JOBS_CONFIG) private readonly config: JobsConfig,
    private readonly schema: SchemaGate,
  ) {}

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
      },
    );
    worker.on('active', (job) => {
      this.logger.log('Load started', fields(job));
    });
    worker.on('completed', (job) => {
      this.logger.log('Load finished', fields(job));
    });
    worker.on('failed', (job, error) => {
      this.logger.error(
        'Load attempt failed',
        failureFields(job, error, config.attempts),
      );
    });
    worker.on('stalled', (jobId) => {
      this.logger.warn('Load taken over from a worker that stopped', { jobId });
    });
    worker.on('error', (error) => {
      this.logger.error('Queue connection error', { reason: error.name });
    });
    this.worker = worker;
  }

  // Waits for a running load to reach the end of its attempt.
  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
  }
}
