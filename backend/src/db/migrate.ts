import type { Sequelize } from 'sequelize';
import { SequelizeStorage, Umzug } from 'umzug';
import { migrations } from '../../migrations/index.js';

// Builds the migration runner for a connection. Umzug is the engine behind
// Sequelize's own command-line tool: it records applied migrations in the
// table SequelizeMeta and runs the pending ones in order.
//
// The connection must be the owner of the schema, not the application
// role: migrations create tables, policies and grants.
export function createMigrator(sequelize: Sequelize) {
  const queryInterface = sequelize.getQueryInterface();
  return new Umzug({
    migrations: migrations.map((migration) => ({
      name: migration.name,
      // One transaction per migration: PostgreSQL rolls back schema changes
      // too, so a migration that fails leaves nothing behind.
      up: () =>
        sequelize.transaction((transaction) =>
          migration.up({ queryInterface, transaction }),
        ),
      down: () =>
        sequelize.transaction((transaction) =>
          migration.down({ queryInterface, transaction }),
        ),
    })),
    // The table name is given explicitly: the connection's naming rule
    // (snake_case) would otherwise rename Sequelize's standard table.
    storage: new SequelizeStorage({ sequelize, tableName: 'SequelizeMeta' }),
    logger: undefined,
  });
}

// Applies every migration that has not been applied yet and returns their
// names. With nothing pending it does nothing.
export async function migrateUp(sequelize: Sequelize): Promise<string[]> {
  const applied = await createMigrator(sequelize).up();
  return applied.map((migration) => migration.name);
}
