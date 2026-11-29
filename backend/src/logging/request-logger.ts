import type { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

export function pathWithoutQuery(url: string): string {
  const queryStart = url.indexOf('?');
  return queryStart === -1 ? url : url.slice(0, queryStart);
}

// Writes one line per HTTP request when the response has been sent:
// method, path, status and duration.
//
// The path is logged without its query string, and neither headers nor
// bodies are logged: those are the places where customer data travels.
export function requestLogger(logger: Logger) {
  return (request: Request, response: Response, next: NextFunction): void => {
    const startedAt = process.hrtime.bigint();
    // Taken now, from the address as the client sent it. Express rewrites
    // request.path while a request passes through mounted routers, so by
    // the time the response is sent it can lack the /api prefix.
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
