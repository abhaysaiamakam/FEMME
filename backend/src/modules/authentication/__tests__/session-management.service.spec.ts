import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Prisma } from '../../../generated/prisma/client.js';
import { SessionManagementService } from '../session-management.service.js';

function serializationConflict() {
  return new Prisma.PrismaClientKnownRequestError('could not serialize access', {
    code: 'P2034',
    clientVersion: 'test',
  });
}

describe('SessionManagementService', () => {
  let tx: {
    authSession: {
      findFirst: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
    };
  };
  let prisma: { $transaction: ReturnType<typeof vi.fn>; authSession: typeof tx.authSession };
  let audit: { record: ReturnType<typeof vi.fn> };
  let service: SessionManagementService;

  beforeEach(() => {
    tx = {
      authSession: {
        findFirst: vi.fn().mockResolvedValue({ familyId: 'f'.repeat(48) }),
        findUnique: vi.fn().mockResolvedValue({ familyId: 'c'.repeat(48) }),
        findMany: vi.fn().mockResolvedValue([]),
        updateMany: vi.fn().mockResolvedValue({ count: 2 }),
      },
    };
    prisma = {
      $transaction: vi.fn(async (operation: (client: typeof tx) => Promise<unknown>) => operation(tx)),
      authSession: tx.authSession,
    };
    audit = { record: vi.fn().mockResolvedValue({}) };
    service = new SessionManagementService(prisma as never, audit as never);
  });

  it('runs revocations in SERIALIZABLE transactions', async () => {
    await service.logout('user-1', 'session-1');

    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    });
  });

  it('retries on serialization conflicts and then succeeds', async () => {
    prisma.$transaction
      .mockRejectedValueOnce(serializationConflict())
      .mockImplementationOnce(async (operation: (client: typeof tx) => Promise<unknown>) => operation(tx));

    await service.logout('user-1', 'session-1');

    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    expect(tx.authSession.updateMany).toHaveBeenCalledOnce();
  });

  it('returns 503 after repeated conflicts instead of a partial revocation', async () => {
    prisma.$transaction.mockRejectedValue(serializationConflict());

    await expect(service.revokeAll('user-1', 'session-1', { keepCurrent: false })).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(prisma.$transaction).toHaveBeenCalledTimes(3);
  });

  it('does not retry unrelated errors', async () => {
    prisma.$transaction.mockRejectedValue(new Error('connection lost'));

    await expect(service.logout('user-1', 'session-1')).rejects.toThrow('connection lost');
    expect(prisma.$transaction).toHaveBeenCalledOnce();
  });

  it('revokes the whole family of the current session on logout, scoped to the user', async () => {
    await service.logout('user-1', 'session-1');

    expect(tx.authSession.findFirst).toHaveBeenCalledWith({
      where: { id: 'session-1', userId: 'user-1' },
      select: { familyId: true },
    });
    expect(tx.authSession.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', familyId: { in: ['f'.repeat(48)] }, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'LOGOUT', resourceType: 'AUTH_SESSION' }),
      tx,
    );
  });

  it('rejects revoking an unknown or foreign session with 404 and changes nothing', async () => {
    tx.authSession.findFirst.mockResolvedValue(null);

    await expect(service.revokeSession('user-1', 'a'.repeat(48), 'session-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(tx.authSession.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('keeps the current family when keepCurrent is set', async () => {
    tx.authSession.findMany.mockResolvedValue([{ familyId: 'x'.repeat(48) }]);

    const result = await service.revokeAll('user-1', 'session-1', { keepCurrent: true });

    expect(result).toEqual({ sessionsRevoked: 1 });
    expect(tx.authSession.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', revokedAt: null, familyId: { not: 'c'.repeat(48) } },
      data: { revokedAt: expect.any(Date) },
    });
  });
});
