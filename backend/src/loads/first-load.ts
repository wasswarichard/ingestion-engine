/**
 * Starting the first export's load without being asked. With the one
 * command the system loads what it finds; a later export is started by the
 * finance lead, so that its arrival is something they do and watch.
 */
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import type { Sequelize } from 'sequelize-typescript';
import { BASE_BATCH } from '../core/files/export-files.js';
import { TenantContext } from '../http/tenant.js';
import { JOBS_CONFIG, type JobsConfig } from '../jobs/jobs.config.js';
import { LoadsService } from '../jobs/loads.service.js';
import { batchesIn, listLoads } from './loads.read.js';

/** Queues the first export's load when the application starts. */
@Injectable()
export class FirstLoad implements OnApplicationBootstrap {
  private readonly logger = new Logger(FirstLoad.name);

  constructor(
    @InjectConnection() private readonly sequelize: Sequelize,
    @Inject(JOBS_CONFIG) private readonly config: JobsConfig,
    private readonly tenant: TenantContext,
    private readonly loads: LoadsService,
  ) {}

  /**
   * Runs after the migrations. Only when `AUTO_LOAD` is on, and only when
   * the first export has never been started: a load that failed is left
   * for the finance lead to look at and try again.
   */
  async onApplicationBootstrap(): Promise<void> {
    if (!this.config.autoLoad) {
      return;
    }
    try {
      const queued = await this.queueIfNew();
      this.logger.log(
        queued
          ? 'First export queued'
          : 'First export not queued: already started, or not there',
      );
    } catch (error) {
      // The application still starts: the load can be started from the
      // interface once whatever failed here is back.
      this.logger.error('First export could not be queued', {
        reason: (error as Error).name,
      });
    }
  }

  private async queueIfNew(): Promise<boolean> {
    // The first export is a batch of every folder that can be read.
    if ((await batchesIn(this.config.exportDir)) === null) {
      return false;
    }
    const tenantId = await this.tenant.id();
    const [load] = await listLoads(
      this.sequelize,
      tenantId,
      [BASE_BATCH],
      (batch) => this.loads.isQueued(tenantId, batch),
    );
    if (load.status !== 'not_started' || load.queued) {
      return false;
    }
    return (await this.loads.start(tenantId, BASE_BATCH)).queued;
  }
}
