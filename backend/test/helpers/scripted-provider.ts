import { AiFailure, type AiCompletion, type AiProvider, type AiRequest, type ProviderTerms } from '../../src/modules/ai-platform/ai-provider.js';

/**
 * A stand-in for a language model that **behaves as the test says**, including badly (M13.3 plan D10). It reads the request it is given
 * (so a script can cite the tokens of that very request), keeps it, and answers with whatever the script returns. It holds no model.
 */
export class ScriptedProvider implements AiProvider {
  readonly key = 'fake' as const;
  readonly terms: ProviderTerms = { retention: 'ZERO', training: 'NEVER', region: 'SCRIPTED', realData: false };
  readonly received: AiRequest[] = [];
  /** What the next calls answer with; may throw an AiFailure. */
  script: (request: AiRequest) => string = () => '{"statements":[]}';
  /** Makes each call take this long, so that two questions can be in flight at once. */
  delayMs = 0;

  async generate(request: AiRequest): Promise<AiCompletion> {
    this.received.push(structuredClone(request));
    if (this.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    const text = this.script(request);
    return { text, inputTokens: 10, outputTokens: 10, model: 'scripted-1' };
  }

  async deleteVendorData(): Promise<'NOTHING_STORED'> {
    return 'NOTHING_STORED';
  }

  /** The tokens of the facts of this request, as the prompt listed them. */
  static tokens(request: AiRequest): string[] {
    return [...request.messages[0].content.matchAll(/^\[(R\d+)\]/gm)].map((match) => match[1]);
  }

  static fail(code: 'AI_UNAVAILABLE' | 'AI_TIMEOUT' | 'AI_PAYLOAD_REFUSED' = 'AI_UNAVAILABLE'): never {
    throw new AiFailure(code, code === 'AI_TIMEOUT' ? 504 : code === 'AI_PAYLOAD_REFUSED' ? 422 : 503);
  }
}
