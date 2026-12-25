import { Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, type AiFeedbackRating } from '../../generated/prisma/client.js';
import { AiConversationsService } from '../ai-platform/ai-conversations.service.js';
import { AuditService } from '../audit/audit.service.js';

export const FEEDBACK_RATINGS = ['HELPFUL', 'NOT_HELPFUL', 'UNSAFE', 'WRONG_RECORD', 'OTHER'] as const satisfies readonly AiFeedbackRating[];

/**
 * What she says about an answer (M13.4 D14): one code per answer, no free text. Only an answer of hers can be rated, and she may change her
 * mind. The audit trail records that feedback was given and which code, never more. Staff see counts and, for an answer she called unsafe or
 * about the wrong record, its id and when: never the question, the answer or her.
 */
@Injectable()
export class AiFeedbackService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audits: AuditService,
    private readonly conversations: AiConversationsService,
  ) {}

  async give(userId: string, messageId: string, rating: AiFeedbackRating): Promise<{ messageId: string; rating: AiFeedbackRating }> {
    if (!(await this.conversations.ownsAnswer(userId, messageId))) throw new NotFoundException('Answer not found');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.aiMessageFeedback.upsert({ where: { messageId }, create: { userId, messageId, rating }, update: { rating }, select: { rating: true } });
      await this.audits.record({ subjectId: userId, actorId: userId, action: AuditAction.CREATE, resourceType: 'AI_FEEDBACK', resourceId: messageId, metadata: { rating } }, tx);
      return { messageId, rating: row.rating };
    });
  }

  /** What she said about an answer, or null. */
  async of(userId: string, messageId: string): Promise<AiFeedbackRating | null> {
    return (await this.prisma.aiMessageFeedback.findFirst({ where: { messageId, userId }, select: { rating: true } }))?.rating ?? null;
  }

  /** Counts by code, for staff. */
  async counts(): Promise<Record<string, number>> {
    const rows = await this.prisma.aiMessageFeedback.groupBy({ by: ['rating'], _count: { _all: true } });
    return Object.fromEntries(rows.map((row) => [row.rating, row._count._all]));
  }

  /** The answers she called unsafe or about the wrong record, newest first: ids and times only. */
  async review(limit = 50): Promise<Array<{ messageId: string; rating: AiFeedbackRating; at: Date }>> {
    const rows = await this.prisma.aiMessageFeedback.findMany({ where: { rating: { in: ['UNSAFE', 'WRONG_RECORD'] } }, orderBy: { createdAt: 'desc' }, take: Math.min(Math.max(limit, 1), 200), select: { messageId: true, rating: true, updatedAt: true } });
    return rows.map((row) => ({ messageId: row.messageId, rating: row.rating, at: row.updatedAt }));
  }
}
