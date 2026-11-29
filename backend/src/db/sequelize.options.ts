import type { SequelizeOptions } from 'sequelize-typescript';
import { models } from './models/index.js';

// The connection settings shared by the application and the tests.
export function sequelizeOptions(): SequelizeOptions {
  return {
    dialect: 'postgres',
    models,
    // Statements are not logged: a logged statement can carry the content
    // of a customer's row.
    logging: false,
    define: {
      // Columns are snake_case in the database (tenant_id) and camelCase in
      // TypeScript (tenantId).
      underscored: true,
      // No automatic createdAt / updatedAt: each table declares the
      // timestamps it has, and nothing here is ever "updated at".
      timestamps: false,
    },
  };
}
