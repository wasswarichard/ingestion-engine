import { existsSync } from 'node:fs';
import { Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { requestLogger } from './logging/request-logger.js';

export const API_PREFIX = 'api';

// Its own function so that the tests configure the application exactly as
// main.ts does. When the built UI exists (the Docker image) the API serves
// it from the same origin.
export function configureApp(
  app: NestExpressApplication,
  frontendDistDir: string,
): void {
  // First, so that every request is logged.
  app.use(requestLogger(new Logger('Http')));
  app.setGlobalPrefix(API_PREFIX);
  if (existsSync(frontendDistDir)) {
    app.useStaticAssets(frontendDistDir);
  }
}
