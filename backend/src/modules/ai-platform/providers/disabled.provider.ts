import { AiFailure, type AiProvider, type ProviderTerms } from '../ai-provider.js';

/** The default: no model is reachable. Every call is refused as unavailable, and nothing else in FEMME is affected. */
export class DisabledProvider implements AiProvider {
  readonly key = 'disabled' as const;
  readonly terms: ProviderTerms = { retention: 'ZERO', training: 'NEVER', region: 'NONE', realData: false };

  async generate(): Promise<never> {
    throw new AiFailure('AI_UNAVAILABLE', 503);
  }

  async deleteVendorData(): Promise<'NOTHING_STORED'> {
    return 'NOTHING_STORED';
  }
}
