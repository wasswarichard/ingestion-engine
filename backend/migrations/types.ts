import type { QueryInterface, Transaction } from 'sequelize';

// Every statement of a migration passes this transaction, so a migration is
// applied completely or not at all.
export interface MigrationContext {
  queryInterface: QueryInterface;
  transaction: Transaction;
}

export interface Migration {
  // What is recorded as applied.
  name: string;
  up(context: MigrationContext): Promise<void>;
  down(context: MigrationContext): Promise<void>;
}
