/**
 * Who may call what. There is no sign-in in this version: the caller names
 * its role in a header, and the system is reachable only from its own
 * machine (see `docs/design.md`, "Who may read what"). The boundary between
 * the two roles is enforced here all the same, on the server.
 */
import {
  createParamDecorator,
  Inject,
  Injectable,
  SetMetadata,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ApiError } from './errors.js';

/** The two roles: one decides, one only reads. */
export const ROLES = ['finance_lead', 'tax_advisor'] as const;

/** One of the two roles. */
export type Role = (typeof ROLES)[number];

/** The request header in which the caller names its role. */
export const ROLE_HEADER = 'x-role';

const ALLOWED = 'allowedRoles';

/**
 * Says which roles may call a route. A route without it is open to
 * everyone (liveness, readiness, the documentation).
 */
export const Roles = (...roles: Role[]) => SetMetadata(ALLOWED, roles);

/** Everyone who has a role. */
export const READERS: Role[] = ['finance_lead', 'tax_advisor'];

type WithRole = Request & { role?: Role };

/** The role of the caller, as the guard established it. */
export const CallerRole = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Role =>
    context.switchToHttp().getRequest<WithRole>().role as Role,
);

/** Refuses a call whose role is missing, unknown or not allowed. */
@Injectable()
export class RolesGuard implements CanActivate {
  // Typed by what is used of it, so that the compiler emits no check of
  // the class for the injector's metadata.
  constructor(
    @Inject(Reflector)
    private readonly reflector: Pick<Reflector, 'getAllAndOverride'>,
  ) {}

  /**
   * @throws ApiError `unauthorized` when the header names no known role,
   *   `forbidden` when the role may not call this route.
   */
  canActivate(context: ExecutionContext): boolean {
    const allowed = this.reflector.getAllAndOverride<Role[] | undefined>(
      ALLOWED,
      [context.getHandler(), context.getClass()],
    );
    if (allowed === undefined) {
      return true;
    }
    const request = context.switchToHttp().getRequest<WithRole>();
    const named = request.headers[ROLE_HEADER];
    const role = ROLES.find((candidate) => candidate === named);
    if (role === undefined) {
      throw new ApiError(
        'unauthorized',
        `Say who is asking: the header ${ROLE_HEADER} must be one of ${ROLES.join(', ')}.`,
      );
    }
    if (!allowed.includes(role)) {
      throw new ApiError('forbidden', 'This role may not do that.');
    }
    request.role = role;
    return true;
  }
}
