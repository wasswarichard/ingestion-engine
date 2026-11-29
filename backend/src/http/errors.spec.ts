import {
  BadRequestException,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiError, kindOf, toErrorResponse } from './errors.js';

describe('toErrorResponse', () => {
  it.each([
    ['validation_error', 400],
    ['unauthorized', 401],
    ['forbidden', 403],
    ['not_found', 404],
    ['conflict', 409],
    ['unavailable', 503],
    ['internal_error', 500],
  ] as const)('answers %s with status %i', (code, status) => {
    expect(toErrorResponse(new ApiError(code, 'Read me.'))).toEqual({
      status,
      body: { error: { code, message: 'Read me.' } },
    });
  });

  it('passes on which fields are wrong', () => {
    const details = [{ path: 'batch', message: 'Expected base.' }];

    expect(
      toErrorResponse(new ApiError('validation_error', 'Not valid.', details))
        .body.error.details,
    ).toEqual(details);
  });

  it('answers an address that does not exist as not found', () => {
    expect(toErrorResponse(new NotFoundException('Cannot GET /api/x'))).toEqual(
      {
        status: 404,
        body: {
          error: { code: 'not_found', message: 'There is no such address.' },
        },
      },
    );
  });

  it.each([
    [new BadRequestException('Unexpected token } in JSON'), 400],
    [new PayloadTooLargeException('request entity too large'), 413],
  ])(
    'answers a request the framework could not read without its words',
    (exception, status) => {
      expect(toErrorResponse(exception)).toEqual({
        status,
        body: {
          error: {
            code: 'validation_error',
            message: 'The request could not be read.',
          },
        },
      });
    },
  );

  it.each([
    [new Error('SELECT * FROM partner WHERE iban = SECRET')],
    [new ServiceUnavailableException('SECRET')],
    ['a string that was thrown'],
    [undefined],
  ])('tells nothing about a fault of the system', (exception) => {
    const response = toErrorResponse(exception);

    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe('internal_error');
    expect(JSON.stringify(response)).not.toContain('SECRET');
    expect(JSON.stringify(response)).not.toContain('thrown');
  });
});

describe('kindOf', () => {
  it.each([
    [new TypeError('SECRET'), 'TypeError'],
    [new ApiError('conflict', 'x'), 'ApiError'],
    ['thrown text', 'string'],
    [undefined, 'undefined'],
    [{ secret: 'SECRET' }, 'object'],
  ])('names what was thrown and nothing of its content', (thrown, kind) => {
    expect(kindOf(thrown)).toBe(kind);
  });
});
