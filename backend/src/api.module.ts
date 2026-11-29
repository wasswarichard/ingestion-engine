/**
 * The HTTP API: every controller, and the three things all of them share
 * (who may call, whose books, how an error looks).
 */
import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { BooksController } from './books/books.controller.js';
import { DecisionsController } from './decisions/decisions.controller.js';
import { HealthController } from './health/health.controller.js';
import { ReadyController } from './health/ready.controller.js';
import { ApiErrorFilter } from './http/errors.js';
import { RolesGuard } from './http/roles.js';
import { TenantContext } from './http/tenant.js';
import { JobsModule } from './jobs/jobs.module.js';
import { LineageController } from './lineage/lineage.controller.js';
import { FirstLoad } from './loads/first-load.js';
import { LoadsController } from './loads/loads.controller.js';
import { QualityController } from './quality/quality.controller.js';

/** Everything served under `/api`. */
@Module({
  imports: [JobsModule],
  controllers: [
    HealthController,
    ReadyController,
    LoadsController,
    BooksController,
    QualityController,
    LineageController,
    DecisionsController,
  ],
  providers: [
    TenantContext,
    FirstLoad,
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_FILTER, useClass: ApiErrorFilter },
  ],
})
export class ApiModule {}
