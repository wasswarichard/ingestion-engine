import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { databaseUrl } from './database.config.js';
import { MigrationRunner } from './migration.runner.js';
import { sequelizeOptions } from './sequelize.options.js';

// The connection to PostgreSQL and the schema it must have.
@Module({
  imports: [
    SequelizeModule.forRootAsync({
      // Read when the module starts, not when this file is imported, so a
      // test can point the application at its own database first.
      useFactory: () => ({ ...sequelizeOptions(), uri: databaseUrl() }),
    }),
  ],
  providers: [MigrationRunner],
})
export class DatabaseModule {}
