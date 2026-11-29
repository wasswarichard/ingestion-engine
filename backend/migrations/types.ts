/**
 * The shape of a hand-written migration. Schema layer; implemented by every
 * file in this directory and run by `src/db/migrate.ts`.
 */
import type { QueryInterface, Transaction } from 'sequelize';

/**
 * What a migration works with. Every statement of a migration passes this
 * transaction, so a migration is applied completely or not at all.
 */
export interface MigrationContext {
  queryInterface: QueryInterface;
  transaction: Transaction;
}

/** One step of the schema: how to apply it and how to take it back. */
export interface Migration {
  /** What is recorded as applied: the file's name without its extension. */
  name: string;
  /** Applies the step. */
  up(context: MigrationContext): Promise<void>;
  /** Takes the step back, leaving the schema as it was before `up`. */
  down(context: MigrationContext): Promise<void>;
}
