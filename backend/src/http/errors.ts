/**
 * The one shape every error of the API has, and the filter that gives it
 * that shape. HTTP layer: nothing below it knows about status codes.
 */
import {
  Catch,
  HttpException,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { Response } from 'express';

/** The kinds of error the API answers with. A client decides by these. */
export const ERROR_CODES = [
  'validation_error',
  'unauthorized',
  'forbidden',
  'not_found',
  'conflict',
  'unavailable',
  'internal_error',
] as const;

/** One of the kinds of error. */
export type ErrorCode = (typeof ERROR_CODES)[number];

const STATUS: Record<ErrorCode, number> = {
  validation_error: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  unavailable: 503,
  internal_error: 500,
};

/** Where an input is wrong, and how. It never repeats the input itself. */
export class ErrorDetail {
  @ApiProperty({
    description: 'The field, as a path into the request.',
    example: 'choice.account',
  })
  path!: string;

  @ApiProperty({ description: 'What is wrong with it.' })
  message!: string;
}

/** What went wrong, for a person and for a program. */
export class ErrorBody {
  @ApiProperty({ enum: ERROR_CODES, description: 'The kind of error.' })
  code!: ErrorCode;

  @ApiProperty({ description: 'One sentence a person can read.' })
  message!: string;

  @ApiPropertyOptional({
    type: [ErrorDetail],
    description: 'For a validation error: each field that is wrong.',
  })
  details?: ErrorDetail[];
}

/** The body of every answer that is not a success. */
export class ErrorResponse {
  @ApiProperty({ type: ErrorBody })
  error!: { code: ErrorCode; message: string; details?: ErrorDetail[] };
}

/**
 * An error the API answers with on purpose. Anything else that is thrown
 * is a fault of the system and is answered as `internal_error`.
 */
export class ApiError extends Error {
  /** The HTTP status that goes with the code. */
  readonly status: number;

  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: ErrorDetail[],
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = STATUS[code];
  }
}

const UNEXPECTED =
  'Something went wrong on our side. Nothing was changed; please try again.';

/**
 * Turns whatever was thrown into the status and body to answer with.
 *
 * @returns For an `ApiError`, its own code and message. For an error of
 *   the framework (an address that does not exist, a body that is not
 *   JSON), the matching code with a fixed message. For anything else
 *   `internal_error`: its message may quote a statement or a value, so
 *   nothing of it is passed on.
 */
export function toErrorResponse(exception: unknown): {
  status: number;
  body: ErrorResponse;
} {
  if (exception instanceof ApiError) {
    const { code, message, details } = exception;
    return {
      status: exception.status,
      body: { error: { code, message, ...(details ? { details } : {}) } },
    };
  }
  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    if (status === 404) {
      return {
        status,
        body: {
          error: { code: 'not_found', message: 'There is no such address.' },
        },
      };
    }
    if (status >= 400 && status < 500) {
      return {
        status,
        body: {
          error: {
            code: 'validation_error',
            message: 'The request could not be read.',
          },
        },
      };
    }
  }
  return {
    status: 500,
    body: { error: { code: 'internal_error', message: UNEXPECTED } },
  };
}

/**
 * Names what was thrown, for the log: an error's name, or the type of
 * anything else. Never its message, which may quote a statement or a value.
 */
export function kindOf(exception: unknown): string {
  return exception instanceof Error ? exception.name : typeof exception;
}

/** Answers every error of the API in the one shape. Never a stack trace. */
@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('Api');

  catch(exception: unknown, host: ArgumentsHost): void {
    const { status, body } = toErrorResponse(exception);
    if (status === 500) {
      this.logger.error('Unexpected error', { reason: kindOf(exception) });
    }
    host.switchToHttp().getResponse<Response>().status(status).json(body);
  }
}
