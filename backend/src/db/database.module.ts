/**
 * The two ways a process connects to the database. Database layer: the
 * application imports the module that migrates, every other process the
 * module that waits for the schema.
 */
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

/**
 * The database connection of the application. It brings the schema up to
 * date when it starts.
 */
@Module({
  imports: [connection],
  providers: [MigrationRunner],
})
export class DatabaseModule {}

/**
 * The database connection of every other process of the same image. It
 * applies no migration and offers the gate that waits until the application
 * has brought the schema up to date. One process migrates, so two can never
 * do it at once.
 */
@Module({
  imports: [connection],
  providers: [SchemaGate],
  exports: [SchemaGate],
})
export class DatabaseReaderModule {}
