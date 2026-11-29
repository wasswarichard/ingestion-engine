import { DEFAULT_REDIS_URL, jobsConfig } from './jobs.config.js';

describe('jobsConfig', () => {
  it('points at the Compose Redis from the host when told nothing', () => {
    expect(DEFAULT_REDIS_URL).toBe('redis://localhost:63799');
    expect(jobsConfig({})).toEqual({
      connection: { host: 'localhost', port: 63799 },
      prefix: 'ingestion',
      exportDir: '../export',
      attempts: 3,
      backoffMs: 5000,
      lockDurationMs: 30000,
      busyDelayMs: 5000,
      concurrency: 2,
      autoLoad: false,
    });
  });

  it('reads the server, its credentials and the settings from the environment', () => {
    expect(
      jobsConfig({
        REDIS_URL: 'redis://worker:geheim@redis.internal',
        JOBS_PREFIX: 'staging',
        EXPORT_DIR: '/app/export',
        LOAD_ATTEMPTS: '5',
        LOAD_BACKOFF_MS: '100',
        LOAD_LOCK_MS: '1000',
        LOAD_BUSY_DELAY_MS: '200',
        LOAD_CONCURRENCY: '1',
        AUTO_LOAD: 'true',
      }),
    ).toEqual({
      connection: {
        host: 'redis.internal',
        port: 6379,
        username: 'worker',
        password: 'geheim',
      },
      prefix: 'staging',
      exportDir: '/app/export',
      attempts: 5,
      backoffMs: 100,
      lockDurationMs: 1000,
      busyDelayMs: 200,
      concurrency: 1,
      autoLoad: true,
    });
  });

  it('reads an encrypted connection, a numbered database and encoded credentials', () => {
    expect(
      jobsConfig({
        REDIS_URL: 'rediss://work%40er:p%2Fw%3Aord@redis.internal:6380/3',
      }).connection,
    ).toEqual({
      host: 'redis.internal',
      port: 6380,
      username: 'work@er',
      password: 'p/w:ord',
      db: 3,
      tls: {},
    });
  });

  it.each([['redis://localhost/'], ['redis://localhost/cache']])(
    'names no database for %s',
    (url) => {
      expect(jobsConfig({ REDIS_URL: url }).connection).toEqual({
        host: 'localhost',
        port: 6379,
      });
    },
  );

  it.each([['0'], ['-1'], ['1.5'], ['many'], ['']])(
    'keeps the default when a number is given as %j',
    (value) => {
      expect(jobsConfig({ LOAD_ATTEMPTS: value }).attempts).toBe(3);
    },
  );

  it.each([['yes'], ['1'], ['TRUE'], ['']])(
    'loads by itself only for exactly "true", not for %j',
    (value) => {
      expect(jobsConfig({ AUTO_LOAD: value }).autoLoad).toBe(false);
    },
  );
});
