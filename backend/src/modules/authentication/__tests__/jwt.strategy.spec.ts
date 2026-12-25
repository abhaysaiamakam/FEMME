
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { JwtStrategy } from '../strategies/jwt.strategy.js';
import { PrismaService } from '../../../database/prisma/prisma.service.js';

describe('JwtStrategy', () => {
  let strategy: JwtStrategy;

  const prisma = {
    authSession: {
      findUnique: vi.fn(),
    },
  };

  const config = {
    getOrThrow: vi.fn(() => 'test-secret'),
    get: vi.fn((key: string, fallback?: string) => fallback),
  };

  const activeUser = {
    id: 'user-1',
    email: 'test@example.com',
    status: 'ACTIVE',
    deletedAt: null,
    emailVerifiedAt: new Date(),
  };

  const activeSession = {
    id: 'session-1',
    userId: 'user-1',
    expiresAt: new Date(Date.now() + 86400000),
    revokedAt: null,
    rotatedAt: null,
    user: activeUser,
  };

  const validPayload = {
    sub: 'user-1',
    email: 'test@example.com',
    sid: 'session-1',
  };

  beforeEach(() => {
    vi.clearAllMocks();

    strategy = new JwtStrategy(
      config as unknown as ConfigService,
      prisma as unknown as PrismaService,
    );
  });

  it('accepts a valid token with an active session', async () => {
    prisma.authSession.findUnique.mockResolvedValue(activeSession);

    const result = await strategy.validate(validPayload);

    expect(result).toEqual({
      userId: 'user-1',
      email: 'test@example.com',
      sessionId: 'session-1',
    });

    expect(prisma.authSession.findUnique).toHaveBeenCalledWith({
      where: { id: 'session-1' },
      select: {
        id: true,
        userId: true,
        expiresAt: true,
        revokedAt: true,
        rotatedAt: true,
        user: {
          select: {
            id: true,
            email: true,
            status: true,
            deletedAt: true,
            emailVerifiedAt: true,
            lockedDownAt: true,
          },
        },
      },
    });
  });

  it('rejects a session of a locked-down account (IDN-072)', async () => {
    prisma.authSession.findUnique.mockResolvedValue({
      ...activeSession,
      user: { ...activeUser, lockedDownAt: new Date() },
    });

    await expect(
      strategy.validate(validPayload),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects a token without a session ID', async () => {
    const payload = {
      sub: 'user-1',
      email: 'test@example.com',
    };

    await expect(
      strategy.validate(payload as any),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(prisma.authSession.findUnique).not.toHaveBeenCalled();
  });

  it('rejects a token when its session does not exist', async () => {
    prisma.authSession.findUnique.mockResolvedValue(null);

    await expect(
      strategy.validate(validPayload),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects a session belonging to another user', async () => {
    prisma.authSession.findUnique.mockResolvedValue({
      ...activeSession,
      userId: 'another-user',
    });

    await expect(
      strategy.validate(validPayload),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects a revoked session', async () => {
    prisma.authSession.findUnique.mockResolvedValue({
      ...activeSession,
      revokedAt: new Date(),
    });

    await expect(
      strategy.validate(validPayload),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects a rotated session', async () => {
    prisma.authSession.findUnique.mockResolvedValue({
      ...activeSession,
      rotatedAt: new Date(),
    });

    await expect(
      strategy.validate(validPayload),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects an expired session', async () => {
    prisma.authSession.findUnique.mockResolvedValue({
      ...activeSession,
      expiresAt: new Date(Date.now() - 1000),
    });

    await expect(
      strategy.validate(validPayload),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects a suspended account', async () => {
    prisma.authSession.findUnique.mockResolvedValue({
      ...activeSession,
      user: {
        ...activeUser,
        status: 'SUSPENDED',
      },
    });

    await expect(
      strategy.validate(validPayload),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects a deleted account', async () => {
    prisma.authSession.findUnique.mockResolvedValue({
      ...activeSession,
      user: {
        ...activeUser,
        deletedAt: new Date(),
      },
    });

    await expect(
      strategy.validate(validPayload),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects an unverified account', async () => {
    prisma.authSession.findUnique.mockResolvedValue({
      ...activeSession,
      user: {
        ...activeUser,
        emailVerifiedAt: null,
      },
    });

    await expect(
      strategy.validate(validPayload),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects a token with an email that does not match the account', async () => {
    prisma.authSession.findUnique.mockResolvedValue(activeSession);

    await expect(
      strategy.validate({
        ...validPayload,
        email: 'different@example.com',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
