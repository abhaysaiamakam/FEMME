import { UnrecoverableError } from 'bullmq';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_CLIENT_OPTIONS, IntelligenceClient, IntelligenceUnavailableError, sha256 } from '../intelligence-client.js';

const call = { path: '/internal/v1/reproductive/analyses', body: Buffer.from('{"a":1}') };
const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' }, ...init });

describe('intelligence client (M7.2)', () => {
  const originalUrl = process.env.FEMME_INTELLIGENCE_URL;
  const originalToken = process.env.FEMME_INTELLIGENCE_TOKEN;
  beforeEach(() => {
    process.env.FEMME_INTELLIGENCE_URL = 'http://127.0.0.1:8010';
    process.env.FEMME_INTELLIGENCE_TOKEN = 'client-test-token';
  });
  afterEach(() => {
    process.env.FEMME_INTELLIGENCE_URL = originalUrl;
    process.env.FEMME_INTELLIGENCE_TOKEN = originalToken;
  });

  const make = (fetcher: ReturnType<typeof vi.fn>, options = {}) => {
    const pauses: number[] = [];
    let now = 0;
    const client = new IntelligenceClient({ ...DEFAULT_CLIENT_OPTIONS, ...options }, async (ms) => void pauses.push(ms), fetcher as unknown as typeof fetch, () => now);
    return { client, pauses, advance: (ms: number) => (now += ms) };
  };

  it('posts the exact bytes with the token and media type, and returns the parsed answer', async () => {
    const fetcher = vi.fn(async () => json({ ok: true }));
    const { client } = make(fetcher);
    await expect(client.postJson(call)).resolves.toEqual({ ok: true });
    const [url, init] = fetcher.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.toString()).toBe('http://127.0.0.1:8010/internal/v1/reproductive/analyses');
    expect(init.method).toBe('POST');
    expect(init.redirect).toBe('error');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json', 'X-Femme-Service-Token': 'client-test-token' });
    expect(Buffer.from(init.body as Uint8Array).equals(call.body)).toBe(true);
    expect(sha256(call.body)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('retries only what may succeed on a retry, with the planned back-off, and then succeeds', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(json({ ok: 3 }));
    const { client, pauses } = make(fetcher);
    await expect(client.postJson(call)).resolves.toEqual({ ok: 3 });
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(pauses).toEqual([250, 1_000]);
  });

  it.each([429, 500, 502, 503, 504])('treats %i as unavailable and gives up after the attempts', async (status) => {
    const fetcher = vi.fn(async () => new Response('', { status }));
    const { client } = make(fetcher);
    await expect(client.postJson(call)).rejects.toBeInstanceOf(IntelligenceUnavailableError);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it.each([400, 401, 403, 404, 413, 415, 422])('never retries a %i: the request is wrong, not the service', async (status) => {
    const fetcher = vi.fn(async () => new Response('{"detail":"x"}', { status }));
    const { client } = make(fetcher);
    await expect(client.postJson(call)).rejects.toBeInstanceOf(UnrecoverableError);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('opens the circuit after repeated failures and then fails at once without calling the service', async () => {
    const fetcher = vi.fn(async () => new Response('', { status: 503 }));
    const { client, advance } = make(fetcher, { attempts: 1, breakerThreshold: 3, breakerOpenMs: 10_000 });
    for (const _ of [1, 2, 3]) await expect(client.postJson(call)).rejects.toThrow(/503/);
    expect(client.circuit).toBe('OPEN');
    await expect(client.postJson(call)).rejects.toThrow(/CIRCUIT_OPEN/);
    expect(fetcher).toHaveBeenCalledTimes(3);
    advance(10_000);
    fetcher.mockResolvedValueOnce(json({ ok: 1 }));
    await expect(client.postJson(call)).resolves.toEqual({ ok: 1 });
    expect(client.circuit).toBe('CLOSED');
  });

  it('a 4xx from a healthy service does not count against the circuit', async () => {
    const fetcher = vi.fn(async () => new Response('{}', { status: 422 }));
    const { client } = make(fetcher, { attempts: 1, breakerThreshold: 2 });
    for (const _ of [1, 2, 3, 4]) await expect(client.postJson(call)).rejects.toBeInstanceOf(UnrecoverableError);
    expect(client.circuit).toBe('CLOSED');
  });

  it('refuses a response that is not JSON, is too large, or is not an object body it can parse', async () => {
    const { client } = make(vi.fn(async () => new Response('hello', { status: 200, headers: { 'Content-Type': 'text/plain' } })));
    await expect(client.postJson(call)).rejects.toThrow('INTELLIGENCE_RESPONSE_NOT_JSON');
    const big = make(vi.fn(async () => new Response('x'.repeat(2_000), { status: 200, headers: { 'Content-Type': 'application/json' } })), { maxResponseBytes: 1_000 });
    await expect(big.client.postJson(call)).rejects.toThrow('INTELLIGENCE_RESPONSE_TOO_LARGE');
    const broken = make(vi.fn(async () => new Response('{not json', { status: 200, headers: { 'Content-Type': 'application/json' } })));
    await expect(broken.client.postJson(call)).rejects.toThrow('INTELLIGENCE_RESPONSE_NOT_JSON');
  });

  it('enforces the response limit on the bytes actually read, not only on the header', async () => {
    const stream = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(600)); controller.enqueue(new Uint8Array(600)); controller.close(); } });
    const { client } = make(vi.fn(async () => new Response(stream, { status: 200, headers: { 'Content-Type': 'application/json' } })), { maxResponseBytes: 1_000 });
    await expect(client.postJson(call)).rejects.toThrow('INTELLIGENCE_RESPONSE_TOO_LARGE');
  });

  it('needs its configuration, and refuses a URL that carries credentials, a query or a non-HTTP scheme', async () => {
    const { client } = make(vi.fn());
    for (const bad of ['ftp://host', 'http://user:pw@host', 'http://host/?x=1', 'http://host/#f', 'not a url']) {
      process.env.FEMME_INTELLIGENCE_URL = bad;
      await expect(client.postJson(call)).rejects.toThrow('INTELLIGENCE_SERVICE_URL_INVALID');
    }
    delete process.env.FEMME_INTELLIGENCE_URL;
    await expect(client.postJson(call)).rejects.toThrow('INTELLIGENCE_SERVICE_CONFIGURATION_MISSING');
    process.env.FEMME_INTELLIGENCE_URL = 'http://127.0.0.1:8010';
    delete process.env.FEMME_INTELLIGENCE_TOKEN;
    await expect(client.postJson(call)).rejects.toThrow('INTELLIGENCE_SERVICE_CONFIGURATION_MISSING');
  });

  it('times a call out and counts it as unavailable', async () => {
    const fetcher = vi.fn(async (_url: URL, init: RequestInit) => {
      expect(init.signal).toBeInstanceOf(AbortSignal);
      throw new DOMException('timed out', 'TimeoutError');
    });
    const { client } = make(fetcher, { attempts: 2 });
    await expect(client.postJson(call)).rejects.toThrow(/NETWORK/);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
