import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import './redis-client.js';
import { JOBS_CONFIG, jobsConfig, type JobsConfig } from './jobs.config.js';
import { LOAD_QUEUE } from './load.job.js';
import { LoadsService } from './loads.service.js';

@Module({
  providers: [
    // Read when the module starts, so a test can set its own first.
    { provide: JOBS_CONFIG, useFactory: () => jobsConfig() },
  ],
  exports: [JOBS_CONFIG],
})
export class JobsConfigModule {}

// What the application needs to queue a load.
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
  exports: [LoadsService],
})
export class JobsModule {}
