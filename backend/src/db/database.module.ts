import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { databaseUrl } from './database.config.js';
import { MigrationRunner } from './migration.runner.js';
import { SchemaGate } from './schema.gate.js';
import { sequelizeOptions } from './sequelize.options.js';

const connection = SequelizeModule.forRootAsync({
  // Read when the module starts, not at import, so a test can point the
  // application at its own database first.
  useFactory: () => ({ ...sequelizeOptions(), uri: databaseUrl() }),
});

// For the application: it brings the schema up to date when it starts.
@Module({
  imports: [connection],
  providers: [MigrationRunner],
})
export class DatabaseModule {}

// For every other process of the same image: it changes nothing and waits
// until the application has brought the schema up to date. One process
// migrates, so two can never do it at once.
@Module({
  imports: [connection],
  providers: [SchemaGate],
  exports: [SchemaGate],
})
export class DatabaseReaderModule {}
