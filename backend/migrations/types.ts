import type { QueryInterface, Transaction } from 'sequelize';

// What every migration receives: Sequelize's schema interface, and the
// transaction the runner opened for this one migration. Every statement in
// a migration passes that transaction, so a migration is applied completely
// or not at all.
export interface MigrationContext {
  queryInterface: QueryInterface;
  transaction: Transaction;
}

export interface Migration {
  // The file name without extension. It is what is recorded as applied.
  name: string;
  up(context: MigrationContext): Promise<void>;
  down(context: MigrationContext): Promise<void>;
}
