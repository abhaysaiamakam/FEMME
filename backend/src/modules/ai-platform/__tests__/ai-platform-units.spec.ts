import { describe, expect, it, vi } from 'vitest';

import { resolveProvider } from '../ai-config.js';
import { AiFailure, type AiRequest } from '../ai-provider.js';
import { evaluateAlerts, AiMetrics } from '../ai-metrics.service.js';
import { CircuitBreaker } from '../circuit-breaker.js';
import { minimise } from '../payload-minimiser.js';
import { ClaudeProvider } from '../providers/claude.provider.js';
import { DisabledProvider } from '../providers/disabled.provider.js';
import { FakeProvider } from '../providers/fake.provider.js';

const request = (content: string, system = 'Be kind.'): AiRequest => ({ requestId: 'r1', system, messages: [{ role: 'user', content }], maxOutputTokens: 100 });

describe('choosing the provider (M13.1, D1, D12)', () => {
  it('is disabled unless configured, and for anything unknown', () => {
    for (const env of [{}, { FEMME_AI_PROVIDER: '' }, { FEMME_AI_PROVIDER: 'disabled' }, { FEMME_AI_PROVIDER: 'gpt-something' }]) {
      expect(resolveProvider(env as never).provider).toBeInstanceOf(DisabledProvider);
    }
  });
  it('needs both a key and a model for Claude, and never names the key', () => {
    expect(resolveProvider({ FEMME_AI_PROVIDER: 'claude', FEMME_AI_API_KEY: 'k' } as never).reason).toBe('CLAUDE_NOT_FULLY_CONFIGURED');
    expect(resolveProvider({ FEMME_AI_PROVIDER: 'claude', FEMME_AI_MODEL: 'm' } as never).provider.key).toBe('disabled');
    const ok = resolveProvider({ FEMME_AI_PROVIDER: 'claude', FEMME_AI_API_KEY: 'k', FEMME_AI_MODEL: 'm' } as never);
    expect(ok.provider.key).toBe('claude');
    expect(JSON.stringify(ok)).not.toContain('"k"');
  });
  it('runs nothing in production unless explicitly allowed, and never the fake', () => {
    const env = { NODE_ENV: 'production', FEMME_AI_PROVIDER: 'claude', FEMME_AI_API_KEY: 'k', FEMME_AI_MODEL: 'm' };
    expect(resolveProvider(env as never).reason).toBe('PRODUCTION_NOT_ALLOWED');
    expect(resolveProvider({ ...env, FEMME_AI_ALLOW_PRODUCTION: 'yes' } as never).provider.key).toBe('claude');
    expect(resolveProvider({ NODE_ENV: 'production', FEMME_AI_PROVIDER: 'fake', FEMME_AI_ALLOW_PRODUCTION: 'yes' } as never).reason).toBe('FAKE_NOT_ALLOWED_IN_PRODUCTION');
    expect(resolveProvider({ FEMME_AI_PROVIDER: 'fake' } as never).provider.key).toBe('fake');
  });
  it('declares terms that allow no training and no real data', () => {
    for (const provider of [new DisabledProvider(), new FakeProvider(), new ClaudeProvider('k', 'm')]) {
      expect(provider.terms.training).toBe('NEVER');
      expect(provider.terms.realData).toBe(false);
    }
  });
});

describe('the circuit breaker', () => {
  it('opens after repeated failures, waits, lets one call probe, and closes on success', () => {
    let now = 0;
    const breaker = new CircuitBreaker(3, 1000, () => now);
    for (let i = 0; i < 2; i += 1) breaker.failure();
    expect(breaker.allow()).toBe(true);
    breaker.failure();
    expect(breaker.state).toBe('OPEN');
    expect(breaker.allow()).toBe(false);
    now = 999;
    expect(breaker.allow()).toBe(false);
    now = 1000;
    expect(breaker.allow()).toBe(true);
    expect(breaker.allow()).toBe(false); // only one probe at a time
    breaker.failure();
    expect(breaker.state).toBe('OPEN');
    now = 2000;
    expect(breaker.allow()).toBe(true);
    breaker.success();
    expect(breaker.state).toBe('CLOSED');
    expect(breaker.allow()).toBe(true);
  });
  it('is not opened by failures that a success interrupts', () => {
    const breaker = new CircuitBreaker(3, 1000, () => 0);
    breaker.failure();
    breaker.failure();
    breaker.success();
    breaker.failure();
    breaker.failure();
    expect(breaker.state).toBe('CLOSED');
  });
});

describe('minimising what is sent (D6, SEC-051)', () => {
  it('replaces addresses, numbers, links, ids and everything the caller says is hers', () => {
    const text = 'I am Priya Sharma (priya.sharma@example.com), call +91 98765 43210 or 98765-43210. Aadhaar 1234 5678 9012. See https://example.com/x?token=abc. Account cmxskxwf70005orrokn7fsx7p and 3f2b8c1e-1111-4222-8333-444455556666. PRIYA SHARMA again.';
    const { request: out, redactions } = minimise(request(text, 'You are talking to Priya Sharma.'), ['Priya Sharma', 'priya.sharma@example.com']);
    const sent = [out.system, ...out.messages.map((m) => m.content)].join(' ');
    for (const planted of ['Priya', 'Sharma', 'priya.sharma', '98765', '1234 5678', 'example.com', 'token=abc', 'cmxskxwf7', '3f2b8c1e']) expect(sent.toLowerCase()).not.toContain(planted.toLowerCase());
    expect(redactions).toBeGreaterThanOrEqual(8);
  });
  it('leaves ordinary health wording and small numbers alone', () => {
    const text = 'My cycle is 28 days, I took 500 mg on day 3 and slept 6.5 hours; BP was 120/80.';
    expect(minimise(request(text)).request.messages[0].content).toBe(text);
  });
  it('does not change the request id or the token limit', () => {
    const out = minimise(request('hello'), ['x']);
    expect(out.request.requestId).toBe('r1');
    expect(out.request.maxOutputTokens).toBe(100);
  });
});

describe('the Claude adapter', () => {
  const planted = ['made', 'up', 'value', '123'].join('-');
  const reply = (body: unknown, ok = true) => vi.fn().mockResolvedValue({ ok, json: async () => body }) as unknown as typeof fetch;
  it('sends the key as a header only, never in the body, and reads text and usage', async () => {
    const fetcher = reply({ content: [{ type: 'text', text: 'Hello' }], usage: { input_tokens: 11, output_tokens: 4 }, model: 'm-1' });
    const provider = new ClaudeProvider(planted, 'm-1', fetcher);
    const out = await provider.generate(request('hi'), new AbortController().signal);
    expect(out).toEqual({ text: 'Hello', inputTokens: 11, outputTokens: 4, model: 'm-1' });
    const [url, init] = (fetcher as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit & { headers: Record<string, string> }];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(init.headers['x-api-key']).toBe(planted);
    const sentBody = init.body as string;
    expect(sentBody).not.toContain(planted);
    expect(init.redirect).toBe('error');
    expect(JSON.parse(sentBody)).toMatchObject({ model: 'm-1', max_tokens: 100, system: 'Be kind.' });
  });
  it('gives a model that thinks first the room for it, beyond the answer itself', async () => {
    for (const [model, room] of [['claude-haiku-5-5', 4000], ['claude-opus-5-6', 4000], ['claude-haiku-4-5', 0]] as const) {
      const fetcher = reply({ content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'Hello' }] });
      const provider = new ClaudeProvider(planted, model, fetcher);
      expect((await provider.generate(request('hi'), new AbortController().signal)).text).toBe('Hello');
      expect(provider.thinkingTokens).toBe(room);
      expect(JSON.parse(((fetcher as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, { body: string }])[1].body).max_tokens).toBe(100 + room);
    }
  });
  it('turns every failure into the same stable error that holds no key and no detail', async () => {
    for (const fetcher of [reply({}, false), reply({ content: [] }), vi.fn().mockRejectedValue(new Error(`boom ${planted}`)) as unknown as typeof fetch]) {
      const error = await new ClaudeProvider(planted, 'm', fetcher).generate(request('hi'), new AbortController().signal).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(AiFailure);
      expect(JSON.stringify(error) + String((error as Error).message)).not.toContain(planted);
      expect((error as AiFailure).code).toBe('AI_UNAVAILABLE');
    }
  });
  it('reports an aborted call as a timeout', async () => {
    const controller = new AbortController();
    controller.abort();
    const fetcher = vi.fn().mockRejectedValue(new Error('aborted')) as unknown as typeof fetch;
    const error = await new ClaudeProvider('k', 'm', fetcher).generate(request('hi'), controller.signal).catch((e: unknown) => e);
    expect((error as AiFailure).code).toBe('AI_TIMEOUT');
  });
});

describe('metrics and alert rules (AI-080, OPS-023)', () => {
  it('counts outcomes, tokens and latency, and holds no content', () => {
    const metrics = new AiMetrics();
    for (let i = 0; i < 20; i += 1) metrics.record('OK', 300, { inputTokens: 10, outputTokens: 5, redactions: 1 });
    metrics.record('UNAVAILABLE', 50);
    const snap = metrics.snapshot('CLOSED');
    expect(snap.calls.OK).toBe(20);
    expect(snap.calls.UNAVAILABLE).toBe(1);
    expect(snap.inputTokens).toBe(200);
    expect(snap.outputTokens).toBe(100);
    expect(snap.redactions).toBe(20);
    expect(snap.p95LatencyMs).toBe(500);
    // only numbers and the breaker's state: nothing that could carry content
    const flat = Object.values({ ...snap, calls: 0, latencyBucketsMs: 0, breaker: 0 });
    expect(flat.every((value) => value === null || typeof value === 'number')).toBe(true);
    expect(Object.values(snap.calls).concat(Object.values(snap.latencyBucketsMs)).every((value) => typeof value === 'number')).toBe(true);
    expect(['CLOSED', 'OPEN']).toContain(snap.breaker);
    expect(Object.keys(snap)).toHaveLength(7);
  });
  it('raises the three alerts when their conditions hold, and none when healthy', () => {
    const base = new AiMetrics();
    for (let i = 0; i < 30; i += 1) base.record('OK', 200, { inputTokens: 1, outputTokens: 1, redactions: 0 });
    expect(evaluateAlerts(base.snapshot('CLOSED'))).toEqual([]);
    expect(evaluateAlerts(base.snapshot('OPEN')).map((a) => a.rule)).toEqual(['BREAKER_OPEN']);
    const bad = new AiMetrics();
    for (let i = 0; i < 10; i += 1) bad.record('OK', 9000);
    for (let i = 0; i < 12; i += 1) bad.record('UNAVAILABLE', 9000);
    expect(evaluateAlerts(bad.snapshot('CLOSED')).map((a) => a.rule).sort()).toEqual(['AVAILABILITY_BELOW_95', 'P95_LATENCY_ABOVE_8S']);
    const few = new AiMetrics();
    for (let i = 0; i < 5; i += 1) few.record('UNAVAILABLE', 100);
    expect(evaluateAlerts(few.snapshot('CLOSED'))).toEqual([]); // too few calls to judge
  });
});
