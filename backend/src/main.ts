/**
 * The entry point of the one image. Its first argument chooses what the
 * process is: nothing serves the API and the interface, `worker` runs the
 * queued loads, `load <batch>` queues one, `verify` checks an export,
 * `results [file]` writes the results file.
 */
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { getConnectionToken } from '@nestjs/sequelize';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { queueLoad } from './jobs/cli.js';
import { jobsConfig } from './jobs/jobs.config.js';
import { LoadsService } from './jobs/loads.service.js';
import { LoadCommandModule, WorkerModule } from './jobs/worker.module.js';
import { SchemaGate } from './db/schema.gate.js';
import { createLogger } from './logging/logger.js';
import { main as resultsMain } from './reports/main.js';
import { exportProblem } from './startup/export-check.js';
import { main as verifyMain } from './verify/main.js';

/**
 * Starts the HTTP application and listens on `PORT` (3000 by default).
 * When it is to load the export by itself and the export is not there, it
 * says so and does not start.
 */
async function bootstrap(): Promise<void> {
  const config = jobsConfig();
  const problem = config.autoLoad
    ? await exportProblem(config.exportDir)
    : null;
  if (problem !== null) {
    console.error(`\nCannot start: ${problem}\n`);
    process.exitCode = 1;
    return;
  }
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

const command = process.argv[2];
if (command === 'verify') {
  Logger.overrideLogger(
    createLogger({
      ...process.env,
      LOG_LEVEL: process.env.LOG_LEVEL ?? 'warn',
    }),
  );
  process.exitCode = await verifyMain(process.env, console.log);
} else if (command === 'results') {
  Logger.overrideLogger(
    createLogger({
      ...process.env,
      LOG_LEVEL: process.env.LOG_LEVEL ?? 'warn',
    }),
  );
  process.exitCode = await resultsMain(
    process.env,
    process.argv[3],
    console.log,
  );
} else if (command === 'worker') {
  const worker = await NestFactory.createApplicationContext(WorkerModule, {
    logger: createLogger(),
  });
  // On SIGTERM the running load finishes its attempt before the exit.
  worker.enableShutdownHooks();
  new Logger('Bootstrap').log('Worker started');
} else if (command === 'load') {
  const context = await NestFactory.createApplicationContext(
    LoadCommandModule,
    {
      logger: createLogger({
        ...process.env,
        LOG_LEVEL: process.env.LOG_LEVEL ?? 'warn',
      }),
    },
  );
  await context.get(SchemaGate).ready();
  process.exitCode = await queueLoad(
    context.get(getConnectionToken()),
    context.get(LoadsService),
    process.argv[3],
    process.env,
    console.log,
  );
  await context.close();
} else {
  await bootstrap();
}
