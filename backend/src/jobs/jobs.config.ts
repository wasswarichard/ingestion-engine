/**
 * Settings of the background jobs: where Redis is, where the export lies,
 * and how a load is retried and taken over. Sits in the jobs layer and is
 * shared by the application, the worker and the `load` command.
 */

/** Injection token under which the modules provide the {@link JobsConfig}. */
export const JOBS_CONFIG = Symbol('JOBS_CONFIG');

/**
 * Redis address used when `REDIS_URL` is not set: the Compose Redis as seen
 * from the host. The containers set `REDIS_URL` themselves.
 */
export const DEFAULT_REDIS_URL = 'redis://localhost:63799';

/**
 * Settings of the load queue and its worker, read once from the
 * environment.
 */
export interface JobsConfig {
  /** Where Redis is, taken from `REDIS_URL`. */
  connection: {
    host: string;
    port: number;
    username?: string;
    password?: string;
    /** The numbered database, when the address names one. */
    db?: number;
    /** Present when the address is `rediss://`: the connection is encrypted. */
    tls?: Record<string, never>;
  };
  /** Keys of this application in Redis start with it. */
  prefix: string;
  /** Folder that holds the files of the customer's export. */
  exportDir: string;
  /** How often a load is tried before it is given up. */
  attempts: number;
  /**
   * Milliseconds to wait before the second attempt; doubled for each one
   * after.
   */
  backoffMs: number;
  /**
   * Milliseconds a worker's claim on a load lasts without renewal. A load
   * whose worker has not been heard from for this long is taken over by
   * another.
   */
  lockDurationMs: number;
  /**
   * Milliseconds to wait before looking again when the tenant's other load
   * is running.
   */
  busyDelayMs: number;
  /** How many loads one worker process runs at the same time. */
  concurrency: number;
  /**
   * Whether the application queues the first export's load when it starts.
   * Off unless `AUTO_LOAD` is `true`: the one command turns it on.
   */
  autoLoad: boolean;
}

function positive(text: string | undefined, fallback: number): number {
  const value = Number(text);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

/**
 * Reads the queue settings from the environment.
 *
 * A number that is missing, not a whole number or not above zero falls back
 * to its default: three attempts, 5 seconds backoff, 30 seconds claim,
 * 5 seconds busy delay, two loads at a time.
 *
 * @throws TypeError when `REDIS_URL` is not a URL.
 */
export function jobsConfig(env: NodeJS.ProcessEnv = process.env): JobsConfig {
  const url = new URL(env.REDIS_URL ?? DEFAULT_REDIS_URL);
  return {
    connection: {
      host: url.hostname,
      port: positive(url.port, 6379),
      // A URL carries its credentials percent-encoded.
      ...(url.username === ''
        ? {}
        : { username: decodeURIComponent(url.username) }),
      ...(url.password === ''
        ? {}
        : { password: decodeURIComponent(url.password) }),
      ...(/^\/\d+$/.test(url.pathname)
        ? { db: Number(url.pathname.slice(1)) }
        : {}),
      ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
    },
    prefix: env.JOBS_PREFIX ?? 'ingestion',
    exportDir: env.EXPORT_DIR ?? '../export',
    attempts: positive(env.LOAD_ATTEMPTS, 3),
    backoffMs: positive(env.LOAD_BACKOFF_MS, 5_000),
    lockDurationMs: positive(env.LOAD_LOCK_MS, 30_000),
    busyDelayMs: positive(env.LOAD_BUSY_DELAY_MS, 5_000),
    concurrency: positive(env.LOAD_CONCURRENCY, 2),
    autoLoad: env.AUTO_LOAD === 'true',
  };
}
