/**
 * The HTTP request log of the application. Sits in the logging layer and is
 * mounted as Express middleware in `app.setup.ts`.
 */
import type { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

/**
 * Cuts the query string off a request address, because customer data may
 * travel in it.
 */
export function pathWithoutQuery(url: string): string {
  const queryStart = url.indexOf('?');
  return queryStart === -1 ? url : url.slice(0, queryStart);
}

/**
 * Creates the Express middleware that logs one line per request once the
 * response is sent: method, path, status and duration in milliseconds. No
 * query string, headers or body: those are where customer data travels.
 * A status from 500 is logged as an error, from 400 as a warning.
 */
export function requestLogger(logger: Logger) {
  return (request: Request, response: Response, next: NextFunction): void => {
    const startedAt = process.hrtime.bigint();
    // Taken now, from the address as sent: Express rewrites request.path while
    // a request passes through mounted routers.
    const path = pathWithoutQuery(request.originalUrl);
    response.on('finish', () => {
      const durationMs = Number(
        (process.hrtime.bigint() - startedAt) / 1_000_000n,
      );
      const fields = {
        method: request.method,
        path,
        status: response.statusCode,
        durationMs,
      };
      if (response.statusCode >= 500) {
        logger.error('HTTP request', fields);
      } else if (response.statusCode >= 400) {
        logger.warn('HTTP request', fields);
      } else {
        logger.log('HTTP request', fields);
      }
    });
    next();
  };
}
