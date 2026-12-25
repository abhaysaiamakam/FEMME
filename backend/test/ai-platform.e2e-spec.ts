import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { AI_BREAKER, AI_PROVIDER, AiGateway } from '../src/modules/ai-platform/ai-gateway.service.js';
import { CircuitBreaker } from '../src/modules/ai-platform/circuit-breaker.js';
import { FakeProvider } from '../src/modules/ai-platform/providers/fake.provider.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/**
 * M13.1 stage A, against the frozen plan (AC1, AC2, AC3, AC8, AC9): the AI platform's provider path, consent gate, degradation and
 * monitoring. A stand-in provider only; synthetic data only; there is no chat route.
 */
describe('The AI platform (e2e, M13.1 stage A)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let gateway: AiGateway;
  const provider = new FakeProvider();
  const users: string[] = [];
  const staff = new Map<string, TestStaff>();
  const http = () => request(app.getHttpServer());
  const as = (name: string) => staffBearer((staff.get(name) as TestStaff).token);

  type Her = { id: string; auth: { Authorization: string } };
  const account = async (): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { id: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  /**
   * The test database holds only DRAFT placeholder policies for the AI purposes (no reviewed text exists), so the real consent check
   * answers "no active policy" for everyone: AI is refused until a reviewed policy is activated, which is the safe behaviour. These
   * tests stand in for the decision itself and test what the gateway and routes do with it.
   */
  const decisions = new Map<string, boolean>();
  const consent = async (userId: string, status: 'GRANTED' | 'WITHDRAWN') => {
    decisions.set(userId, status === 'GRANTED');
  };
  const ask = { system: 'Be kind.', messages: [{ role: 'user' as const, content: 'My cycle is late.' }], maxOutputTokens: 50 };

  beforeAll(async () => {
    app = await createTestApp((builder) => builder.overrideProvider(AI_PROVIDER).useValue(provider).overrideProvider(AI_BREAKER).useValue(new CircuitBreaker(5, 60_000)));
    prisma = app.get(PrismaService);
    gateway = app.get(AiGateway);
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockImplementation(async (userId: string) => ({ authorized: decisions.get(userId) === true }) as never);
    staff.set('security', await createStaff(app, prisma, [StaffRole.SECURITY], 'ai-security'));
    staff.set('support', await createStaff(app, prisma, [StaffRole.SUPPORT], 'ai-support'));
  }, 180_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await removeTestStaff(prisma);
    await app.close();
  });

  it('tells a woman whether AI can answer and whether she has allowed it, and nothing more', async () => {
    await http().get('/ai/status').expect(401);
    const her = await account();
    const before = await http().get('/ai/status').set(her.auth).expect(200);
    expect(before.body).toEqual({ available: true, consentGranted: false });
    expect(before.headers['cache-control']).toContain('no-store');
    await consent(her.id, 'GRANTED');
    expect((await http().get('/ai/status').set(her.auth).expect(200)).body).toEqual({ available: true, consentGranted: true });
    await consent(her.id, 'WITHDRAWN');
    expect((await http().get('/ai/status').set(her.auth).expect(200)).body.consentGranted).toBe(false);
  });

  it('answers only with her current consent, sends no identifier, and audits the act without the content', async () => {
    const her = await account();
    await expect(gateway.complete(her.id, ask)).rejects.toMatchObject({ code: 'AI_CONSENT_REQUIRED' });
    expect(provider.received.some((r) => r.messages[0].content === 'My cycle is late.')).toBe(false);
    await consent(her.id, 'GRANTED');
    const user = await prisma.user.findUniqueOrThrow({ where: { id: her.id } });
    const sentinel = `${randomUUID().slice(0, 8)}`;
    const done = await gateway.complete(her.id, { ...ask, messages: [{ role: 'user', content: `${user.email} says my cycle is late ${sentinel}` }], knownIdentifiers: [user.email, her.id] });
    expect(done.text).toBe('This is a fixed test reply.');
    const sent = JSON.stringify(provider.received.at(-1));
    expect(sent).not.toContain(user.email);
    expect(sent).not.toContain(her.id);
    expect(sent).toContain(sentinel);
    const events = await prisma.auditEvent.findMany({ where: { subjectId: her.id, resourceType: 'AI_PROVIDER_CALL' } });
    // the refused call before her consent and the answered call after it
    expect(events.map((e) => (e.metadata as { outcome: string }).outcome).sort()).toEqual(['CONSENT_REFUSED', 'OK']);
    const answered = events.find((e) => (e.metadata as { outcome: string }).outcome === 'OK')!;
    expect(Object.keys(answered.metadata as object).sort()).toEqual(['inputTokens', 'latencyMs', 'outcome', 'outputTokens', 'provider', 'redactions']);
    expect(JSON.stringify(events)).not.toContain(sentinel);
    expect(JSON.stringify(events)).not.toContain(user.email);
    // withdrawing stops it at once
    await consent(her.id, 'WITHDRAWN');
    await expect(gateway.complete(her.id, ask)).rejects.toMatchObject({ code: 'AI_CONSENT_REQUIRED' });
  });

  it('has no route that reaches a model except the assistant\'s own two (M13.4)', async () => {
    const her = await account();
    await http().post('/ai/conversations').expect(401);
    for (const path of ['/ai/messages', '/ai/chat', '/ai/complete']) {
      await http().post(path).set(her.auth).send({ message: 'hello' }).expect(404);
    }
  });

  it('monitors for staff with numbers only, and only for those with the monitoring permission', async () => {
    await http().get('/staff/ai/status').expect(401);
    await http().get('/staff/ai/status').set(as('support')).expect(403);
    await http().post('/staff/ai/connectivity-check').set(as('support')).expect(403);
    const check = await http().post('/staff/ai/connectivity-check').set(as('security')).expect(201);
    expect(check.body).toMatchObject({ ok: true, provider: 'fake' });
    const status = (await http().get('/staff/ai/status').set(as('security')).expect(200)).body;
    expect(status.terms).toMatchObject({ training: 'NEVER', realData: false });
    expect(status.calls.OK).toBeGreaterThan(0);
    expect(status).toHaveProperty('alerts');
    expect(JSON.stringify(status)).not.toMatch(/cycle is late|@/);
  });

  it('degrades alone: with the provider failing, only AI fails; readiness, records and the timeline are unaffected', async () => {
    const her = await account();
    await consent(her.id, 'GRANTED');
    provider.failWith = 'error';
    try {
      for (let i = 0; i < 5; i += 1) await expect(gateway.complete(her.id, ask)).rejects.toMatchObject({ code: 'AI_UNAVAILABLE', status: 503 });
      // the breaker is now open: AI says it is unavailable, and skips the provider
      expect((await http().get('/ai/status').set(her.auth).expect(200)).body).toEqual({ available: false, consentGranted: true });
      const seen = provider.received.length;
      await expect(gateway.complete(her.id, ask)).rejects.toMatchObject({ code: 'AI_UNAVAILABLE' });
      expect(provider.received.length).toBe(seen);
      const ready = await http().get('/health/ready');
      expect(ready.status).toBe(200);
      expect(JSON.stringify(ready.body)).not.toMatch(/ai|provider/i);
      await http().get('/health/timeline').set(her.auth).expect(200);
      await http().get('/health/profile/me/pregnancies').set(her.auth).expect(200);
      const alerts = (await http().get('/staff/ai/status').set(as('security')).expect(200)).body.alerts.map((a: { rule: string }) => a.rule);
      expect(alerts).toContain('BREAKER_OPEN');
    } finally {
      provider.failWith = null;
    }
  });
});

describe('the real consent check, with the policies the test database holds', () => {
  it('refuses AI while the AI consent policy is only a draft', async () => {
    const app = await createTestApp((builder) => builder.overrideProvider(AI_PROVIDER).useValue(new FakeProvider()));
    const prisma = app.get(PrismaService);
    try {
      const created = await createVerifiedAccount(app, prisma);
      const auth = { Authorization: `Bearer ${(await login(app, created)).accessToken}` };
      expect((await request(app.getHttpServer()).get('/ai/status').set(auth).expect(200)).body.consentGranted).toBe(false);
      await expect(app.get(AiGateway).complete(created.userId, { system: 's', messages: [{ role: 'user', content: 'hi' }], maxOutputTokens: 5 })).rejects.toMatchObject({ code: 'AI_CONSENT_REQUIRED' });
      await prisma.user.deleteMany({ where: { id: created.userId } });
    } finally {
      await app.close();
    }
  }, 120_000);
});
