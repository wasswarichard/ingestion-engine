/**
 * Whose books a request is about. This installation has one customer; its
 * id is looked up once and every query then runs under row-level security
 * for that tenant.
 */
import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import type { Sequelize } from 'sequelize-typescript';
import { ensureTenant } from '../db/tenant.js';
import { tenantFrom } from '../jobs/cli.js';

/** The customer of this installation. */
@Injectable()
export class TenantContext {
  private found: Promise<string> | undefined;

  constructor(@InjectConnection() private readonly sequelize: Sequelize) {}

  /**
   * The tenant's id. Looked up on the first call, not at start, so that
   * the migrations have run; created if this is the very first start.
   */
  id(): Promise<string> {
    if (this.found === undefined) {
      const { slug, name } = tenantFrom(process.env);
      this.found = ensureTenant(this.sequelize, slug, name).catch(
        (error: unknown) => {
          // A failed lookup is not remembered: the next request tries again.
          this.found = undefined;
          throw error;
        },
      );
    }
    return this.found;
  }
}
