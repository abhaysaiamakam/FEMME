import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { applyHttpSecurity } from '../src/security/http-security.js';
import { createTestApp } from './helpers/create-test-app.js';

/** M1.1: security headers and explicit CORS allow-list (SEC-018, R-07). */
describe('HTTP security headers and CORS (e2e)', () => {
  const ALLOWED = 'https://app.femme.example';
  let app: INestApplication;
  const previous = process.env.CORS_ALLOWED_ORIGINS;

  beforeAll(async () => {
    process.env.CORS_ALLOWED_ORIGINS = `${ALLOWED}, https://admin.femme.example`;
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
    if (previous === undefined) delete process.env.CORS_ALLOWED_ORIGINS;
    else process.env.CORS_ALLOWED_ORIGINS = previous;
  });

  const server = () => app.getHttpServer();

  it('sets strict security headers on API responses', async () => {
    const response = await request(server()).get('/health/live').expect(200);

    expect(response.headers['content-security-policy']).toBe(
      "default-src 'none';base-uri 'none';form-action 'none';frame-ancestors 'none'",
    );
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('DENY');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(response.headers['cross-origin-resource-policy']).toBe('same-site');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['cross-origin-embedder-policy']).toBe('require-corp');
    expect(response.headers['permissions-policy']).toBe('accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()');
    expect(response.headers['x-powered-by']).toBeUndefined();
    // HSTS only in production (see below); local HTTP must not be pinned.
    expect(response.headers['strict-transport-security']).toBeUndefined();
  });

  it('applies the same headers to error responses', async () => {
    const response = await request(server()).get('/health/cycles').expect(401);

    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['content-security-policy']).toContain("default-src 'none'");
  });

  it('allows credentialed CORS only for allow-listed origins', async () => {
    const preflight = await request(server())
      .options('/auth/login')
      .set('Origin', ALLOWED)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type');

    expect(preflight.status).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe(ALLOWED);
    expect(preflight.headers['access-control-allow-credentials']).toBe('true');

    const simple = await request(server()).get('/health/live').set('Origin', ALLOWED);
    expect(simple.headers['access-control-allow-origin']).toBe(ALLOWED);
    expect(simple.headers['access-control-expose-headers']).toContain('X-Request-ID');
  });

  it('does not grant CORS to other origins', async () => {
    for (const origin of ['https://evil.example', 'https://app.femme.example.evil.example', 'null']) {
      const response = await request(server())
        .options('/auth/login')
        .set('Origin', origin)
        .set('Access-Control-Request-Method', 'POST');

      expect(response.headers['access-control-allow-origin']).toBeUndefined();
      expect(response.headers['access-control-allow-credentials']).toBeUndefined();
    }
  });

  it('sends HSTS in production and grants no CORS when no origins are configured', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const productionApp = moduleRef.createNestApplication();
    applyHttpSecurity(productionApp, {
      ...process.env,
      NODE_ENV: 'production',
      CORS_ALLOWED_ORIGINS: '',
      APP_BASE_URL: 'http://localhost:3000',
    });
    await productionApp.init();

    try {
      const response = await request(productionApp.getHttpServer())
        .get('/health/live')
        .set('Origin', 'http://localhost:3000')
        .expect(200);

      expect(response.headers['strict-transport-security']).toBe('max-age=31536000; includeSubDomains');
      expect(response.headers['access-control-allow-origin']).toBeUndefined();
    } finally {
      await productionApp.close();
    }
  });
});
