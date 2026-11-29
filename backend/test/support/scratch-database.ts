import { randomBytes } from 'node:crypto';
import { Sequelize } from 'sequelize-typescript';
import { DEFAULT_DATABASE_URL } from '../../src/db/database.config.js';
import { sequelizeOptions } from '../../src/db/sequelize.options.js';

// Each test file gets its own database on the real server, so tests run
// against the real engine and cannot see each other's rows.
export interface ScratchDatabase {
  url: string;
  // Connected as the owner, with the application's models registered.
  sequelize: Sequelize;
  drop(): Promise<void>;
}

// The server the tests create their databases on: `TEST_DATABASE_URL`, or
// the Compose database. A test that needs a server uses this one, so that
// it and its scratch database are never on two different servers.
export function serverUrl(): string {
  return process.env.TEST_DATABASE_URL ?? DEFAULT_DATABASE_URL;
}

export async function createScratchDatabase(
  poolSize = 5,
): Promise<ScratchDatabase> {
  const name = `test_${randomBytes(8).toString('hex')}`;
  const server = new Sequelize(serverUrl(), { logging: false });
  await server.query(`CREATE DATABASE ${name}`);
  await server.close();

  const url = new URL(serverUrl());
  url.pathname = `/${name}`;
  const sequelize = new Sequelize(url.toString(), {
    ...sequelizeOptions(),
    pool: { max: poolSize, min: 0 },
  });

  return {
    url: url.toString(),
    sequelize,
    async drop() {
      await sequelize.close();
      const again = new Sequelize(serverUrl(), { logging: false });
      await again.query(`DROP DATABASE ${name} WITH (FORCE)`);
      await again.close();
    },
  };
}
