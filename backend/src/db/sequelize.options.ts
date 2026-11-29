import type { SequelizeOptions } from 'sequelize-typescript';
import { models } from './models/index.js';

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
