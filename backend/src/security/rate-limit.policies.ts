import { createHash } from 'node:crypto';

import { SetMetadata, type ExecutionContext } from '@nestjs/common';

/**
 * Rate-limit policies (SEC-012, IDN-036, R-03).
 *
 * Three named throttlers run on every request:
 * - `default`: per client IP, every route (probes are exempt).
 * - `auth`:    per client IP, only routes tagged with @RateLimitPolicy.
 * - `account`: per normalised email address, only login,
 *              resend-verification and password-reset requests, so abuse
 *              against one account is limited even across many IPs.
 *
 * All values can be overridden through environment variables (see
 * backend/.env.example). Limits are counts; windows and blocks are ms.
 */
export type AuthRoutePolicy =
  | 'login'
  | 'register'
  | 'refresh'
  | 'verifyEmail'
  | 'resendVerification'
  | 'passwordResetRequest'
  | 'passwordResetConfirm'
  | 'mfaChallenge'
  | 'mfaVerify'
  | 'lockdown'
  | 'staffLogin'
  | 'staffInvitation';

interface Limit {
  limit: number;
  ttlMs: number;
  blockMs?: number;
}

const MINUTE = 60_000;

const DEFAULT_IP_POLICIES: Record<AuthRoutePolicy, Limit> = {
  login: { limit: 20, ttlMs: 15 * MINUTE, blockMs: 15 * MINUTE },
  register: { limit: 10, ttlMs: 60 * MINUTE },
  refresh: { limit: 60, ttlMs: MINUTE },
  verifyEmail: { limit: 20, ttlMs: 15 * MINUTE },
  resendVerification: { limit: 5, ttlMs: 60 * MINUTE },
  passwordResetRequest: { limit: 5, ttlMs: 60 * MINUTE },
  passwordResetConfirm: { limit: 20, ttlMs: 15 * MINUTE },
  mfaChallenge: { limit: 20, ttlMs: 15 * MINUTE, blockMs: 15 * MINUTE },
  mfaVerify: { limit: 20, ttlMs: 15 * MINUTE, blockMs: 15 * MINUTE },
  lockdown: { limit: 5, ttlMs: 60 * MINUTE },
  staffLogin: { limit: 10, ttlMs: 15 * MINUTE, blockMs: 15 * MINUTE },
  staffInvitation: { limit: 10, ttlMs: 60 * MINUTE },
};

const DEFAULT_ACCOUNT_POLICIES: Partial<Record<AuthRoutePolicy, Limit>> = {
  login: { limit: 10, ttlMs: 15 * MINUTE, blockMs: 15 * MINUTE },
  resendVerification: { limit: 3, ttlMs: 60 * MINUTE },
  passwordResetRequest: { limit: 3, ttlMs: 60 * MINUTE },
  staffLogin: { limit: 5, ttlMs: 15 * MINUTE, blockMs: 15 * MINUTE },
};

export const RATE_LIMIT_POLICY = 'femme:rate-limit-policy';

/** Tags a route with its authentication rate-limit policy. */
export const RateLimitPolicy = (policy: AuthRoutePolicy) =>
  SetMetadata(RATE_LIMIT_POLICY, policy);

export function policyOf(context: ExecutionContext): AuthRoutePolicy | undefined {
  return Reflect.getMetadata(RATE_LIMIT_POLICY, context.getHandler()) as
    | AuthRoutePolicy
    | undefined;
}

function envInt(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  min = 1,
): number {
  const raw = env[name];
  const value = raw === undefined || raw === '' ? fallback : Number(raw);

  if (!Number.isInteger(value) || value < min) {
    throw new Error(`${name} must be an integer >= ${min}`);
  }

  return value;
}

const ENV_NAME: Record<AuthRoutePolicy, string> = {
  login: 'LOGIN',
  register: 'REGISTER',
  refresh: 'REFRESH',
  verifyEmail: 'VERIFY_EMAIL',
  resendVerification: 'RESEND_VERIFICATION',
  passwordResetRequest: 'PASSWORD_RESET_REQUEST',
  passwordResetConfirm: 'PASSWORD_RESET_CONFIRM',
  mfaChallenge: 'MFA_CHALLENGE',
  mfaVerify: 'MFA_VERIFY',
  lockdown: 'LOCKDOWN',
  staffLogin: 'STAFF_LOGIN',
  staffInvitation: 'STAFF_INVITATION',
};

export interface RateLimitConfig {
  enabled: boolean;
  keyPrefix: string;
  global: Limit;
  ip: Record<AuthRoutePolicy, Limit>;
  account: Partial<Record<AuthRoutePolicy, Limit>>;
}

export function loadRateLimitConfig(
  env: NodeJS.ProcessEnv = process.env,
): RateLimitConfig {
  const resolve = (scope: 'IP' | 'ACCOUNT', name: AuthRoutePolicy, base: Limit): Limit => {
    const prefix = `RATE_LIMIT_${scope}_${ENV_NAME[name]}`;
    return {
      limit: envInt(env, `${prefix}_LIMIT`, base.limit),
      ttlMs: envInt(env, `${prefix}_TTL_MS`, base.ttlMs, 1_000),
      blockMs:
        base.blockMs === undefined
          ? undefined
          : envInt(env, `${prefix}_BLOCK_MS`, base.blockMs, 1_000),
    };
  };

  const ip = Object.fromEntries(
    (Object.keys(DEFAULT_IP_POLICIES) as AuthRoutePolicy[]).map((name) => [
      name,
      resolve('IP', name, DEFAULT_IP_POLICIES[name]),
    ]),
  ) as Record<AuthRoutePolicy, Limit>;

  const account = Object.fromEntries(
    (Object.keys(DEFAULT_ACCOUNT_POLICIES) as AuthRoutePolicy[]).map((name) => [
      name,
      resolve('ACCOUNT', name, DEFAULT_ACCOUNT_POLICIES[name] as Limit),
    ]),
  ) as Partial<Record<AuthRoutePolicy, Limit>>;

  return {
    enabled: env.RATE_LIMIT_ENABLED?.trim().toLowerCase() !== 'false',
    keyPrefix: env.RATE_LIMIT_KEY_PREFIX?.trim() || 'femme:rl:',
    global: {
      limit: envInt(env, 'RATE_LIMIT_GLOBAL_LIMIT', 300),
      ttlMs: envInt(env, 'RATE_LIMIT_GLOBAL_TTL_MS', MINUTE, 1_000),
    },
    ip,
    account,
  };
}

/**
 * Tracker for the per-account throttler: a hash of the normalised email in
 * the request body, so raw addresses never reach Redis keys or logs. Falls
 * back to the client IP when the body has no usable email.
 */
export function accountTracker(request: Record<string, any>): string {
  const email = request.body?.email;

  if (typeof email === 'string' && email.trim().length > 0 && email.length <= 254) {
    return `acct:${createHash('sha256').update(email.trim().toLowerCase()).digest('hex')}`;
  }

  return `ip:${String(request.ip ?? 'unknown')}`;
}
