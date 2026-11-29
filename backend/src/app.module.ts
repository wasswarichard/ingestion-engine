/**
 * The HTTP application: the API, its database connection (which applies
 * the migrations on start) and the queue it puts loads on. The worker that
 * runs the loads is a different module, `jobs/worker.module.ts`.
 */
import { Module } from '@nestjs/common';
import { ApiModule } from './api.module.js';
import { DatabaseModule } from './db/database.module.js';

/** The root module of the process started without a command. */
@Module({
  imports: [DatabaseModule, ApiModule],
})
export class AppModule {}
