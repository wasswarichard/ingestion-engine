import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { QueryTypes } from 'sequelize';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import {
  createScratchDatabase,
  type ScratchDatabase,
} from './support/scratch-database.js';
import { ALL_MIGRATIONS } from './support/migrations.js';

describe('the application over HTTP', () => {
  let dir: string;
  let app: NestExpressApplication;
  let db: ScratchDatabase;

  async function startApp(frontendDistDir: string): Promise<void> {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app, frontendDistDir);
    await app.init();
  }

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'ingestion-engine-'));
    // The application connects to this test's own, empty database.
    db = await createScratchDatabase();
    process.env.DATABASE_URL = db.url;
  });

  afterEach(async () => {
    await app.close();
    delete process.env.DATABASE_URL;
    await db.drop();
    rmSync(dir, { recursive: true, force: true });
  });

  it('brings an empty database to the current schema on start', async () => {
    await startApp(join(dir, 'missing'));

    const applied = await db.sequelize.query<{ name: string }>(
      'SELECT name FROM "SequelizeMeta" ORDER BY name',
      { type: QueryTypes.SELECT },
    );

    expect(applied.map((row) => row.name)).toEqual(ALL_MIGRATIONS);
  });

  it('answers the health check under the /api prefix', async () => {
    await startApp(join(dir, 'missing'));

    const response = await request(app.getHttpServer()).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: 'ok',
      service: 'ingestion-engine',
    });
  });

  it('does not answer the health check without the prefix', async () => {
    await startApp(join(dir, 'missing'));

    const response = await request(app.getHttpServer()).get('/health');

    expect(response.status).toBe(404);
  });

  it('serves the built UI from the same origin when it exists', async () => {
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>ui</title>');
    await startApp(dir);

    const response = await request(app.getHttpServer()).get('/');

    expect(response.status).toBe(200);
    expect(response.text).toContain('<title>ui</title>');
  });

  it('serves no UI when none has been built', async () => {
    await startApp(join(dir, 'missing'));

    const response = await request(app.getHttpServer()).get('/');

    expect(response.status).toBe(404);
  });
});
