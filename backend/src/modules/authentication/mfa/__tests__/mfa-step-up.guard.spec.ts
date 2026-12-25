import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MfaStepUpGuard } from '../mfa-step-up.guard.js';

const WINDOW_MS = 10 * 60_000;

function contextFor(user?: { userId: string; sessionId: string }) {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as never;
}

describe('MfaStepUpGuard', () => {
  const prisma = { authSession: { findFirst: vi.fn() } };
  const mfa = { isEnabled: vi.fn(), stepUpWindowMs: vi.fn(() => WINDOW_MS) };
  let guard: MfaStepUpGuard;
  const user = { userId: 'user-1', sessionId: 'session-1' };

  beforeEach(() => {
    vi.clearAllMocks();
    guard = new MfaStepUpGuard(prisma as never, mfa as never);
  });

  it('lets users without MFA through (MFA is required only when enabled)', async () => {
    mfa.isEnabled.mockResolvedValue(false);

    await expect(guard.canActivate(contextFor(user))).resolves.toBe(true);
    expect(prisma.authSession.findFirst).not.toHaveBeenCalled();
  });

  it('requires a second-factor check when the session never had one', async () => {
    mfa.isEnabled.mockResolvedValue(true);
    prisma.authSession.findFirst.mockResolvedValue({ mfaVerifiedAt: null });

    await expect(guard.canActivate(contextFor(user))).rejects.toThrow(ForbiddenException);
  });

  it('accepts a check inside the window, on the request session only', async () => {
    mfa.isEnabled.mockResolvedValue(true);
    prisma.authSession.findFirst.mockResolvedValue({ mfaVerifiedAt: new Date(Date.now() - 60_000) });

    await expect(guard.canActivate(contextFor(user))).resolves.toBe(true);
    expect(prisma.authSession.findFirst).toHaveBeenCalledWith({
      where: { id: 'session-1', userId: 'user-1' },
      select: { mfaVerifiedAt: true },
    });
  });

  it('rejects a check older than the window with MFA_STEP_UP_REQUIRED', async () => {
    mfa.isEnabled.mockResolvedValue(true);
    prisma.authSession.findFirst.mockResolvedValue({ mfaVerifiedAt: new Date(Date.now() - WINDOW_MS - 1_000) });

    const error = await guard.canActivate(contextFor(user)).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as ForbiddenException).getResponse()).toMatchObject({ error: 'MFA_STEP_UP_REQUIRED' });
  });

  it('fails closed without an authenticated user', async () => {
    await expect(guard.canActivate(contextFor(undefined))).rejects.toThrow(UnauthorizedException);
  });
});
