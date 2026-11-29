import { join } from 'node:path';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // The built UI: FRONTEND_DIST in the Docker image, otherwise the
  // frontend's own build output next to this package. This file runs from
  // backend/dist/src.
  const frontendDistDir =
    process.env.FRONTEND_DIST ??
    join(import.meta.dirname, '..', '..', '..', 'frontend', 'dist');
  configureApp(app, frontendDistDir);
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
