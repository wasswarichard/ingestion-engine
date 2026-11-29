import { Module } from '@nestjs/common';
import { DatabaseReaderModule } from '../db/database.module.js';
import { JobsConfigModule, JobsModule } from './jobs.module.js';
import { LoadWorker } from './load.worker.js';

// What the worker process runs: the database and the loads, no HTTP.
@Module({
  imports: [DatabaseReaderModule, JobsConfigModule],
  providers: [LoadWorker],
})
export class WorkerModule {}

// What `load <batch>` needs: the database and the queue.
@Module({
  imports: [DatabaseReaderModule, JobsModule],
})
export class LoadCommandModule {}
