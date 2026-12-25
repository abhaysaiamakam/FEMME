import { randomUUID } from 'node:crypto';

import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

import { AuditAction } from '../../generated/prisma/client.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ConsentService } from '../consent/consent.service.js';
import { CONSENT_PURPOSES } from '../consent/consent-purposes.js';
import { AiFailure, type AiCompletion, type AiProvider } from './ai-provider.js';
import type { AiBudget } from './ai-budget.js';
import { evaluateAlerts, AiMetrics, type AiOutcome } from './ai-metrics.service.js';
import { CircuitBreaker } from './circuit-breaker.js';
import { IdentifierSurvivedError, minimise } from './payload-minimiser.js';
import { noteVendorRequest } from './ai-vendor-requests.js';

export const AI_PROVIDER = Symbol('AI_PROVIDER');
export const AI_BREAKER = Symbol('AI_BREAKER');
export const AI_BUDGET = Symbol('AI_BUDGET');

const DEFAULT_TIMEOUT_MS = 20_000;

export interface GatewayRequest {
  system: string;
  messages: ReadonlyArray<{ role: 'user' | 'assistant'; content: string }>;
  maxOutputTokens: number;
  /** Everything that names her (display name, email, account id): removed from the text and checked once more before sending. */
  knownIdentifiers?: readonly string[];
  /** The conversation this belongs to, so a provider that keeps data can be asked to delete it when the conversation goes. */
  conversationId?: string;
}

/**
 * The only way FEMME reaches a model (M13.1). In order, for each call: her current AI consent (withdrawal stops it at once), the
 * circuit breaker, payload minimisation, the provider call with a timeout, then metrics and an audit event holding the outcome and
 * the token counts and **never the content** (AI-095). It is not part of readiness (INT-042): when it fails, only AI features fail.
 * No route reaches it yet except staff's connectivity check; the assistant arrives with M13.3 and M13.4 (plan D5).
 */
@Injectable()
export class AiGateway {
  private readonly logger = new Logger(AiGateway.name);

  constructor(
    @Inject(AI_PROVIDER) private readonly provider: AiProvider,
    @Inject(AI_BREAKER) private readonly breaker: CircuitBreaker,
    private readonly metrics: AiMetrics,
    private readonly consent: ConsentService,
    private readonly audit: AuditService,
    private readonly prisma: PrismaService,
    @Optional() @Inject(AI_BUDGET) private readonly budget: AiBudget | null = null,
  ) {}

  get available(): boolean {
    return this.provider.key !== 'disabled' && this.breaker.state === 'CLOSED';
  }

  get providerKey() {
    return this.provider.key;
  }

  get terms() {
    return this.provider.terms;
  }

  async hasConsent(userId: string): Promise<boolean> {
    const purpose = CONSENT_PURPOSES.AI_HEALTH_ASSISTANCE;
    return (await this.consent.checkConsent(userId, purpose.consentType, purpose.key)).authorized;
  }

  async complete(userId: string, input: GatewayRequest): Promise<AiCompletion & { requestId: string; redactions: number }> {
    if (!(await this.hasConsent(userId))) return this.refuse(userId, 'CONSENT_REFUSED', new AiFailure('AI_CONSENT_REQUIRED', 403));
    return this.call(userId, input);
  }

  /** Staff's check that the provider answers. A fixed harmless prompt, no woman's data, no consent involved. */
  async connectivityCheck(): Promise<{ ok: boolean; latencyMs: number | null; provider: string }> {
    try {
      const done = await this.call(null, { system: 'Answer with the single word ok.', messages: [{ role: 'user', content: 'ping' }], maxOutputTokens: 8 });
      void done;
      return { ok: true, latencyMs: this.lastLatency, provider: this.provider.key };
    } catch {
      return { ok: false, latencyMs: this.lastLatency, provider: this.provider.key };
    }
  }

  snapshot() {
    const snap = this.metrics.snapshot(this.breaker.state);
    return { provider: this.provider.key, terms: this.provider.terms, ...snap, budget: this.budget?.snapshot() ?? null, alerts: evaluateAlerts(snap) };
  }

  /** Asks the provider to delete what it kept for a request, and logs it (DAT-026). */
  async deleteVendorData(userId: string | null, requestId: string): Promise<'DELETED' | 'NOTHING_STORED'> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs());
    try {
      const result = await this.provider.deleteVendorData(requestId, controller.signal);
      await this.audit.record({ subjectId: userId, actorId: userId, action: AuditAction.DELETE, resourceType: 'AI_VENDOR_DELETION', resourceId: null, metadata: { provider: this.provider.key, result } });
      return result;
    } finally {
      clearTimeout(timer);
    }
  }

  // ----

  private lastLatency: number | null = null;

  private timeoutMs(): number {
    const configured = Number(process.env.FEMME_AI_TIMEOUT_MS);
    return Number.isFinite(configured) && configured >= 100 && configured <= 120_000 ? configured : DEFAULT_TIMEOUT_MS;
  }

  private async call(userId: string | null, input: GatewayRequest) {
    if (!this.breaker.allow()) return this.refuse(userId, 'BREAKER_OPEN', new AiFailure('AI_UNAVAILABLE', 503));
    const requestId = randomUUID();
    let minimised;
    try {
      minimised = minimise({ requestId, system: input.system, messages: input.messages, maxOutputTokens: input.maxOutputTokens }, input.knownIdentifiers ?? []);
    } catch (error) {
      if (error instanceof IdentifierSurvivedError) return this.refuse(userId, 'PAYLOAD_REFUSED', new AiFailure('AI_PAYLOAD_REFUSED', 422));
      throw error;
    }
    // a provider that keeps what it receives: the pointer is written first, so deletion can be asked for even if this call fails
    if (userId !== null && this.provider.terms.retention === 'PROVIDER_STORED') {
      const owned = input.conversationId ? await this.prisma.aiConversation.findFirst({ where: { id: input.conversationId, userId }, select: { id: true } }) : null;
      await noteVendorRequest(this.prisma, { userId, conversationId: owned?.id ?? null, requestId, provider: this.provider.key });
    }
    // the spending cap: set the worst case aside before sending; a refusal falls back to her plain records and never trips the breaker
    const promptCharacters = minimised.request.system.length + minimised.request.messages.reduce((n, m) => n + m.content.length, 0);
    const settle = this.budget ? this.budget.reserve(promptCharacters, minimised.request.maxOutputTokens + (this.provider.thinkingTokens ?? 0)) : () => undefined;
    if (settle === null) return this.refuse(userId, 'BUDGET_REFUSED', new AiFailure('AI_UNAVAILABLE', 503));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs());
    const started = Date.now();
    try {
      const completion = await this.provider.generate(minimised.request, controller.signal);
      settle({ inputTokens: completion.inputTokens, outputTokens: completion.outputTokens });
      const latency = Date.now() - started;
      this.lastLatency = latency;
      this.breaker.success();
      this.metrics.record('OK', latency, { inputTokens: completion.inputTokens, outputTokens: completion.outputTokens, redactions: minimised.redactions });
      await this.record(userId, 'OK', { latencyMs: latency, inputTokens: completion.inputTokens, outputTokens: completion.outputTokens, redactions: minimised.redactions });
      return { ...completion, requestId, redactions: minimised.redactions };
    } catch (error) {
      const latency = Date.now() - started;
      this.lastLatency = latency;
      this.breaker.failure();
      const failure = error instanceof AiFailure ? error : new AiFailure('AI_UNAVAILABLE', 503);
      const outcome: AiOutcome = failure.code === 'AI_TIMEOUT' || controller.signal.aborted ? 'TIMEOUT' : 'UNAVAILABLE';
      // a call that timed out was sent and may still be billed for its prompt: count that much; other failures were refused before any work
      settle(outcome === 'TIMEOUT' ? { inputTokens: Math.ceil(promptCharacters / 2), outputTokens: 0 } : undefined);
      this.metrics.record(outcome, latency);
      await this.record(userId, outcome, { latencyMs: latency });
      throw outcome === 'TIMEOUT' ? new AiFailure('AI_TIMEOUT', 504) : failure;
    } finally {
      clearTimeout(timer);
    }
  }

  private async refuse(userId: string | null, outcome: AiOutcome, failure: AiFailure): Promise<never> {
    this.metrics.record(outcome, null);
    await this.record(userId, outcome, {});
    throw failure;
  }

  /** The act and its numbers: never the prompt, the answer, a name or an identifier. */
  private async record(userId: string | null, outcome: AiOutcome, numbers: { latencyMs?: number; inputTokens?: number; outputTokens?: number; redactions?: number }) {
    this.logger.log({ msg: 'ai call', provider: this.provider.key, outcome, ...numbers });
    await this.audit.record({
      subjectId: userId,
      actorId: userId,
      action: AuditAction.READ,
      resourceType: userId === null ? 'AI_CONNECTIVITY_CHECK' : 'AI_PROVIDER_CALL',
      resourceId: null,
      metadata: { provider: this.provider.key, outcome, ...numbers },
    });
  }
}
