import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import type { Sequelize } from 'sequelize-typescript';
import { migrateUp } from './migrate.js';

// Before the first request: with one instance and one command to start it,
// the schema is always the one this code expects.
@Injectable()
export class MigrationRunner implements OnModuleInit {
  private readonly logger = new Logger(MigrationRunner.name);

  // Injected by token with a type-only import, so the compiler emits no
  // metadata branch for the class.
  constructor(@InjectConnection() private readonly sequelize: Sequelize) {}

  async onModuleInit(): Promise<void> {
    const applied = await migrateUp(this.sequelize);
    if (applied.length === 0) {
      this.logger.log('Database schema is current');
      return;
    }
    this.logger.log('Migrations applied', {
      count: applied.length,
      migrations: applied,
    });
  }
}
