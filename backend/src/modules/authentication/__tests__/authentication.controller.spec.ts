
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import type { GoogleSignInService } from '../google/google-sign-in.service.js';
import { AuthenticationController } from '../authentication.controller.js';
import { AuthenticationService } from '../authentication.service.js';
import { ConfigService } from '@nestjs/config';

describe('AuthenticationController', () => {
  let controller: AuthenticationController;

  const authenticationService = {
    login: vi.fn(),
    refresh: vi.fn(),
  };

  const config = {
    get: vi.fn((key: string, fallback?: string) => {
      if (key === 'AUTH_REFRESH_TTL_DAYS') return '30';
      if (key === 'NODE_ENV') return 'test';
      return fallback;
    }),
  };

  const response = {
    cookie: vi.fn(),
    clearCookie: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();

    controller = new AuthenticationController(
      authenticationService as unknown as AuthenticationService,
      config as unknown as ConfigService,
      {} as GoogleSignInService,
    );
  });

  it('sets an HTTP-only refresh cookie on successful login', async () => {
    authenticationService.login.mockResolvedValue({
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      user: { id: 'user-1', email: 'test@example.com' },
    });

    const result = await controller.login(
      { email: 'test@example.com', password: 'test-password' } as any,
      'test-agent',
      '127.0.0.1',
      response as any,
    );

    expect(result).toEqual({
      accessToken: 'access-token',
      user: { id: 'user-1', email: 'test@example.com' },
    });

    expect(response.cookie).toHaveBeenCalledWith(
      'femme_refresh',
      'refresh-token',
      expect.objectContaining({
        httpOnly: true,
        sameSite: 'strict',
        path: '/auth',
      }),
    );
  });

  it('does not set a refresh cookie when login fails', async () => {
    authenticationService.login.mockRejectedValue(
      new UnauthorizedException(),
    );

    await expect(
      controller.login(
        { email: 'test@example.com', password: 'wrong' } as any,
        'test-agent',
        '127.0.0.1',
        response as any,
      ),
    ).rejects.toThrow(UnauthorizedException);

    expect(response.cookie).not.toHaveBeenCalled();
  });

  it('rejects refresh requests without a refresh cookie', async () => {
    await expect(
      controller.refresh(
        { cookies: {} } as any,
        'test-agent',
        '127.0.0.1',
        response as any,
      ),
    ).rejects.toThrow(UnauthorizedException);

    expect(authenticationService.refresh).not.toHaveBeenCalled();
  });

  it('rotates the refresh cookie after a successful refresh', async () => {
    authenticationService.refresh.mockResolvedValue({
      accessToken: 'new-access-token',
      refreshToken: 'new-refresh-token',
    });

    const result = await controller.refresh(
      { cookies: { femme_refresh: 'old-refresh-token' } } as any,
      'test-agent',
      '127.0.0.1',
      response as any,
    );

    expect(result).toEqual({ accessToken: 'new-access-token' });

    expect(authenticationService.refresh).toHaveBeenCalledWith(
      'old-refresh-token',
      { userAgent: 'test-agent', ipAddress: '127.0.0.1' },
    );

    expect(response.cookie).toHaveBeenCalledWith(
      'femme_refresh',
      'new-refresh-token',
      expect.any(Object),
    );
  });

  it('clears the refresh cookie when refresh is rejected', async () => {
    authenticationService.refresh.mockRejectedValue(
      new UnauthorizedException(),
    );

    await expect(
      controller.refresh(
        { cookies: { femme_refresh: 'rejected-token' } } as any,
        'test-agent',
        '127.0.0.1',
        response as any,
      ),
    ).rejects.toThrow(UnauthorizedException);

    expect(response.clearCookie).toHaveBeenCalledWith(
      'femme_refresh',
      expect.objectContaining({
        httpOnly: true,
        sameSite: 'strict',
        path: '/auth',
      }),
    );
  });
});
