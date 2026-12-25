import { AiFailure, type AiCompletion, type AiProvider, type AiRequest, type ProviderTerms } from '../ai-provider.js';

const ENDPOINT = 'https://api.anthropic.com/v1/messages';
const VERSION = '2023-06-01';
/** Models that think before they answer unless told otherwise; what they think counts toward `max_tokens`, so an answer's own limit would cut it off. */
const THINKS = /^claude-(?:fable|mythos|(?:opus|sonnet|haiku)-5)/;
const THINKING_TOKENS = 4000;

/**
 * The Claude API through its public HTTP interface, no SDK. The key and model come from configuration (never from code, never logged,
 * never in an error). The terms below are what FEMME **requires** of the account it is used with (zero retention, no training); they are
 * a declaration to be checked against the signed agreement, which is a legal step still open (DD-030), not a statement that it has been.
 */
export class ClaudeProvider implements AiProvider {
  readonly key = 'claude' as const;
  readonly terms: ProviderTerms = { retention: 'ZERO', training: 'NEVER', region: 'UNSPECIFIED', realData: false };

  readonly thinkingTokens: number;

  // ES private fields: the key never appears if this object is logged or serialised
  readonly #apiKey: string;
  readonly #model: string;
  readonly #fetcher: typeof fetch;

  constructor(apiKey: string, model: string, fetcher: typeof fetch = fetch) {
    this.#apiKey = apiKey;
    this.#model = model;
    this.thinkingTokens = THINKS.test(model) ? THINKING_TOKENS : 0;
    this.#fetcher = fetcher;
  }

  async generate(request: AiRequest, signal: AbortSignal): Promise<AiCompletion> {
    let response: Response;
    try {
      response = await this.#fetcher(ENDPOINT, {
        method: 'POST',
        redirect: 'error',
        signal,
        headers: { 'content-type': 'application/json', 'x-api-key': this.#apiKey, 'anthropic-version': VERSION },
        body: JSON.stringify({ model: this.#model, max_tokens: request.maxOutputTokens + this.thinkingTokens, system: request.system, messages: request.messages }),
      });
    } catch (error) {
      if (signal.aborted) throw new AiFailure('AI_TIMEOUT', 504);
      void error;
      throw new AiFailure('AI_UNAVAILABLE', 503);
    }
    if (!response.ok) throw new AiFailure('AI_UNAVAILABLE', 503);
    const body = (await response.json().catch(() => null)) as { content?: Array<{ type?: string; text?: string }>; usage?: { input_tokens?: number; output_tokens?: number }; model?: string } | null;
    const text = body?.content?.filter((part) => part.type === 'text' && typeof part.text === 'string').map((part) => part.text).join('') ?? '';
    if (!body || text === '') throw new AiFailure('AI_UNAVAILABLE', 503);
    return { text, inputTokens: body.usage?.input_tokens ?? 0, outputTokens: body.usage?.output_tokens ?? 0, model: typeof body.model === 'string' ? body.model : this.#model };
  }

  /** The messages API keeps nothing to delete under the required zero-retention terms. */
  async deleteVendorData(): Promise<'NOTHING_STORED'> {
    return 'NOTHING_STORED';
  }
}
