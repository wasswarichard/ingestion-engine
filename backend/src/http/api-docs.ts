/**
 * Swagger decorators the routes share: how a caller names its role, and
 * the errors a route can answer with.
 */
import { applyDecorators } from '@nestjs/common';
import { ApiHeader, ApiResponse } from '@nestjs/swagger';
import { ErrorResponse, type ErrorCode } from './errors.js';
import { ROLE_HEADER, ROLES, Roles, type Role } from './roles.js';

const DESCRIPTIONS: Record<ErrorCode, [number, string]> = {
  validation_error: [
    400,
    'The request is not valid; `details` names each field.',
  ],
  unauthorized: [401, 'The role header is missing or names no role.'],
  forbidden: [403, 'This role may not do that.'],
  not_found: [404, 'There is no such thing.'],
  conflict: [409, 'It cannot be done in the present state.'],
  unavailable: [503, 'Something the system needs cannot be reached.'],
  internal_error: [500, 'A fault of the system. Nothing was changed.'],
};

/**
 * Documents the errors a route can answer with, besides the ones every
 * route with a role has.
 */
export function ApiErrors(...codes: ErrorCode[]) {
  return applyDecorators(
    ...codes.map((code) =>
      ApiResponse({
        status: DESCRIPTIONS[code][0],
        description: `\`${code}\`: ${DESCRIPTIONS[code][1]}`,
        type: ErrorResponse,
      }),
    ),
  );
}

/**
 * Restricts a route to the given roles, and documents the header and the
 * two errors that come with it.
 */
export function ForRoles(...roles: Role[]) {
  return applyDecorators(
    Roles(...roles),
    ApiHeader({
      name: ROLE_HEADER,
      required: true,
      description: `Who is asking. Allowed here: ${roles.join(', ')}.`,
      enum: [...ROLES],
    }),
    ApiErrors('unauthorized', 'forbidden'),
  );
}
