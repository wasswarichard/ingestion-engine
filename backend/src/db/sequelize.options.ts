/**
 * The settings every connection to the database shares. Database layer;
 * used by the application, the jobs and the tests.
 */
import type { SequelizeOptions } from 'sequelize-typescript';
import { models } from './models/index.js';

/**
 * The connection settings without the address: PostgreSQL, the models,
 * snake_case column names, no statement logging and no automatic
 * timestamps.
 */
export function sequelizeOptions(): SequelizeOptions {
  return {
    dialect: 'postgres',
    models,
    // Off: a logged statement can carry the content of a customer's row.
    logging: false,
    define: {
      underscored: true,
      // Each table declares the timestamps it has; nothing is ever "updated at".
      timestamps: false,
    },
  };
}
