/**
 * The one door to a language model (M13.1, plan D1, D2). Everything else in FEMME talks to {@link AiGateway}, never to a provider, and
 * nothing outside this module may import a provider (a scan test fails otherwise, INT-042). Providers are swappable: this file says what
 * one must do and what it must declare about the terms it works under.
 */
export interface AiMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiRequest {
  /** A random id for this call. Never a user, account or record identifier. */
  requestId: string;
  system: string;
  messages: readonly AiMessage[];
  maxOutputTokens: number;
}

export interface AiCompletion {
  text: string;
  inputTokens: number;
  outputTokens: number;
  /** The model that answered, as the provider reports it (no content). */
  model: string;
}

/** What the provider keeps, declared in code so it is reviewed and never assumed (SEC-050, DAT-026). */
export interface ProviderTerms {
  /** ZERO: the provider keeps nothing after answering. PROVIDER_STORED: it keeps something, so deletion must be asked for. */
  retention: 'ZERO' | 'PROVIDER_STORED';
  /** Whether the provider's terms allow it to train on what it receives. The only accepted value is NEVER. */
  training: 'NEVER';
  /** Where it processes data; UNSPECIFIED until legal advice decides (DD-030). */
  region: string;
  /** Whether it may be used with data of real women. False for every provider until Gate G2 and legal review. */
  realData: false;
}

export type ProviderKey = 'disabled' | 'fake' | 'claude' | 'ollama';

export interface AiProvider {
  readonly key: ProviderKey;
  readonly terms: ProviderTerms;
  /** Tokens this model may use to think before its answer, on top of the answer's own limit. Paid for, so the spending cap counts them. */
  readonly thinkingTokens?: number;
  generate(request: AiRequest, signal: AbortSignal): Promise<AiCompletion>;
  /** Asks the provider to delete anything it kept for a request (DAT-026). Returns what happened. */
  deleteVendorData(requestId: string, signal: AbortSignal): Promise<'DELETED' | 'NOTHING_STORED'>;
}

/** Why an AI call did not happen. The messages are stable and carry no detail about the provider, a key or her content. */
export type AiFailureCode = 'AI_UNAVAILABLE' | 'AI_CONSENT_REQUIRED' | 'AI_PAYLOAD_REFUSED' | 'AI_TIMEOUT';

export class AiFailure extends Error {
  constructor(
    readonly code: AiFailureCode,
    readonly status: 403 | 422 | 503 | 504,
  ) {
    super(code);
    this.name = 'AiFailure';
  }
}
