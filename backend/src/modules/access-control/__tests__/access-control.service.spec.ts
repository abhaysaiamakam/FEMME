
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SharePermissionStatus } from '../../../generated/prisma/client.js';
import { AccessControlService } from '../access-control.service.js';
import type { AuthorizationRequest } from '../types/authorization.types.js';

describe('AccessControlService', () => {
  let service: AccessControlService;

  const permission = {
    id: 'permission-1',
    ownerId: 'owner-1',
    recipientId: 'recipient-1',
    scopes: ['LAB_RESULTS'],
    purposeKey: 'CLINICAL_CARE',
    status: SharePermissionStatus.ACTIVE,
    grantedAt: new Date(),
    acceptedAt: new Date(),
    expiresAt: null,
    revokedAt: null,
  };

  const tx = {
    sharePermission: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
    },
    $queryRaw: vi.fn(),
  };

  // a refusal checks that the account it is about exists before writing its id down (M2.7)
  const prisma = { user: { count: vi.fn() } };

  const consentService = {
    checkConsent: vi.fn(),
  };

  const auditService = {
    record: vi.fn(),
  };

  const validRequest: AuthorizationRequest = {
    actorId: 'recipient-1',
    ownerId: 'owner-1',
    resourceType: 'LAB_RESULT',
    resourceId: 'lab-1',
    action: 'READ',
    requiredScope: 'LAB_RESULTS',
    purpose: 'CLINICAL_CARE',
  };

  beforeEach(() => {
    vi.clearAllMocks();

    service = new AccessControlService(
      prisma as never,
      consentService as never,
      auditService as never,
    );

    auditService.record.mockResolvedValue({ id: 'audit-1' });
    prisma.user.count.mockResolvedValue(1);

    consentService.checkConsent.mockResolvedValue({
      authorized: true,
      reason: 'CONSENT_ACTIVE',
      decisionId: 'consent-1',
    });

    tx.sharePermission.findMany.mockResolvedValue([permission]);
    tx.sharePermission.findUnique.mockResolvedValue(permission);
    tx.$queryRaw.mockResolvedValue([{ id: permission.id }]);
  });

  it('allows the resource owner without a sharing permission', async () => {
    const result = await service.authorize(tx as never, {
      ...validRequest,
      actorId: 'owner-1',
    });

    expect(result).toEqual({
      authorized: true,
      reason: 'RESOURCE_OWNER',
    });

    expect(tx.sharePermission.findMany).not.toHaveBeenCalled();
    expect(auditService.record).toHaveBeenCalledOnce();
  });

  it('allows a recipient with a valid active permission', async () => {
    const result = await service.authorize(tx as never, validRequest);

    expect(result).toEqual({
      authorized: true,
      reason: 'SHARED_PERMISSION',
      permissionId: 'permission-1',
    });

    expect(tx.$queryRaw).toHaveBeenCalledOnce();
    expect(auditService.record).toHaveBeenCalledOnce();
  });

  it('denies shared write operations', async () => {
    const result = await service.authorize(tx as never, {
      ...validRequest,
      action: 'DELETE',
    });

    expect(result).toEqual({
      authorized: false,
      reason: 'INSUFFICIENT_ACTION_PERMISSION',
    });

    expect(tx.sharePermission.findMany).not.toHaveBeenCalled();
    expect(auditService.record).toHaveBeenCalledOnce();
  });

  it('denies access when no permission exists', async () => {
    tx.sharePermission.findMany.mockResolvedValue([]);

    const result = await service.authorize(tx as never, validRequest);

    expect(result).toEqual({
      authorized: false,
      reason: 'PERMISSION_NOT_FOUND',
    });
  });

  it('a refusal about an account that exists names it; about one that does not, writes none of its id', async () => {
    tx.sharePermission.findMany.mockResolvedValue([]);
    const request = { ...validRequest, resourceId: 'owner-1' };
    await service.authorize(tx as never, request);
    expect(auditService.record.mock.calls.at(-1)![0]).toMatchObject({ subjectId: 'owner-1', actorId: 'recipient-1', resourceId: 'owner-1' });

    prisma.user.count.mockResolvedValue(0);
    expect(await service.authorize(tx as never, request)).toEqual({ authorized: false, reason: 'PERMISSION_NOT_FOUND' });
    const written = auditService.record.mock.calls.at(-1)![0];
    expect(written).toMatchObject({ subjectId: null, actorId: 'recipient-1', resourceId: null, action: 'ACCESS_DENIED' });
    expect(JSON.stringify(written)).not.toContain('owner-1');
    // a record of the gone account that is not its own id is still named
    await service.authorize(tx as never, validRequest);
    expect(auditService.record.mock.calls.at(-1)![0]).toMatchObject({ subjectId: null, resourceId: 'lab-1' });
  });

  it('denies pending permissions', async () => {
    tx.sharePermission.findUnique.mockResolvedValue({
      ...permission,
      status: SharePermissionStatus.PENDING,
    });

    const result = await service.authorize(tx as never, validRequest);

    expect(result).toEqual({
      authorized: false,
      reason: 'PERMISSION_NOT_ACTIVE',
    });
  });

  it('denies revoked permissions', async () => {
    tx.sharePermission.findUnique.mockResolvedValue({
      ...permission,
      status: SharePermissionStatus.REVOKED,
      revokedAt: new Date(),
    });

    const result = await service.authorize(tx as never, validRequest);

    expect(result).toEqual({
      authorized: false,
      reason: 'PERMISSION_REVOKED',
    });
  });

  it('denies expired permissions', async () => {
    tx.sharePermission.findUnique.mockResolvedValue({
      ...permission,
      expiresAt: new Date(Date.now() - 60_000),
    });

    const result = await service.authorize(tx as never, validRequest);

    expect(result).toEqual({
      authorized: false,
      reason: 'PERMISSION_EXPIRED',
    });
  });

  it('denies permissions without recipient acceptance', async () => {
    tx.sharePermission.findUnique.mockResolvedValue({
      ...permission,
      acceptedAt: null,
    });

    const result = await service.authorize(tx as never, validRequest);

    expect(result).toEqual({
      authorized: false,
      reason: 'PERMISSION_NOT_ACCEPTED',
    });
  });

  it('denies access when the requested scope is not granted', async () => {
    tx.sharePermission.findUnique.mockResolvedValue({
      ...permission,
      scopes: ['PROFILE'],
    });

    const result = await service.authorize(tx as never, validRequest);

    expect(result).toEqual({
      authorized: false,
      reason: 'SCOPE_NOT_GRANTED',
    });
  });

  it('denies permissions containing invalid legacy scopes', async () => {
    tx.sharePermission.findUnique.mockResolvedValue({
      ...permission,
      scopes: ['LAB_RESULTS', 'ADMIN'],
    });

    const result = await service.authorize(tx as never, validRequest);

    expect(result).toEqual({
      authorized: false,
      reason: 'SCOPE_NOT_GRANTED',
    });
  });

  it('denies a mismatched access purpose', async () => {
    tx.sharePermission.findMany.mockResolvedValue([
      {
        ...permission,
        purposeKey: 'DOCUMENT_REVIEW',
      },
    ]);

    const result = await service.authorize(tx as never, validRequest);

    expect(result).toEqual({
      authorized: false,
      reason: 'PURPOSE_MISMATCH',
    });
  });

  it('denies owner AI processing when consent is unavailable', async () => {
    consentService.checkConsent.mockResolvedValue({
      authorized: false,
      reason: 'CONSENT_NOT_GRANTED',
    });

    const result = await service.authorize(tx as never, {
      ...validRequest,
      actorId: 'owner-1',
      purpose: 'AI_HEALTH_ASSISTANCE',
    });

    expect(result).toEqual({
      authorized: false,
      reason: 'CONSENT_NOT_GRANTED',
    });

    expect(consentService.checkConsent).toHaveBeenCalledOnce();
  });

  it('denies shared AI processing when owner consent is unavailable', async () => {
    tx.sharePermission.findMany.mockResolvedValue([
      {
        ...permission,
        purposeKey: 'AI_HEALTH_ASSISTANCE',
      },
    ]);

    tx.sharePermission.findUnique.mockResolvedValue({
      ...permission,
      purposeKey: 'AI_HEALTH_ASSISTANCE',
    });

    consentService.checkConsent.mockResolvedValue({
      authorized: false,
      reason: 'NO_ACTIVE_POLICY',
    });

    const result = await service.authorize(tx as never, {
      ...validRequest,
      purpose: 'AI_HEALTH_ASSISTANCE',
    });

    expect(result).toEqual({
      authorized: false,
      reason: 'NO_ACTIVE_POLICY',
    });

    expect(consentService.checkConsent).toHaveBeenCalledOnce();
  });

  it('propagates audit failures instead of granting access', async () => {
    auditService.record.mockRejectedValue(
      new Error('Audit database unavailable'),
    );

    await expect(
      service.authorize(tx as never, {
        ...validRequest,
        actorId: 'owner-1',
      }),
    ).rejects.toThrow('Audit database unavailable');
  });

  it('denies malformed authorization requests', async () => {
    const invalidRequest = {
      ...validRequest,
      requiredScope: 'ADMIN',
    } as unknown as AuthorizationRequest;

    const result = await service.authorize(tx as never, invalidRequest);

    expect(result).toEqual({
      authorized: false,
      reason: 'INVALID_REQUEST',
    });
  });

  it('denies a recipient under an account-recovery hold (IDN-077)', async () => {
    tx.sharePermission.findMany.mockResolvedValue([
      { ...permission, recipient: { recoveryHoldUntil: new Date(Date.now() + 3_600_000) } },
    ]);

    const result = await service.authorize(tx as never, validRequest);

    expect(result).toEqual({ authorized: false, reason: 'RECOVERY_HOLD' });
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  it('grants again once the recovery hold has ended', async () => {
    tx.sharePermission.findMany.mockResolvedValue([
      { ...permission, recipient: { recoveryHoldUntil: new Date(Date.now() - 1_000) } },
    ]);

    const result = await service.authorize(tx as never, validRequest);

    expect(result).toMatchObject({ authorized: true, reason: 'SHARED_PERMISSION' });
  });

  it('denies a share suspended by account lockdown (IDN-072)', async () => {
    tx.sharePermission.findUnique.mockResolvedValue({
      ...permission,
      status: SharePermissionStatus.SUSPENDED,
    });

    const result = await service.authorize(tx as never, validRequest);

    expect(result).toEqual({ authorized: false, reason: 'PERMISSION_SUSPENDED' });
  });

  // --- M1.5: AND scope requirements and the data-use registry (ADR-047, ADR-050) ---

  describe('AND scope requirements', () => {
    const andRequest: AuthorizationRequest = {
      actorId: 'recipient-1',
      ownerId: 'owner-1',
      resourceType: 'HEALTH_EVENT',
      resourceId: 'event-1',
      action: 'READ',
      requiredScopes: ['HEALTH_TIMELINE', 'REPRODUCTIVE_HEALTH'],
      purpose: 'CLINICAL_CARE',
    };

    const shareWith = (scopes: string[]) => {
      const share = { ...permission, scopes };
      tx.sharePermission.findMany.mockResolvedValue([share]);
      tx.sharePermission.findUnique.mockResolvedValue(share);
    };

    it.each([[['HEALTH_TIMELINE']], [['REPRODUCTIVE_HEALTH']], [['CONDITIONS']]])(
      'denies a share that holds only %j of the two required scopes',
      async (scopes) => {
        shareWith(scopes);

        const result = await service.authorize(tx as never, andRequest);

        expect(result).toEqual({ authorized: false, reason: 'SCOPE_NOT_GRANTED' });
        const metadata = auditService.record.mock.calls.at(-1)![0].metadata;
        expect(metadata.scopes).toEqual(['HEALTH_TIMELINE', 'REPRODUCTIVE_HEALTH']);
        expect(metadata.missingScopes).toEqual(
          ['HEALTH_TIMELINE', 'REPRODUCTIVE_HEALTH'].filter((scope) => !scopes.includes(scope)),
        );
      },
    );

    it('grants a share that holds every required scope', async () => {
      shareWith(['HEALTH_TIMELINE', 'REPRODUCTIVE_HEALTH', 'CONDITIONS']);

      const result = await service.authorize(tx as never, andRequest);

      expect(result).toMatchObject({ authorized: true, reason: 'SHARED_PERMISSION' });
      expect(auditService.record.mock.calls.at(-1)![0].metadata.scopes).toEqual([
        'HEALTH_TIMELINE',
        'REPRODUCTIVE_HEALTH',
      ]);
    });

    it.each([
      ['an empty list', { requiredScopes: [] }],
      ['duplicate scopes', { requiredScopes: ['HEALTH_TIMELINE', 'HEALTH_TIMELINE'] }],
      ['an unknown scope', { requiredScopes: ['HEALTH_TIMELINE', 'ADMIN'] }],
      ['both forms at once', { requiredScope: 'HEALTH_TIMELINE', requiredScopes: ['REPRODUCTIVE_HEALTH'] }],
      ['neither form', {}],
    ])('refuses %s as an invalid request', async (_label, scopeFields) => {
      const { requiredScopes: _omit, ...base } = andRequest;

      const result = await service.authorize(tx as never, { ...base, ...scopeFields } as never);

      expect(result).toEqual({ authorized: false, reason: 'INVALID_REQUEST' });
      expect(tx.sharePermission.findMany).not.toHaveBeenCalled();
    });
  });

  describe('data-use registry', () => {
    it.each(['CROSS_CONDITION_INTELLIGENCE', 'ANALYTICS', 'RESEARCH', 'CYCLE_PREDICTION'] as const)(
      'denies lifestyle data for the processing purpose %s, even to the owner',
      async (purpose) => {
        const result = await service.authorize(tx as never, {
          actorId: 'owner-1',
          ownerId: 'owner-1',
          resourceType: 'LIFESTYLE_PROFILE',
          resourceId: 'lifestyle-1',
          action: 'READ',
          requiredScope: 'LIFESTYLE',
          purpose,
        });

        expect(result).toEqual({ authorized: false, reason: 'DATA_USE_NOT_PERMITTED' });
        expect(consentService.checkConsent).not.toHaveBeenCalled();
      },
    );

    it('allows lifestyle data for her own management and an explicit clinical share', async () => {
      const own = await service.authorize(tx as never, {
        actorId: 'owner-1',
        ownerId: 'owner-1',
        resourceType: 'LIFESTYLE_PROFILE',
        resourceId: 'lifestyle-1',
        action: 'READ',
        requiredScope: 'LIFESTYLE',
        purpose: 'PERSONAL_HEALTH_MANAGEMENT',
      });
      expect(own).toEqual({ authorized: true, reason: 'RESOURCE_OWNER' });

      tx.sharePermission.findMany.mockResolvedValue([{ ...permission, scopes: ['LIFESTYLE'] }]);
      tx.sharePermission.findUnique.mockResolvedValue({ ...permission, scopes: ['LIFESTYLE'] });

      const shared = await service.authorize(tx as never, {
        ...validRequest,
        resourceType: 'LIFESTYLE_PROFILE',
        requiredScope: 'LIFESTYLE',
      });
      expect(shared).toMatchObject({ authorized: true, reason: 'SHARED_PERMISSION' });
    });

    it('denies an AND request when any scope has a data-use restriction for the purpose', async () => {
      const result = await service.authorize(tx as never, {
        actorId: 'owner-1',
        ownerId: 'owner-1',
        resourceType: 'X',
        resourceId: 'x-1',
        action: 'READ',
        requiredScopes: ['CONDITIONS', 'LIFESTYLE'],
        purpose: 'ANALYTICS',
      });

      expect(result).toEqual({ authorized: false, reason: 'DATA_USE_NOT_PERMITTED' });
    });
  });
});

