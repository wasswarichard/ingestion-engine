/**
 * The settings every connection to the database shares. Database layer;
 * used by the application, the jobs and the tests.
 */
import type { SequelizeOptions } from 'sequelize-typescript';
import { models } from './models/index.js';

const DEFAULT_POOL_SIZE = 10;

/**
 * How many connections the process may hold.
 *
 * Never fewer than two: a load holds one connection for the tenant's lock
 * while its stages work on another, so with a single connection it would
 * wait for itself.
 *
 * @param text The value of `DB_POOL_MAX`, if set.
 */
export function poolSize(text: string | undefined): number {
  const value = Number(text);
  return Number.isInteger(value) && value >= 2 ? value : DEFAULT_POOL_SIZE;
}

/**
 * The connection settings without the address: PostgreSQL, the models,
 * snake_case column names, no statement logging and no automatic
 * timestamps.
 */
export function sequelizeOptions(
  env: NodeJS.ProcessEnv = process.env,
): SequelizeOptions {
  return {
    dialect: 'postgres',
    models,
    pool: { max: poolSize(env.DB_POOL_MAX), min: 0 },
    // Off: a logged statement can carry the content of a customer's row.
    logging: false,
    define: {
      underscored: true,
      // Each table declares the timestamps it has; nothing is ever "updated at".
      timestamps: false,
    },
  };
}
