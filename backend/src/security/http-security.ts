import type { INestApplication } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';

/**
 * Explicit CORS allow-list (SEC-018, R-07).
 *
 * - `CORS_ALLOWED_ORIGINS`: comma-separated exact origins, e.g.
 *   `https://app.femme.example,https://admin.femme.example`.
 * - Unset in production: no cross-origin access at all.
 * - Unset elsewhere: only the origin of APP_BASE_URL (the local web app).
 * - `*`, paths, credentials or non-http(s) schemes are rejected at startup:
 *   the API uses credentialed requests (refresh cookie), where a wildcard
 *   would be unsafe.
 */
export function resolveCorsOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = env.CORS_ALLOWED_ORIGINS;

  if (raw === undefined || raw.trim() === '') {
    if (env.NODE_ENV === 'production' || !env.APP_BASE_URL) {
      return [];
    }

    // APP_BASE_URL is a base URL (it may contain a path): use its origin.
    let base: URL;
    try {
      base = new URL(env.APP_BASE_URL);
    } catch {
      throw new Error('APP_BASE_URL is not a valid URL');
    }
    if (!['http:', 'https:'].includes(base.protocol)) {
      throw new Error('APP_BASE_URL must use http or https');
    }
    return [base.origin];
  }

  return [
    ...new Set(
      raw
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
        .map((item) => parseOrigin(item, 'CORS_ALLOWED_ORIGINS')),
    ),
  ];
}

function parseOrigin(value: string, variable: string): string {
  if (value.includes('*')) {
    throw new Error(`${variable} must not contain wildcards`);
  }

  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw new Error(`${variable} contains an invalid origin`);
  }

  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    (url.pathname !== '/' && url.pathname !== '') ||
    url.search ||
    url.hash
  ) {
    throw new Error(`${variable} entries must be bare origins (scheme://host[:port])`);
  }

  return url.origin;
}

/** Browser features an API response never needs (M6.1 F-09). */
const PERMISSIONS_POLICY = 'accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()';

/**
 * The address the API listens on (M6.1 F-06). Without LISTEN_HOST it is the loopback address, so a laptop does not serve its
 * API to the local network; a container sets LISTEN_HOST=0.0.0.0 in its image and the platform decides what reaches it.
 */
export function resolveListenHost(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.LISTEN_HOST;
  if (raw === undefined) return '127.0.0.1';
  const host = raw.trim();
  if (host === '' || /[\s/]/.test(host)) throw new Error('LISTEN_HOST must be an address or host name');
  return host;
}

/** Express `trust proxy` setting from TRUST_PROXY (default: off). */
export function resolveTrustProxy(env: NodeJS.ProcessEnv = process.env): boolean | number {
  const raw = env.TRUST_PROXY?.trim().toLowerCase();

  if (!raw || raw === 'false') {
    return false;
  }

  if (raw === 'true') {
    return true;
  }

  const hops = Number(raw);

  if (!Number.isInteger(hops) || hops < 0 || hops > 10) {
    throw new Error('TRUST_PROXY must be true, false or a hop count (0-10)');
  }

  return hops;
}

/**
 * HTTP hardening for a JSON API that handles health data:
 * strict security headers, no caching of responses, explicit CORS.
 */
export function applyHttpSecurity(
  app: INestApplication,
  env: NodeJS.ProcessEnv = process.env,
): void {
  const production = env.NODE_ENV === 'production';
  const express = app.getHttpAdapter().getInstance() as {
    set: (key: string, value: unknown) => void;
  };

  express.set('trust proxy', resolveTrustProxy(env));

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'none'"],
          baseUri: ["'none'"],
          formAction: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginResourcePolicy: { policy: 'same-site' },
      crossOriginEmbedderPolicy: { policy: 'require-corp' },
      crossOriginOpenerPolicy: { policy: 'same-origin' },
      referrerPolicy: { policy: 'no-referrer' },
      frameguard: { action: 'deny' },
      hsts: production
        ? { maxAge: 31_536_000, includeSubDomains: true, preload: false }
        : false,
    }),
  );

  // Health data must not be stored by browsers or intermediaries.
  app.use((_request: Request, response: Response, next: NextFunction) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Pragma', 'no-cache');
    // No browser feature is needed from an API response (M6.1 F-09).
    response.setHeader('Permissions-Policy', PERMISSIONS_POLICY);
    next();
  });

  const origins = resolveCorsOrigins(env);

  if (origins.length > 0) {
    const allowed = new Set(origins);

    app.enableCors({
      // A callback returning false makes the cors middleware emit no CORS
      // headers at all for unlisted origins (not even Allow-Credentials).
      origin: (
        origin: string | undefined,
        callback: (error: Error | null, allow?: string | false) => void,
      ) => callback(null, origin !== undefined && allowed.has(origin) ? origin : false),
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Authorization', 'Content-Type', 'X-Request-ID'],
      exposedHeaders: ['X-Request-ID', 'Retry-After'],
      maxAge: 600,
    });
  }
}
