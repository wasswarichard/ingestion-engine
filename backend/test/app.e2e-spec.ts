import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';

describe('the application over HTTP', () => {
  let dir: string;
  let app: NestExpressApplication;

  async function startApp(frontendDistDir: string): Promise<void> {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app, frontendDistDir);
    await app.init();
  }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ingestion-engine-'));
  });

  afterEach(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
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
