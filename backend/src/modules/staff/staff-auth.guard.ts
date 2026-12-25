import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  HttpStatus,
  Injectable,
  Logger,
  SetMetadata,
  UnauthorizedException,
  applyDecorators,
  UseGuards,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { StaffAccountStatus, type StaffRole } from '../../generated/prisma/client.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { permissionsFor, type StaffPermission } from './staff-permissions.js';
import { StaffTokenService } from './staff-token.service.js';

export interface StaffPrincipal {
  staffId: string;
  sessionId: string;
  email: string;
  roles: StaffRole[];
  permissions: Set<StaffPermission>;
}

export interface StaffRequest {
  headers: Record<string, string | string[] | undefined>;
  staff?: StaffPrincipal;
  ip?: string;
}

export const STAFF_PERMISSION_KEY = 'femme:staff-permission';

/**
 * Authenticates staff tokens only (ADR-036): staff secret, audience and type,
 * a live StaffSession, an ACTIVE account with TOTP enabled. Roles are read
 * from the database on every request, so a revocation applies immediately.
 */
@Injectable()
export class StaffAuthGuard implements CanActivate {
  constructor(
    private readonly tokens: StaffTokenService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<StaffRequest>();
    const header = request.headers.authorization;
    const value = Array.isArray(header) ? header[0] : header;

    if (!value || !/^Bearer [A-Za-z0-9._-]+$/.test(value)) {
      throw new UnauthorizedException('Staff authentication required');
    }

    const payload = await this.tokens.verify(value.slice('Bearer '.length));
    const now = new Date();

    const session = await this.prisma.staffSession.findUnique({
      where: { id: payload.sid },
      select: {
        staffId: true,
        expiresAt: true,
        revokedAt: true,
        staff: {
          select: {
            id: true,
            email: true,
            status: true,
            mfaEnabledAt: true,
            roles: { where: { revokedAt: null }, select: { role: true } },
          },
        },
      },
    });

    if (
      !session ||
      session.staffId !== payload.sub ||
      session.revokedAt ||
      session.expiresAt <= now ||
      session.staff.status !== StaffAccountStatus.ACTIVE ||
      !session.staff.mfaEnabledAt
    ) {
      throw new UnauthorizedException('Staff session is invalid or expired');
    }

    const roles = session.staff.roles.map((assignment) => assignment.role);

    request.staff = {
      staffId: session.staff.id,
      sessionId: payload.sid,
      email: session.staff.email,
      roles,
      permissions: permissionsFor(roles),
    };

    return true;
  }
}

/**
 * Deny by default: a staff route without a declared permission is refused,
 * and a staff member without the declared permission gets 403.
 */
@Injectable()
export class StaffPermissionGuard implements CanActivate {
  private readonly logger = new Logger(StaffPermissionGuard.name);

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.get<StaffPermission[] | undefined>(STAFF_PERMISSION_KEY, context.getHandler());
    const staff = context.switchToHttp().getRequest<StaffRequest>().staff;

    if (!staff) {
      throw new UnauthorizedException('Staff authentication required');
    }

    if (!required || required.length === 0) {
      this.logger.error({ msg: 'Staff route without a declared permission was refused', handler: context.getHandler().name });
      throw new ForbiddenException('This staff route has no declared permission.');
    }

    if (!required.some((permission) => staff.permissions.has(permission))) {
      throw new ForbiddenException({
        statusCode: HttpStatus.FORBIDDEN,
        error: 'STAFF_PERMISSION_DENIED',
        message: 'Your staff role does not allow this action.',
      });
    }

    return true;
  }
}

/** Declares the permission a staff route requires (any one of several, if listed). */
export const RequireStaffPermission = (...permissions: [StaffPermission, ...StaffPermission[]]) =>
  SetMetadata(STAFF_PERMISSION_KEY, permissions);

/** Class decorator for every authenticated staff controller. */
export const StaffAuthenticated = () => applyDecorators(UseGuards(StaffAuthGuard, StaffPermissionGuard));
