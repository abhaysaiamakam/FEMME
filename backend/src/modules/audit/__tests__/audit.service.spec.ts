
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditAction } from '../../../generated/prisma/client.js';
import { AuditService } from '../audit.service.js';

describe('AuditService', () => {
  let service: AuditService;

  const prisma = {
    auditEvent: {
      create: vi.fn(),
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    service = new AuditService(prisma as never);
  });

  it('records an audit event', async () => {
    const event = { id: 'audit-1' };
    prisma.auditEvent.create.mockResolvedValue(event);

    const result = await service.record({
      subjectId: null,
      actorId: 'user-1',
      action: AuditAction.CREATE,
      resourceType: 'HEALTH_PROFILE',
      resourceId: 'profile-1',
    });

    expect(result).toEqual(event);

    expect(prisma.auditEvent.create).toHaveBeenCalledWith({
      data: {
        subjectId: null,
        actorId: 'user-1',
        staffActorId: null,
        action: AuditAction.CREATE,
        resourceType: 'HEALTH_PROFILE',
        resourceId: 'profile-1',
        ipAddress: null,
        userAgent: null,
      },
    });
  });

  it('records access-denied events', async () => {
    prisma.auditEvent.create.mockResolvedValue({ id: 'audit-2' });

    await service.record({
      subjectId: null,
      actorId: 'user-2',
      action: AuditAction.ACCESS_DENIED,
      resourceType: 'MEDICAL_DOCUMENT',
      resourceId: 'document-1',
      metadata: {
        reason: 'INSUFFICIENT_PERMISSION',
      },
    });

    expect(prisma.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: AuditAction.ACCESS_DENIED,
        metadata: {
          reason: 'INSUFFICIENT_PERMISSION',
        },
      }),
    });
  });

  it('supports anonymous or system actors', async () => {
    prisma.auditEvent.create.mockResolvedValue({ id: 'audit-3' });

    await service.record({
      subjectId: null,
      action: AuditAction.ACCESS_DENIED,
      resourceType: 'HEALTH_RECORD',
    });

    expect(prisma.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: null,
        resourceId: null,
      }),
    });
  });

  it('uses the supplied transaction client', async () => {
    const tx = {
      auditEvent: {
        create: vi.fn().mockResolvedValue({ id: 'audit-4' }),
      },
    };

    await service.record(
      {
        subjectId: null,
        actorId: 'user-1',
        action: AuditAction.SHARE,
        resourceType: 'SHARE_PERMISSION',
        resourceId: 'permission-1',
      },
      tx as never,
    );

    expect(tx.auditEvent.create).toHaveBeenCalledOnce();
    expect(prisma.auditEvent.create).not.toHaveBeenCalled();
  });

  it('propagates database failures', async () => {
    prisma.auditEvent.create.mockRejectedValue(
      new Error('Database unavailable'),
    );

    await expect(
      service.record({
        subjectId: null,
        action: AuditAction.READ,
        resourceType: 'HEALTH_PROFILE',
      }),
    ).rejects.toThrow('Database unavailable');
  });

  it('records the staff member who acted, separately from patient actors (M1.4)', async () => {
    prisma.auditEvent.create.mockResolvedValue({ id: 'audit-3' });

    await service.record({
      subjectId: null,
      staffActorId: 'staff-1',
      action: AuditAction.READ,
      resourceType: 'AUDIT_LOG',
    });

    expect(prisma.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ actorId: null, staffActorId: 'staff-1', action: AuditAction.READ }),
    });
  });
});
