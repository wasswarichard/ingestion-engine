/**
 * Applies the hand-written migrations in order and records each one as
 * applied. Database layer; called when the application starts, by the
 * verification command and by the tests that build a schema.
 */
import type { Sequelize } from 'sequelize';
import { SequelizeStorage, Umzug } from 'umzug';
import { migrations } from '../../migrations/index.js';

/**
 * Builds the runner that applies or reverts the migrations, each one in its
 * own transaction.
 *
 * @param sequelize A connection as the schema's owner, not the application
 * role: migrations create tables, policies and grants.
 */
export function createMigrator(sequelize: Sequelize) {
  const queryInterface = sequelize.getQueryInterface();
  return new Umzug({
    migrations: migrations.map((migration) => ({
      name: migration.name,
      // PostgreSQL rolls back schema changes too, so a failed migration leaves
      // nothing behind.
      up: () =>
        sequelize.transaction((transaction) =>
          migration.up({ queryInterface, transaction }),
        ),
      down: () =>
        sequelize.transaction((transaction) =>
          migration.down({ queryInterface, transaction }),
        ),
    })),
    // Explicit: the connection's snake_case rule would rename it.
    storage: new SequelizeStorage({ sequelize, tableName: 'SequelizeMeta' }),
    logger: undefined,
  });
}

/**
 * Applies every migration that is not yet recorded as applied.
 *
 * @param sequelize A connection as the schema's owner.
 * @returns The names of the migrations applied by this call, in order;
 * empty when the schema was already current.
 */
export async function migrateUp(sequelize: Sequelize): Promise<string[]> {
  const applied = await createMigrator(sequelize).up();
  return applied.map((migration) => migration.name);
}
