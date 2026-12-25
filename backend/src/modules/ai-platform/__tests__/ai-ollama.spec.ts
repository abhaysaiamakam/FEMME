import { describe, expect, it } from 'vitest';
import { resolveProvider } from '../ai-config.js';
import { AiFailure } from '../ai-provider.js';
import { OllamaProvider, loopbackUrl, stripThinking } from '../providers/ollama.provider.js';

const request = { requestId: 'r1', system: 'SYSTEM', messages: [{ role: 'user' as const, content: 'hello' }], maxOutputTokens: 300 };
const reply = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });

describe('local model through Ollama', () => {
  it('is chosen only with a model and a local address, and never names anything it should not', () => {
    expect(resolveProvider({ FEMME_AI_PROVIDER: 'ollama' } as never).reason).toBe('OLLAMA_NOT_FULLY_CONFIGURED');
    expect(resolveProvider({ FEMME_AI_PROVIDER: 'ollama', FEMME_AI_MODEL: 'm' } as never).provider.key).toBe('ollama');
    expect(resolveProvider({ FEMME_AI_PROVIDER: 'ollama', FEMME_AI_MODEL: 'm', FEMME_OLLAMA_URL: 'http://example.com:11434' } as never).reason).toBe('OLLAMA_URL_NOT_LOCAL');
    expect(resolveProvider({ FEMME_AI_PROVIDER: 'ollama', FEMME_AI_MODEL: 'm', FEMME_OLLAMA_URL: 'https://127.0.0.1' } as never).reason).toBe('OLLAMA_URL_NOT_LOCAL');
    expect(resolveProvider({ NODE_ENV: 'production', FEMME_AI_PROVIDER: 'ollama', FEMME_AI_MODEL: 'm' } as never).reason).toBe('PRODUCTION_NOT_ALLOWED');
  });

  it('accepts only plain http to this machine, with no credentials in the address', () => {
    expect(loopbackUrl(undefined)).toBe('http://127.0.0.1:11434');
    expect(loopbackUrl('http://localhost:9999')).toBe('http://localhost:9999');
    expect(loopbackUrl('http://[::1]:11434')).toBe('http://[::1]:11434');
    for (const bad of ['http://10.0.0.5:11434', 'http://127.0.0.1.evil.com', 'http://user:pw@127.0.0.1', 'ftp://127.0.0.1', 'not a url', 'http://0.0.0.0:11434']) expect(loopbackUrl(bad)).toBeNull();
  });

  it('sends the system text, the messages, a roomy context and no thinking, and reads the answer and token counts', async () => {
    let sent: { url: string; body: Record<string, unknown> } | null = null;
    const fetcher = (async (url: string, init: RequestInit) => {
      sent = { url, body: JSON.parse(init.body as string) };
      return new Response(JSON.stringify({ message: { content: 'hi there' }, prompt_eval_count: 12, eval_count: 3, model: 'gemma4:12b' }));
    }) as unknown as typeof fetch;
    const out = await new OllamaProvider('http://127.0.0.1:11434', 'gemma4:12b', fetcher).generate(request, new AbortController().signal);
    expect(out).toEqual({ text: 'hi there', inputTokens: 12, outputTokens: 3, model: 'gemma4:12b' });
    expect(sent!.url).toBe('http://127.0.0.1:11434/api/chat');
    expect(sent!.body).toMatchObject({ model: 'gemma4:12b', stream: false, think: false });
    expect(sent!.body.messages).toEqual([{ role: 'system', content: 'SYSTEM' }, { role: 'user', content: 'hello' }]);
    expect((sent!.body.options as { num_ctx: number; num_predict: number }).num_ctx).toBeGreaterThanOrEqual(16384);
    expect((sent!.body.options as { num_predict: number }).num_predict).toBe(300);
  });

  it('removes a thinking block and fails closed on an error, an empty answer or a dead server', async () => {
    expect(stripThinking('<think>secret plan</think>\nThe answer.')).toBe('The answer.');
    expect(stripThinking('plain')).toBe('plain');
    const signal = new AbortController().signal;
    const make = (fetcher: typeof fetch) => new OllamaProvider('http://127.0.0.1:11434', 'm', fetcher);
    await expect(make(reply({ error: 'x' }, 500) as never).generate(request, signal)).rejects.toMatchObject({ code: 'AI_UNAVAILABLE', status: 503 });
    await expect(make(reply({ message: { content: '' } }) as never).generate(request, signal)).rejects.toBeInstanceOf(AiFailure);
    await expect(make(reply({ message: { content: '<think>only thoughts</think>' } }) as never).generate(request, signal)).rejects.toBeInstanceOf(AiFailure);
    await expect(make((async () => { throw new Error('ECONNREFUSED'); }) as never).generate(request, signal)).rejects.toMatchObject({ code: 'AI_UNAVAILABLE' });
    const aborted = new AbortController();
    aborted.abort();
    await expect(make((async () => { throw new Error('aborted'); }) as never).generate(request, aborted.signal)).rejects.toMatchObject({ code: 'AI_TIMEOUT', status: 504 });
  });

  it('declares terms that allow no training and no real data', async () => {
    const provider = new OllamaProvider('http://127.0.0.1:11434', 'm');
    expect(provider.terms).toMatchObject({ training: 'NEVER', realData: false, retention: 'ZERO' });
    expect(await provider.deleteVendorData()).toBe('NOTHING_STORED');
  });
});
