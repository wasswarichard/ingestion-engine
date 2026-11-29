import { EventEmitter } from 'node:events';
import type { Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { pathWithoutQuery, requestLogger } from './request-logger.js';

function fakeLogger() {
  return { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
}

// A request for `path` that is answered with `status`.
function serve(logger: ReturnType<typeof fakeLogger>, status: number) {
  // path is what Express has left of the address by the end of the request;
  // originalUrl is what the client sent.
  const request = {
    method: 'GET',
    path: '/health',
    originalUrl: '/api/health?search=SECRET-QUERY-VALUE',
  } as Request;
  const response = Object.assign(new EventEmitter(), {
    statusCode: status,
  }) as unknown as Response;
  const next = vi.fn();

  requestLogger(logger as unknown as Logger)(request, response, next);

  return { response, next };
}

describe('pathWithoutQuery', () => {
  it.each([
    ['/api/health', '/api/health'],
    ['/api/health?a=1', '/api/health'],
    ['/api/health?a=1?b=2', '/api/health'],
    ['/?a=1', '/'],
    ['/', '/'],
  ])('%s becomes %s', (url, expected) => {
    expect(pathWithoutQuery(url)).toBe(expected);
  });
});

describe('requestLogger', () => {
  it('lets the request continue and logs nothing before the response', () => {
    const logger = fakeLogger();

    const { next } = serve(logger, 200);

    expect(next).toHaveBeenCalledTimes(1);
    expect(logger.log).not.toHaveBeenCalled();
  });

  it('logs method, path, status and duration when the response is sent', () => {
    const logger = fakeLogger();
    const { response } = serve(logger, 200);

    response.emit('finish');

    expect(logger.log).toHaveBeenCalledTimes(1);
    const [message, fields] = logger.log.mock.calls[0];
    expect(message).toBe('HTTP request');
    expect(fields).toMatchObject({
      method: 'GET',
      path: '/api/health',
      status: 200,
    });
    expect(Object.keys(fields).sort()).toEqual([
      'durationMs',
      'method',
      'path',
      'status',
    ]);
    expect(fields.durationMs).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(fields)).not.toContain('SECRET-QUERY-VALUE');
  });

  it.each([
    [200, 'log'],
    [304, 'log'],
    [399, 'log'],
    [400, 'warn'],
    [404, 'warn'],
    [499, 'warn'],
    [500, 'error'],
    [503, 'error'],
  ] as const)('logs status %i at level %s', (status, level) => {
    const logger = fakeLogger();
    const { response } = serve(logger, status);

    response.emit('finish');

    expect(logger[level]).toHaveBeenCalledTimes(1);
    const others = (['log', 'warn', 'error'] as const).filter(
      (name) => name !== level,
    );
    for (const other of others) {
      expect(logger[other]).not.toHaveBeenCalled();
    }
  });
});
