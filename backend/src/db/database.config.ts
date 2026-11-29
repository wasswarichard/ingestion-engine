// Where the database is. The default is the Compose database as seen from
// the host (docker-compose.yml), which is what development and the tests
// use; the container sets DATABASE_URL itself.
export const DEFAULT_DATABASE_URL =
  'postgres://ingestion:ingestion@localhost:54329/ingestion';

export function databaseUrl(): string {
  return process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
}
