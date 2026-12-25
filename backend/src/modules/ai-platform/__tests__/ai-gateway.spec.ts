import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { AiGateway } from '../ai-gateway.service.js';
import { AiFailure } from '../ai-provider.js';
import { AiMetrics } from '../ai-metrics.service.js';
import { AiStatusController } from '../ai-platform.controller.js';
import { CircuitBreaker } from '../circuit-breaker.js';
import { FakeProvider } from '../providers/fake.provider.js';

const build = (over: { consent?: boolean; provider?: FakeProvider; breaker?: CircuitBreaker } = {}) => {
  const provider = over.provider ?? new FakeProvider();
  const breaker = over.breaker ?? new CircuitBreaker();
  const audit = { record: vi.fn().mockResolvedValue({}) };
  const consent = { checkConsent: vi.fn().mockResolvedValue({ authorized: over.consent ?? true }) };
  const metrics = new AiMetrics();
  const prisma = { aiVendorRequest: { create: vi.fn().mockResolvedValue({}) }, aiConversation: { findFirst: vi.fn().mockResolvedValue({ id: 'c1' }) } };
  const gateway = new AiGateway(provider, breaker, metrics, consent as never, audit as never, prisma as never);
  return { gateway, provider, breaker, audit, consent, metrics, prisma };
};
const ask = { system: 'Be kind.', messages: [{ role: 'user' as const, content: 'My cycle is late.' }], maxOutputTokens: 50 };

describe('the AI gateway (M13.1)', () => {
  it('asks for her current consent on every call, and does not reach the provider without it', async () => {
    const { gateway, provider, consent, audit } = build({ consent: false });
    await expect(gateway.complete('u1', ask)).rejects.toMatchObject({ code: 'AI_CONSENT_REQUIRED', status: 403 });
    expect(provider.received).toHaveLength(0);
    expect(consent.checkConsent).toHaveBeenCalledWith('u1', 'AI_PROCESSING', 'AI_HEALTH_ASSISTANCE');
    expect(audit.record.mock.calls[0][0].metadata).toMatchObject({ outcome: 'CONSENT_REFUSED' });
  });

  it('stops at once when she withdraws between two calls', async () => {
    const { gateway, consent } = build();
    await gateway.complete('u1', ask);
    consent.checkConsent.mockResolvedValue({ authorized: false });
    await expect(gateway.complete('u1', ask)).rejects.toMatchObject({ code: 'AI_CONSENT_REQUIRED' });
  });

  it('sends nothing that names her, and records only numbers in the audit event', async () => {
    const { gateway, provider, audit } = build();
    await gateway.complete('u1', { ...ask, system: 'You help Asha Rao.', messages: [{ role: 'user', content: 'asha.rao@example.com says call 9876543210' }], knownIdentifiers: ['Asha Rao', 'asha.rao@example.com', 'u1'] });
    const received = JSON.stringify(provider.received);
    for (const planted of ['Asha', 'asha.rao', '9876543210']) expect(received.toLowerCase()).not.toContain(planted.toLowerCase());
    const event = audit.record.mock.calls[0][0];
    expect(Object.keys(event.metadata).sort()).toEqual(['inputTokens', 'latencyMs', 'outcome', 'outputTokens', 'provider', 'redactions']);
    expect(JSON.stringify(event)).not.toMatch(/Asha|My cycle|is late|fixed test reply/);
    expect(event.subjectId).toBe('u1');
  });

  it('refuses rather than sends when a known identifier would survive minimisation', async () => {
    const { gateway, provider, metrics, audit } = build();
    // "mail" is hers; replacing the address in the text inserts the placeholder "[email]", which contains it: the second pass must catch that
    await expect(gateway.complete('u1', { ...ask, messages: [{ role: 'user', content: 'write to a@b.com' }], knownIdentifiers: ['mail'] })).rejects.toMatchObject({ code: 'AI_PAYLOAD_REFUSED', status: 422 });
    expect(provider.received).toHaveLength(0);
    expect(metrics.snapshot('CLOSED').calls.PAYLOAD_REFUSED).toBe(1);
    expect(audit.record.mock.calls[0][0].metadata).toMatchObject({ outcome: 'PAYLOAD_REFUSED' });
  });

  it('records a failure, opens the breaker after repeated ones, and then skips the provider', async () => {
    const provider = new FakeProvider();
    provider.failWith = 'error';
    const { gateway, breaker, metrics } = build({ provider, breaker: new CircuitBreaker(3, 60_000) });
    for (let i = 0; i < 3; i += 1) await expect(gateway.complete('u1', ask)).rejects.toMatchObject({ code: 'AI_UNAVAILABLE', status: 503 });
    expect(breaker.state).toBe('OPEN');
    expect(gateway.available).toBe(false);
    const before = provider.received.length;
    await expect(gateway.complete('u1', ask)).rejects.toMatchObject({ code: 'AI_UNAVAILABLE' });
    expect(provider.received).toHaveLength(before);
    expect(metrics.snapshot('OPEN').calls).toMatchObject({ UNAVAILABLE: 3, BREAKER_OPEN: 1 });
  });

  it('does not open the breaker for failures that a success interrupts', async () => {
    const provider = new FakeProvider();
    const { gateway, breaker } = build({ provider, breaker: new CircuitBreaker(3, 60_000) });
    for (const pattern of ['error', 'error', null, 'error', 'error'] as const) {
      provider.failWith = pattern;
      await gateway.complete('u1', ask).catch(() => undefined);
    }
    expect(breaker.state).toBe('CLOSED');
  });

  it('gives up on a stalled provider after the timeout', async () => {
    process.env.FEMME_AI_TIMEOUT_MS = '100';
    try {
      const provider = new FakeProvider();
      provider.failWith = 'stall';
      const { gateway, metrics } = build({ provider });
      await expect(gateway.complete('u1', ask)).rejects.toMatchObject({ code: 'AI_TIMEOUT', status: 504 });
      expect(metrics.snapshot('CLOSED').calls.TIMEOUT).toBe(1);
    } finally {
      delete process.env.FEMME_AI_TIMEOUT_MS;
    }
  });

  it('asks a provider that keeps data to delete it, and says so when it keeps nothing', async () => {
    const keeper = new FakeProvider('PROVIDER_STORED');
    const { gateway, audit } = build({ provider: keeper });
    const done = await gateway.complete('u1', ask);
    expect(await gateway.deleteVendorData('u1', done.requestId)).toBe('DELETED');
    expect(await gateway.deleteVendorData('u1', done.requestId)).toBe('NOTHING_STORED');
    expect(keeper.deletions).toEqual([done.requestId, done.requestId]);
    expect(audit.record.mock.calls.at(-1)![0]).toMatchObject({ resourceType: 'AI_VENDOR_DELETION', metadata: { provider: 'fake', result: 'NOTHING_STORED' } });
  });

  it('notes each request to a provider that keeps data, before the call, and none to one that keeps nothing', async () => {
    const keeper = build({ provider: new FakeProvider('PROVIDER_STORED') });
    keeper.provider.failWith = 'error';
    await keeper.gateway.complete('u1', { ...ask, conversationId: 'c1' }).catch(() => undefined);
    expect(keeper.prisma.aiVendorRequest.create).toHaveBeenCalledTimes(1);
    expect(keeper.prisma.aiVendorRequest.create.mock.calls[0][0].data).toMatchObject({ userId: 'u1', conversationId: 'c1', provider: 'fake' });
    expect(keeper.prisma.aiVendorRequest.create.mock.calls[0][0].data.requestId).toMatch(/^[0-9a-f-]{36}$/);
    const none = build();
    await none.gateway.complete('u1', { ...ask, conversationId: 'c1' });
    expect(none.prisma.aiVendorRequest.create).not.toHaveBeenCalled();
    const check = build({ provider: new FakeProvider('PROVIDER_STORED') });
    await check.gateway.connectivityCheck();
    expect(check.prisma.aiVendorRequest.create).not.toHaveBeenCalled();
  });

  it("does not tie a request to someone else's conversation", async () => {
    const keeper = build({ provider: new FakeProvider('PROVIDER_STORED') });
    keeper.prisma.aiConversation.findFirst.mockResolvedValue(null);
    await keeper.gateway.complete('u1', { ...ask, conversationId: 'not-hers' });
    expect(keeper.prisma.aiVendorRequest.create.mock.calls[0][0].data.conversationId).toBeNull();
  });

  it('checks the provider without a woman or her consent, using a fixed harmless prompt', async () => {
    const { gateway, provider, consent, audit } = build({ consent: false });
    expect(await gateway.connectivityCheck()).toMatchObject({ ok: true, provider: 'fake' });
    expect(consent.checkConsent).not.toHaveBeenCalled();
    expect(provider.received[0].messages[0].content).toBe('ping');
    expect(audit.record.mock.calls[0][0]).toMatchObject({ subjectId: null, resourceType: 'AI_CONNECTIVITY_CHECK' });
    provider.failWith = 'error';
    expect((await gateway.connectivityCheck()).ok).toBe(false);
  });

  it('is unavailable when no provider is configured', async () => {
    const { DisabledProvider } = await import('../providers/disabled.provider.js');
    const gateway = new AiGateway(new DisabledProvider(), new CircuitBreaker(), new AiMetrics(), { checkConsent: async () => ({ authorized: true }) } as never, { record: async () => ({}) } as never, {} as never);
    expect(gateway.available).toBe(false);
    await expect(gateway.complete('u1', ask)).rejects.toBeInstanceOf(AiFailure);
  });
});

/** INT-042 and TD-AI: the AI module is the only place a provider is reached, and nothing else needs it to be up. */
describe('no other part of FEMME depends on AI being up (INT-041, INT-042)', () => {
  const root = path.resolve(import.meta.dirname, '../../..');
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) return name === '__tests__' || name === '__test__' ? [] : files(full);
      return full.endsWith('.ts') ? [full] : [];
    });
  const outside = files(root).filter((file) => !file.includes(`${path.sep}ai-platform${path.sep}`));

  it('lets nothing outside the AI module import a provider or the gateway, except the app module that wires it', () => {
    const offenders = outside.filter((file) => /from '[^']*ai-platform\/(providers|ai-provider|ai-gateway|ai-config)/.test(readFileSync(file, 'utf8')));
    // M13.3 plan D1: the answer pipeline is the one caller of the gateway outside the platform; M13.5 adds the one reader of her statements
    expect(offenders.map((file) => path.relative(root, file))).toEqual([path.join('modules', 'ai-logging', 'ai-log-extractor.service.ts'), path.join('modules', 'ai-safety', 'ai-answer-pipeline.service.ts')]);
  });

  it('keeps AI out of readiness and the record read paths', () => {
    const readiness = readFileSync(path.join(root, 'modules/platform-health/readiness.service.ts'), 'utf8');
    expect(readiness).not.toMatch(/ai-platform|AiGateway|AiProvider/);
    const health = readFileSync(path.join(root, 'modules/platform-health/platform-health.module.ts'), 'utf8');
    expect(health).not.toMatch(/AiPlatformModule/);
  });

  it('leaves the Python intelligence service free of any language model', () => {
    const pyRoot = path.resolve(root, '../../intelligence/app');
    const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(path.join(dir, n)).isDirectory() ? (n === '__pycache__' ? [] : walk(path.join(dir, n))) : n.endsWith('.py') ? [path.join(dir, n)] : []));
    const hits = walk(pyRoot).filter((file) => /anthropic|openai|api\.anthropic\.com/i.test(readFileSync(file, 'utf8')));
    expect(hits).toEqual([]);
  });
});

describe('what the status route says to the browser', () => {
  it('is never cached', () => {
    const headers = Reflect.getMetadata('__headers__', Object.getOwnPropertyDescriptor(AiStatusController.prototype, 'status')!.value) as Array<{ name: string; value: string }>;
    expect(headers).toContainEqual({ name: 'Cache-Control', value: 'private, no-store' });
  });
});
