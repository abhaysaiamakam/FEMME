import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, DocumentStatus, type Prisma } from '../../generated/prisma/client.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { AuditService } from '../audit/audit.service.js';
import { assertNotPartnerDocument } from '../fertility/partner-documents.js';
import { MedicalConditionsService } from '../medical-conditions/medical-conditions.service.js';
import { findTerm } from '../vocabularies/vocabulary-registry.js';

type Tx = Prisma.TransactionClient;
const conditionName = (code: string) => findTerm('condition-module', code)!.display;

/**
 * Conditions her documents state in words, and her answer to each (M5.7). Owner only: every query is by the signed-in
 * account. Nothing is added without her yes; her no is remembered for that condition; nothing here notifies anyone, and no
 * sentence is logged or audited (P2). Switching a module on is a separate request of hers (D2 of M10.4).
 */
@Injectable()
export class ConditionMentionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly audits: AuditService,
    private readonly conditions: MedicalConditionsService,
  ) {}

  /** The questions waiting for her: one per condition, the newest document first. */
  async waiting(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const questions = await this.open(tx, userId);
      return { reviewStatus: 'NOT_CLINICALLY_REVIEWED' as const, data: questions };
    });
  }

  async answer(userId: string, mentionId: string, answer: 'YES' | 'NO') {
    return this.prisma.$transaction(async (tx) => {
      const mention = await tx.documentConditionMention.findFirst({ where: { id: mentionId, userId } });
      if (!mention) throw new NotFoundException('Question not found');
      // one answer at a time for her and this condition, whichever document it came from (C4)
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`condition-mention:${userId}:${mention.conditionCode}`}))`;
      // it may have gone while this waited: its document deleted, or her permission withdrawn
      const current = await tx.documentConditionMention.findUnique({ where: { id: mentionId } });
      if (!current) throw new NotFoundException('Question not found');
      if (current.answer !== null) return this.repeated(tx, current, answer);
      if (!(await this.open(tx, userId)).some((question) => question.conditionCode === mention.conditionCode)) throw new NotFoundException('Question not found');

      if (answer === 'YES') await assertNotPartnerDocument(tx, mention.documentId);

      const answeredAt = new Date();
      const everyWaiting = { userId, conditionCode: mention.conditionCode, answer: null };
      if (answer === 'NO') {
        await tx.conditionPromptRefusal.upsert({ where: { userId_conditionCode: { userId, conditionCode: mention.conditionCode } }, update: {}, create: { userId, conditionCode: mention.conditionCode } });
        await tx.documentConditionMention.updateMany({ where: everyWaiting, data: { answer: 'REFUSED', answeredAt } });
        await this.audit(tx, userId, mentionId, 'condition_mention_refused');
        return { answer: 'NO' as const, conditionCode: mention.conditionCode };
      }

      const condition = await this.conditions.createFromDocument(tx, userId, { conditionCode: mention.conditionCode, name: conditionName(mention.conditionCode), documentId: mention.documentId });
      await tx.documentConditionMention.updateMany({ where: everyWaiting, data: { answer: 'ADDED', answeredAt, conditionId: condition.id } });
      await this.audit(tx, userId, mentionId, 'condition_mention_accepted');
      return { answer: 'YES' as const, ...condition };
    });
  }

  /** The same answer again is the same result and adds nothing; a different one is refused. */
  private async repeated(tx: Tx, mention: { answer: string | null; conditionId: string | null; conditionCode: string; userId: string }, answer: 'YES' | 'NO') {
    if (mention.answer === 'REFUSED' && answer === 'NO') return { answer, conditionCode: mention.conditionCode };
    if (mention.answer === 'ADDED' && answer === 'YES' && mention.conditionId) {
      return { answer, ...(await this.conditions.ownCondition(tx, mention.userId, mention.conditionId)) };
    }
    throw new ConflictException('This question has already been answered');
  }

  private async open(tx: Tx, userId: string) {
    if (!(await this.consented(tx, userId))) return [];
    const [rows, refused, known] = [
      await tx.documentConditionMention.findMany({
        where: { userId, answer: null, document: { status: { not: DocumentStatus.ARCHIVED } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
      await tx.conditionPromptRefusal.findMany({ where: { userId }, select: { conditionCode: true } }),
      await tx.medicalCondition.findMany({ where: { userId, termVocabulary: 'condition-module' }, select: { termCode: true } }),
    ];
    const hidden = new Set([...refused.map((row) => row.conditionCode), ...known.map((row) => row.termCode)]);
    const byCode = new Map<string, (typeof rows)[number]>();
    for (const row of rows) if (!hidden.has(row.conditionCode) && !byCode.has(row.conditionCode)) byCode.set(row.conditionCode, row);
    return [...byCode.values()].map((row) => ({
      id: row.id,
      conditionCode: row.conditionCode,
      conditionName: conditionName(row.conditionCode),
      documentId: row.documentId,
      sourcePage: row.sourcePage,
      sentence: row.sentence,
    }));
  }

  private async consented(tx: Tx, userId: string): Promise<boolean> {
    const decision = await this.accessControl.authorize(tx, {
      actorId: userId, ownerId: userId, resourceType: 'MEDICAL_DOCUMENT_COLLECTION', resourceId: userId,
      action: 'READ', requiredScope: 'MEDICAL_DOCUMENTS', purpose: 'CONDITION_MENTIONS',
    });
    return decision.authorized;
  }

  /** The act and the question's id only: no condition, sentence or document name. */
  private audit(tx: Tx, userId: string, resourceId: string, operation: string) {
    return this.audits.record({ subjectId: userId, actorId: userId, action: AuditAction.UPDATE, resourceType: 'CONDITION_MENTION', resourceId, metadata: { operation } }, tx);
  }
}
