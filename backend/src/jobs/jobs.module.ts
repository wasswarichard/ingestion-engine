/**
 * NestJS modules for the queueing side of the jobs layer. The application
 * and the `load` command import them; the worker's modules are in
 * `worker.module.ts`.
 */
import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import './redis-client.js';
import { JOBS_CONFIG, jobsConfig, type JobsConfig } from './jobs.config.js';
import { LOAD_QUEUE } from './load.job.js';
import { LoadsService } from './loads.service.js';

/** Provides the queue settings under `JOBS_CONFIG`. */
@Module({
  providers: [
    // Read when the module starts, so a test can set its own first.
    { provide: JOBS_CONFIG, useFactory: () => jobsConfig() },
  ],
  exports: [JOBS_CONFIG],
})
export class JobsConfigModule {}

/**
 * What the application needs to queue a load: the connection to Redis, the
 * load queue and the {@link LoadsService}. It runs no load itself.
 */
@Module({
  imports: [
    JobsConfigModule,
    BullModule.forRootAsync({
      imports: [JobsConfigModule],
      inject: [JOBS_CONFIG],
      useFactory: (config: JobsConfig) => ({
        connection: config.connection,
        prefix: config.prefix,
      }),
    }),
    BullModule.registerQueue({ name: LOAD_QUEUE }),
  ],
  providers: [LoadsService],
  exports: [LoadsService, BullModule, JobsConfigModule],
})
export class JobsModule {}
