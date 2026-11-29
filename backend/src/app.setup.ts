/**
 * Everything that is configured on the HTTP application before it listens:
 * request logging, the `/api` prefix, the API documentation and the built
 * interface. Shared by `main.ts` and the tests, so both run the same thing.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { RequestHandler } from 'express';
import {
  DocumentBuilder,
  SwaggerModule,
  type OpenAPIObject,
} from '@nestjs/swagger';
import { requestLogger } from './logging/request-logger.js';

/** Every route of the API starts with this. */
export const API_PREFIX = 'api';

/** Where the interactive API documentation is served. */
export const API_DOCS_PATH = `${API_PREFIX}/docs`;

/** Where the same documentation is served as an OpenAPI document. */
export const API_DOCS_JSON_PATH = `${API_PREFIX}/docs-json`;

/**
 * Builds the OpenAPI document from the decorators on the controllers.
 *
 * @param app - The application, after its global prefix has been set.
 */
export function buildApiDocument(app: NestExpressApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Ingestion engine')
    .setDescription(
      'Loads an accounting export into double-entry books: runs, the books, ' +
        'open items, and the decisions only the finance lead can make.',
    )
    .setVersion('0.1.0')
    .build();
  return SwaggerModule.createDocument(app, config);
}

/**
 * Configures the application exactly as `main.ts` runs it.
 *
 * @param frontendDistDir - The built interface. Served from the same origin
 *   when the folder exists (the Docker image); skipped in development.
 */
export function configureApp(
  app: NestExpressApplication,
  frontendDistDir: string,
): void {
  // First, so that every request is logged.
  app.use(requestLogger(new Logger('Http')));
  app.setGlobalPrefix(API_PREFIX);
  // The page and its scripts come from this server: nothing from a CDN.
  SwaggerModule.setup(API_DOCS_PATH, app, buildApiDocument(app), {
    jsonDocumentUrl: API_DOCS_JSON_PATH,
  });
  if (existsSync(frontendDistDir)) {
    app.useStaticAssets(frontendDistDir);
    app.use(interfaceFallback(join(frontendDistDir, 'index.html')));
  }
}

/**
 * Answers an address of the interface with the interface itself. The
 * interface has addresses of its own (`/books`, `/open-items`) that are no
 * files; a reload or a pasted link must show the page, not a 404.
 *
 * Only a GET for a page: not the API, and not a file that is missing (a
 * script or an image with an extension still gets its 404).
 */
export function interfaceFallback(indexHtml: string): RequestHandler {
  return (request, response, next) => {
    const path = request.path;
    const isPage =
      request.method === 'GET' &&
      path !== `/${API_PREFIX}` &&
      !path.startsWith(`/${API_PREFIX}/`) &&
      !path.split('/').at(-1)?.includes('.');
    if (isPage) {
      response.sendFile(indexHtml);
    } else {
      next();
    }
  };
}
