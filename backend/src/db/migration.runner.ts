import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import type { Sequelize } from 'sequelize-typescript';
import { migrateUp } from './migrate.js';

// Applies pending migrations when the application starts, before it
// accepts a request. With one instance and one command to start it, the
// schema is then always the one this code expects.
@Injectable()
export class MigrationRunner implements OnModuleInit {
  private readonly logger = new Logger(MigrationRunner.name);

  // The connection is injected by its token, so the class is imported as a
  // type only and nothing about it has to exist at run time here.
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
