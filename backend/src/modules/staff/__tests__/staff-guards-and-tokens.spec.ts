import { ForbiddenException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { describe, expect, it, vi } from 'vitest';

import { AuditSearchService } from '../audit-search.service.js';
import { STAFF_PERMISSION_KEY, StaffPermissionGuard } from '../staff-auth.guard.js';
import { StaffTokenService } from '../staff-token.service.js';

const STAFF_SECRET = 's'.repeat(48);
const PATIENT_SECRET = 'p'.repeat(48);

function tokenService(env: Record<string, string | undefined>) {
  const config = { get: (key: string, fallback?: string) => env[key] ?? fallback };
  return new StaffTokenService(new JwtService(), config as never);
}

describe('StaffTokenService (ADR-036)', () => {
  const service = tokenService({ STAFF_JWT_SECRET: STAFF_SECRET, JWT_ACCESS_SECRET: PATIENT_SECRET });

  it('round-trips staff tokens with the staff audience and type', async () => {
    const token = await service.sign('staff-1', 'session-1');
    await expect(service.verify(token)).resolves.toMatchObject({ sub: 'staff-1', sid: 'session-1', typ: 'staff' });
  });

  it('rejects patient-secret tokens and wrong audience or type', async () => {
    const jwt = new JwtService();
    const forged = [
      await jwt.signAsync({ sub: 'x', sid: 'y', typ: 'staff' }, { secret: PATIENT_SECRET, audience: 'femme-staff', issuer: 'femme-api' }),
      await jwt.signAsync({ sub: 'x', sid: 'y', typ: 'staff' }, { secret: STAFF_SECRET, audience: 'femme-platform', issuer: 'femme-api' }),
      await jwt.signAsync({ sub: 'x', sid: 'y', typ: 'patient' }, { secret: STAFF_SECRET, audience: 'femme-staff', issuer: 'femme-api' }),
      await jwt.signAsync({ sub: 'x', sid: 'y', typ: 'staff' }, { secret: STAFF_SECRET, audience: 'femme-staff', issuer: 'femme-api', algorithm: 'HS512' }),
    ];

    for (const token of forged) {
      await expect(service.verify(token)).rejects.toThrow(UnauthorizedException);
    }
  });

  it('answers 503 without a secret, and refuses weak or shared secrets', async () => {
    await expect(tokenService({}).sign('a', 'b')).rejects.toThrow(ServiceUnavailableException);
    expect(() => tokenService({ STAFF_JWT_SECRET: 'short' }).onModuleInit()).toThrow(/32 characters/);
    expect(() => tokenService({ STAFF_JWT_SECRET: PATIENT_SECRET, JWT_ACCESS_SECRET: PATIENT_SECRET }).onModuleInit()).toThrow(/differ/);
    expect(() => tokenService({ NODE_ENV: 'production' }).onModuleInit()).toThrow(/production/);
  });
});

describe('StaffPermissionGuard (deny by default)', () => {
  const contextFor = (staff: unknown, permissions: unknown) => {
    const handler = () => undefined;
    if (permissions) Reflect.defineMetadata(STAFF_PERMISSION_KEY, permissions, handler);
    return { getHandler: () => handler, switchToHttp: () => ({ getRequest: () => ({ staff }) }) } as never;
  };
  const guard = new StaffPermissionGuard(new Reflector());
  const staff = { permissions: new Set(['AUDIT_SEARCH']) };

  it('refuses a route without a declared permission, even for a fully privileged member', () => {
    expect(() => guard.canActivate(contextFor({ permissions: new Set(['AUDIT_SEARCH', 'STAFF_MANAGE']) }, undefined))).toThrow(ForbiddenException);
  });

  it('allows any one of the declared permissions and refuses the rest', () => {
    expect(guard.canActivate(contextFor(staff, ['STAFF_MANAGE', 'AUDIT_SEARCH']))).toBe(true);
    expect(() => guard.canActivate(contextFor(staff, ['STAFF_MANAGE']))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(contextFor(undefined, ['AUDIT_SEARCH']))).toThrow(UnauthorizedException);
  });
});

describe('AuditSearchService network fields', () => {
  it('omits IP address and user agent without the network permission, and still meta-audits', async () => {
    const row = { id: 'a1', occurredAt: new Date(), action: 'LOGIN', actorId: 'u1', staffActorId: null, resourceType: 'X', resourceId: null, metadata: {}, ipAddress: '203.0.113.9', userAgent: 'agent' };
    const prisma = { auditEvent: { findMany: vi.fn().mockResolvedValue([row]) } };
    const audit = { record: vi.fn().mockResolvedValue({}) };
    const service = new AuditSearchService(prisma as never, audit as never);
    const window = { from: new Date(Date.now() - 1_000), to: new Date() };

    const hidden = await service.search({ staffId: 's1', permissions: new Set(['AUDIT_SEARCH']) } as never, window);
    expect(hidden.data[0].ipAddress).toBeUndefined();
    expect(hidden.data[0].userAgent).toBeUndefined();

    const shown = await service.search({ staffId: 's1', permissions: new Set(['AUDIT_SEARCH', 'AUDIT_VIEW_NETWORK']) } as never, window);
    expect(shown.data[0].ipAddress).toBe('203.0.113.9');

    expect(audit.record).toHaveBeenCalledTimes(2);
    expect(audit.record.mock.calls[0][0]).toMatchObject({ staffActorId: 's1', resourceType: 'AUDIT_LOG', metadata: { networkFieldsShown: false } });
  });
});
