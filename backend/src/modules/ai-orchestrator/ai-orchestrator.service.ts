import { ForbiddenException, Injectable } from '@nestjs/common';

import { AiContextAssembler, type AiContext } from './ai-context.service.js';
import type { ScreenSummary } from './ai-safety-precheck.js';
import { AiTraceService, type AnswerOutcome } from './ai-trace.service.js';

export interface PreparedContext extends AiContext {
  /** The stored trace of this request. */
  traceId: string;
}

/**
 * The single entry for AI-mediated requests (M13.2 plan D2; INT-010, AI-026): it prepares what FEMME AI would be given for one question
 * and records, without the question or any record text, what it did. **It calls no model.** `actorId` is who asks and `subjectId` whose
 * records are asked about; today they must be the same woman, and the two are kept apart so that dependents, partners and clinicians
 * can later be added under their own permissions without changing this signature.
 */
@Injectable()
export class AiOrchestrator {
  constructor(
    private readonly assembler: AiContextAssembler,
    private readonly traces: AiTraceService,
  ) {}

  async prepare(actorId: string, subjectId: string, input: { question: string; conversationId?: string }, screen?: ScreenSummary): Promise<PreparedContext> {
    // someone else's records need a permission this milestone does not yet build: refuse, never fall back to her own
    if (actorId !== subjectId) throw new ForbiddenException('FEMME AI can use only your own records');
    const started = Date.now();
    const context = await this.assembler.assemble(subjectId, input, screen);
    const trace = await this.traces.record(subjectId, context, input.conversationId ?? null, Date.now() - started);
    return { ...context, traceId: trace.id };
  }

  /** What is recorded about one of her answers (see the trace service). */
  traceSummary(subjectId: string, traceId: string) {
    return this.traces.summary(subjectId, traceId);
  }

  /** Adds what the safety pipeline did to the trace of this request (M13.3): counts and codes, never text. Only her own trace. */
  recordOutcome(subjectId: string, traceId: string, outcome: AnswerOutcome): Promise<void> {
    return this.traces.recordOutcome(subjectId, traceId, outcome);
  }
}
