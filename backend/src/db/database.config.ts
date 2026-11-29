/**
 * Where the database is. Database layer; read by the application, the jobs
 * and the tests when they open their connection.
 */
/**
 * The address used when DATABASE_URL is not set: the Compose database as
 * seen from the host. The container sets DATABASE_URL itself.
 */
export const DEFAULT_DATABASE_URL =
  'postgres://ingestion:ingestion@localhost:54329/ingestion';

/**
 * The address of the database to connect to.
 *
 * @returns DATABASE_URL when it is set, otherwise the Compose default.
 */
export function databaseUrl(): string {
  return process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
}
