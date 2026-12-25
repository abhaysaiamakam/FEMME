import { AiFailure, type AiCompletion, type AiProvider, type AiRequest, type ProviderTerms } from '../ai-provider.js';

/** Where Ollama listens on the same machine. Only a loopback address is accepted (see {@link loopbackUrl}). */
export const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';

/** Room for FEMME's safety prompt, her records and the answer. Ollama's own default is smaller and would silently cut the prompt. */
const CONTEXT_TOKENS = 16384;

/** Returns the URL only when it is plain http to this machine, so health data can never be sent to another host by a setting. */
export function loopbackUrl(raw: string | undefined): string | null {
  const text = (raw ?? '').trim() === '' ? DEFAULT_OLLAMA_URL : (raw ?? '').trim();
  try {
    const url = new URL(text);
    if (url.protocol !== 'http:') return null;
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) return null;
    if (url.username !== '' || url.password !== '') return null;
    return `${url.protocol}//${url.host}`;
  } catch {
    return null;
  }
}

/**
 * A model running on this machine through Ollama: free, no key, nothing leaves the laptop. For development and demonstrations of made-up
 * data; it has not been safety-evaluated and, like every provider, is never for real women's data (realData false). Reasoning models
 * are asked not to "think" aloud, and any thinking block that still arrives is removed before the text is used.
 */
export class OllamaProvider implements AiProvider {
  readonly key = 'ollama' as const;
  readonly terms: ProviderTerms = { retention: 'ZERO', training: 'NEVER', region: 'LOCAL_MACHINE', realData: false };

  readonly #baseUrl: string;
  readonly #model: string;
  readonly #fetcher: typeof fetch;

  constructor(baseUrl: string, model: string, fetcher: typeof fetch = fetch) {
    this.#baseUrl = baseUrl;
    this.#model = model;
    this.#fetcher = fetcher;
  }

  async generate(request: AiRequest, signal: AbortSignal): Promise<AiCompletion> {
    let response: Response;
    try {
      response = await this.#fetcher(`${this.#baseUrl}/api/chat`, {
        method: 'POST',
        redirect: 'error',
        signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: this.#model,
          stream: false,
          think: false,
          messages: [{ role: 'system', content: request.system }, ...request.messages],
          options: { num_predict: request.maxOutputTokens, num_ctx: CONTEXT_TOKENS, temperature: 0.2 },
        }),
      });
    } catch (error) {
      if (signal.aborted) throw new AiFailure('AI_TIMEOUT', 504);
      void error;
      throw new AiFailure('AI_UNAVAILABLE', 503);
    }
    if (!response.ok) throw new AiFailure('AI_UNAVAILABLE', 503);
    const body = (await response.json().catch(() => null)) as { message?: { content?: string }; prompt_eval_count?: number; eval_count?: number; model?: string } | null;
    const text = stripThinking(typeof body?.message?.content === 'string' ? body.message.content : '');
    if (!body || text === '') throw new AiFailure('AI_UNAVAILABLE', 503);
    return { text, inputTokens: body.prompt_eval_count ?? 0, outputTokens: body.eval_count ?? 0, model: typeof body.model === 'string' ? body.model : this.#model };
  }

  /** Nothing is kept by the local model after it answers. */
  async deleteVendorData(): Promise<'NOTHING_STORED'> {
    return 'NOTHING_STORED';
  }
}

/** Removes a leading <think>…</think> block some reasoning models emit. */
export function stripThinking(text: string): string {
  return text.replace(/^\s*<think>[\s\S]*?<\/think>/i, '').trim();
}
