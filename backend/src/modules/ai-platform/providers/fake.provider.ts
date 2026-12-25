import { AiFailure, type AiCompletion, type AiProvider, type AiRequest, type ProviderTerms } from '../ai-provider.js';

/**
 * A deterministic stand-in for tests and for running without a key. It answers with a fixed sentence about nothing, keeps what it
 * received so tests can look for identifiers that should not have arrived, and can be made to fail, stall or keep data.
 */
export class FakeProvider implements AiProvider {
  readonly key = 'fake' as const;
  readonly terms: ProviderTerms;
  readonly received: AiRequest[] = [];
  readonly deletions: string[] = [];
  /** Set to make the next calls fail (for the breaker and degradation tests). */
  failWith: 'error' | 'stall' | null = null;
  /** How many deletion requests fail before one succeeds (for the retry tests). */
  deleteFailures = 0;
  private readonly kept = new Set<string>();

  constructor(retention: ProviderTerms['retention'] = 'ZERO') {
    this.terms = { retention, training: 'NEVER', region: 'FAKE', realData: false };
  }

  async generate(request: AiRequest, signal: AbortSignal): Promise<AiCompletion> {
    this.received.push(structuredClone(request));
    if (this.failWith === 'error') throw new AiFailure('AI_UNAVAILABLE', 503);
    if (this.failWith === 'stall') {
      await new Promise<void>((_resolve, reject) => signal.addEventListener('abort', () => reject(new AiFailure('AI_TIMEOUT', 504)), { once: true }));
    }
    if (this.terms.retention === 'PROVIDER_STORED') this.kept.add(request.requestId);
    return { text: 'This is a fixed test reply.', inputTokens: Math.ceil(request.messages.reduce((n, m) => n + m.content.length, 0) / 4), outputTokens: 7, model: 'fake-1' };
  }

  async deleteVendorData(requestId: string): Promise<'DELETED' | 'NOTHING_STORED'> {
    if (this.deleteFailures > 0) {
      this.deleteFailures -= 1;
      throw new AiFailure('AI_UNAVAILABLE', 503);
    }
    this.deletions.push(requestId);
    return this.kept.delete(requestId) ? 'DELETED' : 'NOTHING_STORED';
  }
}
