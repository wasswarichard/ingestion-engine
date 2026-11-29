import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { createLogger } from './logging/logger.js';
import { main as verifyMain } from './verify/main.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: createLogger(),
  });
  // This file runs from backend/dist/src.
  const frontendDistDir =
    process.env.FRONTEND_DIST ??
    join(import.meta.dirname, '..', '..', '..', 'frontend', 'dist');
  configureApp(app, frontendDistDir);
  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  new Logger('Bootstrap').log('Listening', { port: Number(port) });
}
// `node dist/src/main verify` checks an export instead of serving.
if (process.argv[2] === 'verify') {
  Logger.overrideLogger(
    createLogger({
      ...process.env,
      LOG_LEVEL: process.env.LOG_LEVEL ?? 'warn',
    }),
  );
  process.exitCode = await verifyMain(process.env, console.log);
} else {
  await bootstrap();
}
