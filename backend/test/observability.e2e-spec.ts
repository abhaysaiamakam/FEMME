import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { DocumentProcessingHealth } from '../src/modules/document-processing/document-processing.health.js';
import { PrivateStorageHealth } from '../src/modules/private-storage/private-storage.health.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * M0.5 operational baseline: request IDs, error envelope, context isolation
 * under concurrency, and liveness/readiness with real and injected failures.
 */
describe('Observability and health (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let queueHealth: DocumentProcessingHealth;
  const originalIntelligenceUrl = process.env.FEMME_INTELLIGENCE_URL;

  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    queueHealth = app.get(DocumentProcessingHealth);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env.FEMME_INTELLIGENCE_URL = originalIntelligenceUrl;
    delete process.env.HEALTH_CHECK_TIMEOUT_MS;
  });

  afterAll(async () => {
    await app.close();
  });

  const server = () => app.getHttpServer();

  describe('request IDs', () => {
    it('generates a UUID request ID when none is supplied', async () => {
      const response = await request(server()).get('/health/live').expect(200);

      expect(response.headers['x-request-id']).toMatch(UUID);
    });

    it('echoes a valid client-supplied request ID', async () => {
      const response = await request(server())
        .get('/health/live')
        .set('X-Request-ID', 'client-trace-0001')
        .expect(200);

      expect(response.headers['x-request-id']).toBe('client-trace-0001');
    });

    it.each([
      ['too short', 'abc'],
      ['unsafe characters', '<script>alert(1)</script>'],
      ['too long', 'a'.repeat(200)],
    ])('replaces an invalid client request ID (%s)', async (_label, value) => {
      const response = await request(server())
        .get('/health/live')
        .set('X-Request-ID', value)
        .expect(200);

      expect(response.headers['x-request-id']).toMatch(UUID);
    });

    it('keeps request context isolated across 60 concurrent requests', async () => {
      const ids = Array.from({ length: 60 }, (_, index) => `concurrent-req-${String(index).padStart(3, '0')}`);

      const responses = await Promise.all(
        ids.map((id, index) =>
          request(server())
            // Alternate success and error paths; errors read the ID from the context.
            .get(index % 2 === 0 ? '/health/live' : '/health/cycles/not-a-real-id')
            .set('X-Request-ID', id),
        ),
      );

      responses.forEach((response, index) => {
        expect(response.headers['x-request-id']).toBe(ids[index]);

        if (index % 2 === 1) {
          expect(response.status).toBe(401);
          expect(response.body.requestId).toBe(ids[index]);
        }
      });
    });
  });

  describe('error envelope', () => {
    it('returns the standard envelope for unknown routes', async () => {
      const response = await request(server())
        .get('/no-such-route')
        .set('X-Request-ID', 'envelope-0001')
        .expect(404);

      expect(response.body).toEqual({
        statusCode: 404,
        error: 'Not Found',
        message: 'Cannot GET /no-such-route',
        requestId: 'envelope-0001',
      });
    });

    it('returns the envelope for authentication failures', async () => {
      const response = await request(server()).get('/health/cycles').expect(401);

      expect(response.body).toEqual({
        statusCode: 401,
        error: 'Unauthorized',
        message: 'Unauthorized',
        requestId: response.headers['x-request-id'],
      });
    });

    it('preserves validation message arrays', async () => {
      const response = await request(server())
        .post('/auth/register')
        .send({ email: 'not-an-email', password: 'short' })
        .expect(400);

      expect(response.body.statusCode).toBe(400);
      expect(response.body.error).toBe('Bad Request');
      expect(Array.isArray(response.body.message)).toBe(true);
      expect(response.body.requestId).toBe(response.headers['x-request-id']);
    });

    it('rejects malformed JSON without echoing the request body', async () => {
      const response = await request(server())
        .post('/auth/login')
        .set('Content-Type', 'application/json')
        .send('{"email":"synthetic@femme.test","cycleNotes":"synthetic heavy bleeding" ')
        .expect(400);

      expect(response.body).toEqual({
        statusCode: 400,
        error: 'Bad Request',
        message: 'Malformed request',
        requestId: response.headers['x-request-id'],
      });
      expect(JSON.stringify(response.body)).not.toMatch(/cycleNotes|bleeding|synthetic@/);
    });
  });

  describe('liveness and readiness', () => {
    it('liveness does not depend on any dependency', async () => {
      vi.spyOn(prisma, '$queryRaw').mockRejectedValue(new Error('database down'));

      const response = await request(server()).get('/health/live').expect(200);

      expect(response.body).toEqual({ status: 'ok' });
    });

    it('is ready when database, Redis and the queue worker are up', async () => {
      const response = await request(server()).get('/health/ready').expect(200);

      expect(['ok', 'degraded']).toContain(response.body.status);
      expect(response.body.checks).toMatchObject({ database: 'up', redis: 'up', queue: 'up', storage: 'up' });
      expect(Object.keys(response.body.checks).sort()).toEqual(['database', 'intelligence', 'queue', 'redis', 'storage']);
    });

    it('stays ready but degraded when the intelligence service is unreachable', async () => {
      process.env.FEMME_INTELLIGENCE_URL = 'http://127.0.0.1:9';

      const response = await request(server()).get('/health/ready').expect(200);

      expect(response.body).toEqual({
        status: 'degraded',
        checks: { database: 'up', redis: 'up', queue: 'up', storage: 'up', intelligence: 'down' },
      });
    });

    it('is not ready (503) when the database is unavailable, without leaking details', async () => {
      vi.spyOn(prisma, '$queryRaw').mockRejectedValue(
        new Error('password authentication failed for user "femme_app" at db-internal:5432'),
      );

      const response = await request(server()).get('/health/ready').expect(503);

      expect(response.body.status).toBe('unavailable');
      expect(response.body.checks.database).toBe('down');
      expect(JSON.stringify(response.body)).not.toMatch(/password|femme_app|db-internal|5432/);
    });

    it('is not ready when Redis is unavailable', async () => {
      vi.spyOn(queueHealth, 'checkRedis').mockRejectedValue(new Error('ECONNREFUSED 127.0.0.1:6380'));

      const response = await request(server()).get('/health/ready').expect(503);

      expect(response.body.checks.redis).toBe('down');
      expect(JSON.stringify(response.body)).not.toContain('6380');
    });

    it('is not ready when the queue worker is not running', async () => {
      vi.spyOn(queueHealth, 'checkWorker').mockRejectedValue(new Error('QUEUE_WORKER_NOT_RUNNING'));

      const response = await request(server()).get('/health/ready').expect(503);

      expect(response.body.checks.queue).toBe('down');
    });

    it('is not ready when private document storage is not writable', async () => {
      vi.spyOn(app.get(PrivateStorageHealth), 'check').mockRejectedValue(
        new Error('PRIVATE_STORAGE_NOT_WRITABLE'),
      );

      const response = await request(server()).get('/health/ready').expect(503);

      expect(response.body.checks.storage).toBe('down');
      expect(JSON.stringify(response.body)).not.toContain('PRIVATE_STORAGE');
    });

    it('treats a hanging dependency as down within the probe timeout', async () => {
      process.env.HEALTH_CHECK_TIMEOUT_MS = '300';
      vi.spyOn(queueHealth, 'checkRedis').mockReturnValue(new Promise(() => {}));

      const started = Date.now();
      const response = await request(server()).get('/health/ready').expect(503);

      expect(Date.now() - started).toBeLessThan(3_000);
      expect(response.body.checks.redis).toBe('down');
    });

    it('keeps the legacy /health contract', async () => {
      const healthy = await request(server()).get('/health').expect(200);

      expect(healthy.body).toEqual({
        status: 'ok',
        database: 'connected',
        service: 'FEMME API',
        timestamp: expect.any(String),
      });

      vi.spyOn(prisma, '$queryRaw').mockRejectedValue(new Error('down'));

      const unhealthy = await request(server()).get('/health').expect(503);

      expect(unhealthy.body).toEqual({
        status: 'error',
        database: 'disconnected',
        service: 'FEMME API',
      });
    });
  });
});
