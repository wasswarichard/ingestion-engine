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

  describe('the API documentation', () => {
    interface Operation {
      summary?: string;
      tags?: string[];
      responses: Record<
        string,
        { content?: Record<string, { schema?: object }> }
      >;
    }
    interface Document {
      info: { title: string };
      paths: Record<string, Record<string, Operation>>;
      components: { schemas: Record<string, { properties: object }> };
    }

    async function document(): Promise<Document> {
      await startApp(join(dir, 'missing'));
      const response = await request(app.getHttpServer()).get('/api/docs-json');
      expect(response.status).toBe(200);
      return response.body as Document;
    }

    it('is served as an OpenAPI document', async () => {
      const api = await document();

      expect(api.info.title).toBe('Ingestion engine');
      expect(Object.keys(api.paths)).toContain('/api/health');
    });

    // The rule in CLAUDE.md, enforced: a route cannot be added undocumented.
    it('gives every route a tag, a summary and a typed answer', async () => {
      const api = await document();

      const undocumented: string[] = [];
      for (const [path, methods] of Object.entries(api.paths)) {
        for (const [method, operation] of Object.entries(methods)) {
          const answers = Object.entries(operation.responses).filter(
            ([status]) => status.startsWith('2'),
          );
          const typed =
            answers.length > 0 &&
            answers.every(
              ([status, answer]) =>
                status === '204' ||
                Object.values(answer.content ?? {}).some(
                  (content) => content.schema !== undefined,
                ),
            );
          if (
            (operation.summary ?? '') === '' ||
            (operation.tags ?? []).length === 0 ||
            !typed
          ) {
            undocumented.push(`${method.toUpperCase()} ${path}`);
          }
        }
      }
      expect(undocumented).toEqual([]);
    });

    it('describes every field of an answer', async () => {
      const api = await document();

      expect(api.components.schemas.HealthResponse.properties).toEqual({
        status: {
          type: 'string',
          description: 'Always "ok": the process is running and answers.',
          enum: ['ok'],
        },
        service: {
          type: 'string',
          description: 'The name of the service that answered.',
          enum: ['ingestion-engine'],
        },
      });
    });

    it('is served as a page that loads nothing from another server', async () => {
      await startApp(join(dir, 'missing'));

      const page = await request(app.getHttpServer()).get('/api/docs');

      expect(page.status).toBe(200);
      expect(page.text).toContain('swagger-ui');
      const loaded = [...page.text.matchAll(/(?:src|href)="([^"]+)"/g)].map(
        (match) => match[1],
      );
      expect(loaded.length).toBeGreaterThan(0);
      expect(loaded.filter((url) => /^(https?:)?\/\//.test(url))).toEqual([]);
    });
  });

  it('serves the built UI from the same origin when it exists', async () => {
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>ui</title>');
    await startApp(dir);

    const response = await request(app.getHttpServer()).get('/');

    expect(response.status).toBe(200);
    expect(response.text).toContain('<title>ui</title>');
  });

  describe('the addresses of the interface', () => {
    const page = '<!doctype html><title>ui</title>';

    beforeEach(() => {
      writeFileSync(join(dir, 'index.html'), page);
      writeFileSync(join(dir, 'app.js'), 'console.log(1)');
    });

    it.each([
      ['/books'],
      ['/books/accounts/1200'],
      ['/open-items?role=tax_advisor'],
    ])(
      'answers %s with the interface, so a reload or a link works',
      async (path) => {
        await startApp(dir);

        const response = await request(app.getHttpServer()).get(path);

        expect(response.status).toBe(200);
        expect(response.text).toBe(page);
      },
    );

    it('still serves a file that exists, and 404 for one that does not', async () => {
      await startApp(dir);

      const script = await request(app.getHttpServer()).get('/app.js');
      const missing = await request(app.getHttpServer()).get('/assets/gone.js');

      expect(script.text).toBe('console.log(1)');
      expect(missing.status).toBe(404);
    });

    it('never answers the API with the interface', async () => {
      await startApp(dir);

      for (const path of ['/api', '/api/nothing-here', '/api/books/nothing']) {
        const response = await request(app.getHttpServer()).get(path);

        expect(response.status).toBe(404);
        expect(response.text).not.toContain('<title>ui</title>');
      }
      expect(
        (await request(app.getHttpServer()).get('/api/health')).status,
      ).toBe(200);
    });

    it('answers only a GET with the interface', async () => {
      await startApp(dir);

      const response = await request(app.getHttpServer()).post('/books');

      expect(response.status).toBe(404);
    });
  });

  it('serves no UI when none has been built', async () => {
    await startApp(join(dir, 'missing'));

    const response = await request(app.getHttpServer()).get('/');

    expect(response.status).toBe(404);
  });
});
