
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';

import { AuthenticationService } from '../authentication.service.js';
import { PrismaService } from '../../../database/prisma/prisma.service.js';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';

import * as argon2 from 'argon2';

vi.mock('argon2', () => ({
  verify: vi.fn(),
}));

describe('AuthenticationService', () => {
  let service: AuthenticationService;

  const prisma = {
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    authSession: {
      create: vi.fn(),
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
    $transaction: vi.fn(),
  };

  const tx = {
    authSession: {
      findUnique: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  };

  const jwt = {
    signAsync: vi.fn(),
  };

  const config = {
    get: vi.fn((key: string, fallback?: string) => {
      if (key === 'AUTH_REFRESH_TTL_DAYS') return '30';
      return fallback;
    }),
  };

  beforeEach(() => {
    vi.clearAllMocks();

    // Supports both interactive and array-style Prisma transactions.
    prisma.$transaction.mockImplementation(
      async (operation: unknown) => {
        if (typeof operation === 'function') {
          return (
            operation as (transaction: typeof tx) => Promise<unknown>
          )(tx);
        }

        return Promise.all(operation as Promise<unknown>[]);
      },
    );

    service = new AuthenticationService(
      prisma as unknown as PrismaService,
      jwt as unknown as JwtService,
      config as unknown as ConfigService,
    );
  });

  // ============================================================
  // LOGIN
  // ============================================================

  describe('login', () => {
    it('rejects an unknown email', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.login(
          {
            email: 'unknown@example.com',
            password: 'Password123!',
          },
          {},
        ),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('rejects an incorrect password', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        passwordHash: 'hashed-password',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        deletedAt: null,
      });

      vi.mocked(argon2.verify).mockResolvedValue(false);

      await expect(
        service.login(
          {
            email: 'test@example.com',
            password: 'WrongPassword123!',
          },
          {},
        ),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('rejects an unverified account', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        passwordHash: 'hashed-password',
        status: 'PENDING_VERIFICATION',
        emailVerifiedAt: null,
        deletedAt: null,
      });

      vi.mocked(argon2.verify).mockResolvedValue(true);

      await expect(
        service.login(
          {
            email: 'test@example.com',
            password: 'Password123!',
          },
          {},
        ),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('creates a session and returns a session-bound access token', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        passwordHash: 'hashed-password',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        deletedAt: null,
      });

      vi.mocked(argon2.verify).mockResolvedValue(true);

      tx.authSession.create.mockResolvedValue({
        id: 'session-1',
        userId: 'user-1',
      });

      tx.user.update.mockResolvedValue({
        id: 'user-1',
      });

      jwt.signAsync.mockResolvedValue('test-access-token');

      const result = await service.login(
        {
          email: 'test@example.com',
          password: 'Password123!',
        },
        {
          userAgent: 'Vitest',
          ipAddress: '127.0.0.1',
        },
      );

      // Without MFA enrolled, login returns a session, never an MFA challenge.
      expect(result.mfaRequired).toBe(false);
      if (result.mfaRequired) {
        throw new Error('Expected a session login result');
      }

      expect(result.accessToken).toBe('test-access-token');
      expect(result.user.email).toBe('test@example.com');
      expect(result.refreshToken).toMatch(/^[A-Za-z0-9_-]{64}$/);

      expect(tx.authSession.create).toHaveBeenCalledOnce();
      expect(tx.user.update).toHaveBeenCalledOnce();

      expect(jwt.signAsync).toHaveBeenCalledWith({
        sub: 'user-1',
        email: 'test@example.com',
        sid: 'session-1',
      });
    });
  });

  // ============================================================
  // REFRESH TOKEN ROTATION
  // ============================================================

  describe('refresh', () => {
    const validToken = 'A'.repeat(64);

    const session = {
      id: 'session-1',
      userId: 'user-1',
      familyId: 'family-1',
      refreshTokenHash: 'old-hash',
      expiresAt: new Date(Date.now() + 86400000),
      revokedAt: null,
      rotatedAt: null,
    };

    const activeUser = {
      id: 'user-1',
      email: 'test@example.com',
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
      deletedAt: null,
    };

    it('rejects a malformed refresh token', async () => {
      await expect(
        service.refresh('invalid-token', {}),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('rotates a valid refresh token and binds the new access token to the new session', async () => {
      tx.authSession.findUnique.mockResolvedValue(session);

      tx.user.findUnique.mockResolvedValue(activeUser);

      tx.authSession.create.mockResolvedValue({
        id: 'session-2',
      });

      tx.authSession.updateMany.mockResolvedValue({
        count: 1,
      });

      jwt.signAsync.mockResolvedValue('new-access-token');

      const result = await service.refresh(validToken, {
        userAgent: 'Vitest',
        ipAddress: '127.0.0.1',
      });

      expect(result.accessToken).toBe('new-access-token');
      expect(result.refreshToken).toMatch(/^[A-Za-z0-9_-]{64}$/);

      expect(tx.authSession.create).toHaveBeenCalledOnce();
      expect(tx.authSession.updateMany).toHaveBeenCalledOnce();

      const updateArguments =
        tx.authSession.updateMany.mock.calls[0][0];

      expect(updateArguments.data.rotatedAt).toBeInstanceOf(Date);

      expect(updateArguments.data.replacedBySessionId).toBe(
        'session-2',
      );

      expect(jwt.signAsync).toHaveBeenCalledWith({
        sub: 'user-1',
        email: 'test@example.com',
        sid: 'session-2',
      });
    });

    it('rejects an unknown refresh token', async () => {
      tx.authSession.findUnique.mockResolvedValue(null);

      await expect(
        service.refresh(validToken, {}),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('revokes the entire family when a rotated token is reused', async () => {
      tx.authSession.findUnique.mockResolvedValue({
        ...session,
        rotatedAt: new Date(),
      });

      tx.authSession.updateMany.mockResolvedValue({
        count: 2,
      });

      await expect(
        service.refresh(validToken, {}),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(tx.authSession.updateMany).toHaveBeenCalledWith({
        where: {
          familyId: 'family-1',
          revokedAt: null,
        },
        data: {
          revokedAt: expect.any(Date),
        },
      });
    });

    it('rejects and revokes an expired refresh token', async () => {
      tx.authSession.findUnique.mockResolvedValue({
        ...session,
        expiresAt: new Date(Date.now() - 1000),
      });

      tx.authSession.updateMany.mockResolvedValue({
        count: 1,
      });

      await expect(
        service.refresh(validToken, {}),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(tx.authSession.updateMany).toHaveBeenCalledOnce();
    });

    it('rejects an explicitly revoked token without treating it as replay', async () => {
      tx.authSession.findUnique.mockResolvedValue({
        ...session,
        revokedAt: new Date(),
      });

      await expect(
        service.refresh(validToken, {}),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(tx.authSession.updateMany).not.toHaveBeenCalled();
    });

    it('revokes the session family when the account is inactive', async () => {
      tx.authSession.findUnique.mockResolvedValue(session);

      tx.user.findUnique.mockResolvedValue({
        ...activeUser,
        status: 'SUSPENDED',
      });

      tx.authSession.updateMany.mockResolvedValue({
        count: 2,
      });

      await expect(
        service.refresh(validToken, {}),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(tx.authSession.updateMany).toHaveBeenCalledWith({
        where: {
          familyId: 'family-1',
          revokedAt: null,
        },
        data: {
          revokedAt: expect.any(Date),
        },
      });
    });
  });
});
