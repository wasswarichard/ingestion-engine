import { Module } from '@nestjs/common';
import { DatabaseModule } from './db/database.module.js';
import { HealthModule } from './health/health.module.js';
import { JobsModule } from './jobs/jobs.module.js';

@Module({
  imports: [DatabaseModule, HealthModule, JobsModule],
})
export class AppModule {}
