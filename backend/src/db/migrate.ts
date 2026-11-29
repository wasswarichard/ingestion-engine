import type { Sequelize } from 'sequelize';
import { SequelizeStorage, Umzug } from 'umzug';
import { migrations } from '../../migrations/index.js';

// The connection must be the schema's owner, not the application role:
// migrations create tables, policies and grants.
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

export async function migrateUp(sequelize: Sequelize): Promise<string[]> {
  const applied = await createMigrator(sequelize).up();
  return applied.map((migration) => migration.name);
}
