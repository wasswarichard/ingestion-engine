/**
 * NestJS modules for the two processes that are not the application: the
 * worker and the `load` command. Neither applies migrations (see D71).
 */
import { Module } from '@nestjs/common';
import { DatabaseReaderModule } from '../db/database.module.js';
import { JobsConfigModule, JobsModule } from './jobs.module.js';
import { LoadWorker } from './load.worker.js';

/** What the worker process runs: the database and the loads, no HTTP. */
@Module({
  imports: [DatabaseReaderModule, JobsConfigModule],
  providers: [LoadWorker],
})
export class WorkerModule {}

/** What the `load <batch>` command needs: the database and the queue. */
@Module({
  imports: [DatabaseReaderModule, JobsModule],
})
export class LoadCommandModule {}
