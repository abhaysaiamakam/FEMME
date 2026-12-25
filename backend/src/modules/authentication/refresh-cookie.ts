import type { ConfigService } from '@nestjs/config';
import type { CookieOptions, Response } from 'express';

/** Refresh-token cookie (ADR-005): httpOnly, SameSite=strict, scoped to /auth. */
export const REFRESH_COOKIE = 'femme_refresh';

export function refreshCookieOptions(config: ConfigService): CookieOptions {
  const ttlDays = Number(config.get('AUTH_REFRESH_TTL_DAYS', '30'));

  if (!Number.isInteger(ttlDays) || ttlDays < 1 || ttlDays > 90) {
    throw new Error('Invalid AUTH_REFRESH_TTL_DAYS configuration');
  }

  return {
    httpOnly: true,
    secure: config.get('NODE_ENV') === 'production',
    sameSite: 'strict',
    path: '/auth',
    maxAge: ttlDays * 24 * 60 * 60 * 1000,
  };
}

export function clearRefreshCookie(
  response: Response,
  config: ConfigService,
): void {
  response.clearCookie(REFRESH_COOKIE, {
    httpOnly: true,
    secure: config.get('NODE_ENV') === 'production',
    sameSite: 'strict',
    path: '/auth',
  });
}
