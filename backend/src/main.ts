import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { createLogger } from './logging/logger.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: createLogger(),
  });
  // The built UI: FRONTEND_DIST in the Docker image, otherwise the
  // frontend's own build output next to this package. This file runs from
  // backend/dist/src.
  const frontendDistDir =
    process.env.FRONTEND_DIST ??
    join(import.meta.dirname, '..', '..', '..', 'frontend', 'dist');
  configureApp(app, frontendDistDir);
  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  new Logger('Bootstrap').log('Listening', { port: Number(port) });
}
await bootstrap();
