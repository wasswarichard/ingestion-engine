import { existsSync } from 'node:fs';
import { Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { requestLogger } from './logging/request-logger.js';

export const API_PREFIX = 'api';

// Everything the application needs besides its modules. It is a function
// of its own so that the tests in test/ configure the application exactly
// as main.ts does.
//
// frontendDistDir is the built React app. When it exists (the Docker
// image) the API serves it from the same origin, so the browser never
// talks to a second host. When it does not exist (API-only development,
// tests) nothing is served and the API works alone.
export function configureApp(
  app: NestExpressApplication,
  frontendDistDir: string,
): void {
  // First, so that every request is logged: API, UI files and unknown paths.
  app.use(requestLogger(new Logger('Http')));
  app.setGlobalPrefix(API_PREFIX);
  if (existsSync(frontendDistDir)) {
    app.useStaticAssets(frontendDistDir);
  }
}
