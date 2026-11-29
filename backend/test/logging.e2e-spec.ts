import { Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { createLogger } from './../src/logging/logger.js';
import {
  createScratchDatabase,
  type ScratchDatabase,
} from './support/scratch-database.js';
import { ALL_MIGRATIONS } from './support/migrations.js';

interface Line {
  level: string;
  context?: string;
  message: string;
  [field: string]: unknown;
}

describe('what the application logs', () => {
  let db: ScratchDatabase;
  let app: NestExpressApplication;
  let output: string[];

  // Starts the application with the real JSON logger and collects what it
  // writes.
  async function startApp(): Promise<void> {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.useLogger(createLogger({ LOG_FORMAT: 'json' }));
    configureApp(app, '/nonexistent');
    await app.init();
  }

  function lines(): Line[] {
    return output
      .join('')
      .split('\n')
      .filter((line) => line.startsWith('{'))
      .map((line) => JSON.parse(line) as Line);
  }

  beforeEach(async () => {
    db = await createScratchDatabase();
    process.env.DATABASE_URL = db.url;
    output = [];
    const collect = (chunk: string | Uint8Array) => {
      output.push(String(chunk));
      return true;
    };
    vi.spyOn(process.stdout, 'write').mockImplementation(collect);
    vi.spyOn(process.stderr, 'write').mockImplementation(collect);
  });

  afterEach(async () => {
    await app.close();
    vi.restoreAllMocks();
    Logger.overrideLogger(true);
    delete process.env.DATABASE_URL;
    await db.drop();
  });

  it('says which migrations it applied on an empty database', async () => {
    await startApp();

    const line = lines().find(
      (entry) => entry.message === 'Migrations applied',
    );

    expect(line).toMatchObject({
      level: 'log',
      context: 'MigrationRunner',
      count: ALL_MIGRATIONS.length,
      migrations: ALL_MIGRATIONS,
    });
  });

  it('says that the schema is current when nothing is pending', async () => {
    await startApp();
    await app.close();
    output.length = 0;

    await startApp();

    const messages = lines().map((entry) => entry.message);
    expect(messages).toContain('Database schema is current');
    expect(messages).not.toContain('Migrations applied');
  });

  it('logs one line per request, without the query string', async () => {
    await startApp();
    output.length = 0;

    await request(app.getHttpServer()).get(
      '/api/health?search=SECRET-QUERY-VALUE',
    );

    const requests = lines().filter(
      (entry) => entry.message === 'HTTP request',
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      level: 'log',
      context: 'Http',
      method: 'GET',
      path: '/api/health',
      status: 200,
    });
    expect(output.join('')).not.toContain('SECRET-QUERY-VALUE');
  });

  it('logs a request for an unknown path as a warning', async () => {
    await startApp();
    output.length = 0;

    await request(app.getHttpServer()).get('/api/unknown');

    const requests = lines().filter(
      (entry) => entry.message === 'HTTP request',
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      level: 'warn',
      path: '/api/unknown',
      status: 404,
    });
  });
});
