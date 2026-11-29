/**
 * Starts the whole system for the smoke test, as the one command does but
 * without Docker: the built application and the built worker as two
 * processes, on a database of their own on the PostgreSQL of Compose, with
 * keys of their own in its Redis, reading a small invented export.
 *
 * Nothing of a running installation is touched: the database, the Redis
 * prefix, the port and the export folder are made here and removed again.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { Redis } from 'ioredis';
import pg from 'pg';
import { writeSmokeBooks } from './books.js';
import { createSyntheticExport } from '../test/support/synthetic-export.js';

/** The Compose database and Redis as seen from the host. */
const DEFAULT_DATABASE_URL =
  'postgres://ingestion:ingestion@localhost:54329/ingestion';
const DEFAULT_REDIS_URL = 'redis://localhost:63799';

const BACKEND = join(import.meta.dirname, '..');
const MAIN = join(BACKEND, 'dist', 'src', 'main.js');
const INTERFACE = join(BACKEND, '..', 'frontend', 'dist');

/** How long the application may take to migrate and answer. */
const READY_WITHIN_MS = 30_000;

/** The running system, as the test sees it. */
export interface System {
  /** Where the interface and the API are served. */
  url: string;
  /** The folder with the export the system loaded. */
  exportDir: string;
  /** Everything the two processes wrote, for the report of a failure. */
  output(): string;
  /** Stops both processes and removes what was made. */
  stop(): Promise<void>;
}

/** Asks the operating system for a port nobody listens on. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() =>
        typeof address === 'object' && address !== null
          ? resolve(address.port)
          : reject(new Error('No port was given.')),
      );
    });
  });
}

/** Runs one statement on the server the scratch database lives on. */
async function onServer(serverUrl: string, statement: string): Promise<void> {
  const client = new pg.Client({ connectionString: serverUrl });
  await client.connect();
  try {
    await client.query(statement);
  } finally {
    await client.end();
  }
}

/** Removes every key of this run from Redis. */
async function removeKeys(redisUrl: string, prefix: string): Promise<void> {
  const redis = new Redis(redisUrl);
  try {
    const keys = await redis.keys(`${prefix}:*`);
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  } finally {
    redis.disconnect();
  }
}

/** Ends a process and waits until it is gone. */
function end(child: ChildProcess): Promise<void> {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve();
      return;
    }
    child.once('exit', () => resolve());
    child.kill('SIGTERM');
  });
}

/** Waits until the application says it is ready, or says why it is not. */
async function ready(url: string, output: () => string): Promise<void> {
  const until = Date.now() + READY_WITHIN_MS;
  while (Date.now() < until) {
    const answered = await fetch(`${url}/api/ready`).then(
      (response) => response.ok,
      () => false,
    );
    if (answered) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(
    `The application was not ready after ${READY_WITHIN_MS} ms.\n${output()}`,
  );
}

/**
 * Starts the application and the worker on the small export.
 *
 * @throws Error when the system is not built, or is not ready in time.
 */
export async function startSystem(): Promise<System> {
  for (const needed of [MAIN, join(INTERFACE, 'index.html')]) {
    if (!existsSync(needed)) {
      throw new Error(`Not built: ${needed}. Run "npm run build" first.`);
    }
  }
  const serverUrl =
    process.env.TEST_DATABASE_URL ??
    process.env.DATABASE_URL ??
    DEFAULT_DATABASE_URL;
  const redisUrl = process.env.REDIS_URL ?? DEFAULT_REDIS_URL;
  const run = randomBytes(6).toString('hex');
  const database = `smoke_${run}`;
  const prefix = `smoke_${run}`;

  await onServer(serverUrl, `CREATE DATABASE ${database}`);
  const databaseUrl = new URL(serverUrl);
  databaseUrl.pathname = `/${database}`;

  const files = createSyntheticExport();
  writeSmokeBooks(files);

  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const written: string[] = [];
  const start = (name: string, args: string[]): ChildProcess => {
    const child = spawn(process.execPath, [MAIN, ...args], {
      cwd: BACKEND,
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl.toString(),
        REDIS_URL: redisUrl,
        EXPORT_DIR: files.dir,
        FRONTEND_DIST: INTERFACE,
        JOBS_PREFIX: prefix,
        AUTO_LOAD: 'true',
        PORT: String(port),
        LOG_LEVEL: 'log',
        LOG_FORMAT: 'text',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const keep = (chunk: Buffer) => written.push(`[${name}] ${String(chunk)}`);
    child.stdout?.on('data', keep);
    child.stderr?.on('data', keep);
    return child;
  };
  const output = () => written.join('');

  const children: ChildProcess[] = [];
  const stop = async () => {
    await Promise.all(children.map(end));
    files.remove();
    await removeKeys(redisUrl, prefix);
    await onServer(serverUrl, `DROP DATABASE ${database} WITH (FORCE)`);
  };

  try {
    // The application first: it migrates, and the worker waits for that.
    children.push(start('app', []));
    await ready(url, output);
    children.push(start('worker', ['worker']));
  } catch (error) {
    await stop();
    throw error;
  }
  return { url, exportDir: files.dir, output, stop };
}
