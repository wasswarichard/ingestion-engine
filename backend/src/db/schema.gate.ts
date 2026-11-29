/**
 * Lets a process that does not migrate wait until the schema is current.
 * Database layer; provided by DatabaseReaderModule.
 */
import { Injectable, Logger } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { QueryTypes } from 'sequelize';
import type { Sequelize } from 'sequelize-typescript';
import { migrations } from '../../migrations/index.js';

/**
 * How long a process waits for the schema by default: the number of checks
 * and the pause between two checks in milliseconds.
 */
export const SCHEMA_WAIT = { attempts: 120, intervalMs: 500 };

/**
 * Checks whether every migration this code knows has been applied, without
 * applying any itself.
 */
@Injectable()
export class SchemaGate {
  private readonly logger = new Logger(SchemaGate.name);

  constructor(@InjectConnection() private readonly sequelize: Sequelize) {}

  /**
   * Resolves once every migration this code knows has been applied.
   *
   * @param wait How often to check and how long to pause between checks.
   * @throws Error when the schema is still not current after the last check.
   */
  async ready(wait = SCHEMA_WAIT): Promise<void> {
    for (let attempt = 1; attempt <= wait.attempts; attempt += 1) {
      if (await this.isCurrent()) {
        return;
      }
      if (attempt === 1) {
        this.logger.log('Waiting for the database schema');
      }
      await new Promise((resolve) => setTimeout(resolve, wait.intervalMs));
    }
    throw new Error(
      'The database schema is not current. Start the application first: it applies the migrations.',
    );
  }

  private async isCurrent(): Promise<boolean> {
    const [table] = await this.sequelize.query<{ present: boolean }>(
      `SELECT to_regclass('"SequelizeMeta"') IS NOT NULL AS present`,
      { type: QueryTypes.SELECT },
    );
    if (!table.present) {
      return false;
    }
    const applied = await this.sequelize.query<{ name: string }>(
      'SELECT name FROM "SequelizeMeta"',
      { type: QueryTypes.SELECT },
    );
    const names = new Set(applied.map((row) => row.name));
    return migrations.every((migration) => names.has(migration.name));
  }
}
