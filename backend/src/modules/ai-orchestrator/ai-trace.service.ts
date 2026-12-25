import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, type Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import type { AiContext } from './ai-context.service.js';

/** What the safety pipeline did for one request (M13.3 plan D9): codes and counts only. */
export interface AnswerOutcome {
  screenState: 'MATCHED' | 'NOT_ASSESSED';
  screenLevel: string | null;
  screenReasons: string[];
  matchedRules: string[];
  guidanceShown: number;
  guidanceMissing: number;
  answerSource: 'MODEL' | 'FALLBACK' | 'FIXED';
  fallbackReason: string | null;
  guardReasons: string[];
  citedCount: number;
  /** The tokens of the records the answer cited (R1, R2 ...): never text. */
  cited: string[];
  /** Keys of the reviewed content the answer showed. */
  education: string[];
  promptVersion: string | null;
  modelMs: number | null;
}

/**
 * Records what the orchestrator did for one request (M13.2 plan D12, D14): the trace, and one audit event of counts. **Neither holds the
 * question or the text of any record**: the steps with counts and timings, the kinds used and left out, the facts by reference (token,
 * table and identifier), the finding and layer drops, the coverage, the rule versions. Owner only, kept by her retention choice,
 * removed with her conversation and her account.
 */
@Injectable()
export class AiTraceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audits: AuditService,
  ) {}

  async record(userId: string, context: AiContext, conversationId: string | null, totalMs: number): Promise<{ id: string }> {
    const rules = [...new Set(context.facts.flatMap((fact) => fact.rules ?? []))].sort();
    const partial = context.steps.some((step) => step.outcome === 'PARTIAL' || step.outcome === 'FAILED');
    return this.prisma.$transaction(async (tx) => {
      // a conversation that is not hers is not tied to the trace
      const owned = conversationId ? await tx.aiConversation.findFirst({ where: { id: conversationId, userId }, select: { id: true } }) : null;
      const row = await tx.aiTrace.create({
        data: {
          userId,
          conversationId: owned?.id ?? null,
          requestId: context.requestId,
          intent: context.needs.intent,
          totalMs: Math.max(0, Math.round(totalMs)),
          needs: context.needs.categories,
          used: context.categories.used,
          leftOut: context.categories.leftOut as unknown as Prisma.InputJsonValue,
          steps: context.steps as unknown as Prisma.InputJsonValue,
          factRefs: context.facts.map((fact) => ({ token: fact.token, origin: fact.origin, table: fact.ref.table, id: fact.ref.id })) as unknown as Prisma.InputJsonValue,
          findingsDropped: context.findingsDropped as unknown as Prisma.InputJsonValue,
          layersDropped: context.layersDropped as unknown as Prisma.InputJsonValue,
          coverage: context.coverage.map(({ category, state, reason, records, lastRecordedOn, awaitingConfirmation, droppedFacts }) => ({ category, state, reason: reason ?? null, records, lastRecordedOn, awaitingConfirmation, droppedFacts })) as unknown as Prisma.InputJsonValue,
          rules,
        },
        select: { id: true },
      });
      await this.audits.record(
        {
          subjectId: userId,
          actorId: userId,
          action: AuditAction.READ,
          resourceType: 'AI_RETRIEVAL',
          resourceId: row.id,
          metadata: { intent: context.needs.intent, used: context.categories.used.length, leftOut: context.categories.leftOut.length, facts: context.facts.length, outcome: partial ? 'PARTIAL' : 'OK' },
        },
        tx,
      );
      return row;
    });
  }

  /** Adds the pipeline's outcome to the trace and one audit event of counts. A trace that is not hers is never touched. */
  async recordOutcome(userId: string, traceId: string, outcome: AnswerOutcome): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.aiTrace.updateMany({
        where: { id: traceId, userId },
        data: {
          screenState: outcome.screenState,
          screenLevel: outcome.screenLevel,
          screenReasons: outcome.screenReasons,
          matchedRules: outcome.matchedRules,
          guidanceShown: outcome.guidanceShown,
          guidanceMissing: outcome.guidanceMissing,
          answerSource: outcome.answerSource,
          fallbackReason: outcome.fallbackReason,
          guardReasons: outcome.guardReasons,
          citedCount: outcome.citedCount,
          cited: outcome.cited,
          education: outcome.education,
          promptVersion: outcome.promptVersion,
          modelMs: outcome.modelMs === null ? null : Math.max(0, Math.round(outcome.modelMs)),
        },
      });
      if (updated.count === 0) return;
      await this.audits.record(
        {
          subjectId: userId,
          actorId: userId,
          action: AuditAction.READ,
          resourceType: 'AI_ANSWER',
          resourceId: traceId,
          metadata: {
            source: outcome.answerSource,
            fallbackReason: outcome.fallbackReason,
            screen: outcome.screenState,
            level: outcome.screenLevel,
            matched: outcome.matchedRules.length,
            guardRejections: outcome.guardReasons.length,
            cited: outcome.citedCount,
          },
        },
        tx,
      );
    });
  }

  /** What is recorded about one of her answers, for a retried question (M13.4 D5): the records and content it cited, by reference, and the coverage. Her own trace only. */
  async summary(userId: string, traceId: string) {
    // read through a transaction like every other access to this table, so the orchestrator's direct-table scan stays exact
    return this.prisma.$transaction((tx) => tx.aiTrace.findFirst({ where: { id: traceId, userId }, select: { factRefs: true, cited: true, education: true, coverage: true, leftOut: true, screenState: true, screenLevel: true, fallbackReason: true } }));
  }
}
