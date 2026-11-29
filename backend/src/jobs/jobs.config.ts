export const JOBS_CONFIG = Symbol('JOBS_CONFIG');

// The default is the Compose Redis as seen from the host; the containers
// set REDIS_URL themselves.
export const DEFAULT_REDIS_URL = 'redis://localhost:63799';

export interface JobsConfig {
  connection: {
    host: string;
    port: number;
    username?: string;
    password?: string;
  };
  // Keys of this application in Redis start with it.
  prefix: string;
  exportDir: string;
  // How often a load is tried before it is given up.
  attempts: number;
  // Wait before the second attempt; doubled for each one after.
  backoffMs: number;
  // A load whose worker has not been heard from for this long is taken
  // over by another.
  lockDurationMs: number;
  // Wait before looking again when the tenant's other load is running.
  busyDelayMs: number;
  concurrency: number;
}

function positive(text: string | undefined, fallback: number): number {
  const value = Number(text);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

export function jobsConfig(env: NodeJS.ProcessEnv = process.env): JobsConfig {
  const url = new URL(env.REDIS_URL ?? DEFAULT_REDIS_URL);
  return {
    connection: {
      host: url.hostname,
      port: positive(url.port, 6379),
      ...(url.username === '' ? {} : { username: url.username }),
      ...(url.password === '' ? {} : { password: url.password }),
    },
    prefix: env.JOBS_PREFIX ?? 'ingestion',
    exportDir: env.EXPORT_DIR ?? '../export',
    attempts: positive(env.LOAD_ATTEMPTS, 3),
    backoffMs: positive(env.LOAD_BACKOFF_MS, 5_000),
    lockDurationMs: positive(env.LOAD_LOCK_MS, 30_000),
    busyDelayMs: positive(env.LOAD_BUSY_DELAY_MS, 5_000),
    concurrency: positive(env.LOAD_CONCURRENCY, 2),
  };
}
