import { BadRequestException, ConflictException, ForbiddenException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, StaffRole, type ContentReviewDecision, type Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import type { StaffPrincipal } from '../staff/staff-auth.guard.js';
import { calendarDay } from './calendar-day.js';
import { guarded } from './governance-errors.js';
import type { ApproveContentDto, CommentContentDto, RequestContentChangesDto } from './governance.dto.js';
import { ContentRuleLinks } from './rules/content-rule-links.service.js';

type Tx = Prisma.TransactionClient;

/** The copy-review checklist a decision was made against (D15). Draft and unsigned until GOV-028 (M3.5). */
export const CONTENT_CHECKLIST_VERSION = 'draft-unsigned-1';

const include = { evidence: { select: { evidenceSourceId: true } } };
const today = () => new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);

const conflict = (error: string, message: string) => new ConflictException({ statusCode: HttpStatus.CONFLICT, error, message });
const forbidden = (error: string, message: string) => new ForbiddenException({ statusCode: HttpStatus.FORBIDDEN, error, message });

/**
 * Review of governed content (M3.2 stage A; GOV-010, GOV-011, GOV-041; D3, D4). Submitting, deciding and commenting:
 * nothing here publishes or serves anything. The database independently refuses an approval without a review record by an
 * active clinical reviewer who did not write the text. Comments never change the text.
 */
@Injectable()
export class ContentReviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly rules: ContentRuleLinks,
  ) {}

  /** DRAFT to IN_REVIEW, by the author. Each submission is a new review round. */
  submit(staff: StaffPrincipal, itemId: string, versionId: string, reason: string) {
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const current = await this.lock(tx, itemId, versionId);
        if (current.status !== 'DRAFT') throw conflict('CONTENT_VERSION_INVALID_TRANSITION', 'Only a draft can be submitted for review.');
        if (current.authorId !== staff.staffId) throw forbidden('CONTENT_DRAFT_AUTHOR_ONLY', 'Only the author can submit this draft.');
        const version = await tx.contentVersion.update({ where: { id: versionId }, data: { status: 'IN_REVIEW' }, include });
        await this.audit(tx, staff, versionId, 'content_version_submitted', reason, { contentItemId: itemId, reviewRound: version.reviewRound });
        return version;
      }),
    );
  }

  /** IN_REVIEW to APPROVED. The reviewer names the round they read, so a text changed since cannot be approved unseen. */
  approve(staff: StaffPrincipal, itemId: string, versionId: string, dto: ApproveContentDto) {
    this.requireReviewerRole(staff);
    const reviewedOn = today();
    const due = calendarDay(dto.nextReviewDueOn);
    if (!due || due < reviewedOn) {
      throw new BadRequestException({ statusCode: HttpStatus.BAD_REQUEST, error: 'CONTENT_REVIEW_DATE_INVALID', message: 'The next review date cannot be in the past.' });
    }
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        await this.decidable(tx, staff, itemId, versionId, dto.reviewRound);
        await this.languageRead(tx, itemId, dto.languageRead);
        // GOV-035: from now on the affected-consumers report of each cited rule names this version
        if (!(await this.rules.recordApproved(tx, versionId))) throw conflict('CONTENT_RULE_NOT_APPROVED', 'A cited rule version is no longer approved.');
        await this.record(tx, staff, versionId, 'APPROVED', dto.comment);
        const version = await tx.contentVersion.update({
          where: { id: versionId },
          data: { status: 'APPROVED', reviewerId: staff.staffId, approvedAt: new Date(), lastReviewedOn: reviewedOn, nextReviewDueOn: due },
          include,
        });
        await this.audit(tx, staff, versionId, 'content_version_approved', dto.reason, { contentItemId: itemId, reviewRound: dto.reviewRound, ...(dto.languageRead ? { languageRead: dto.languageRead } : {}) });
        return version;
      }),
    );
  }

  /** IN_REVIEW back to DRAFT, text unchanged, with what has to change. */
  requestChanges(staff: StaffPrincipal, itemId: string, versionId: string, dto: RequestContentChangesDto) {
    this.requireReviewerRole(staff);
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        await this.decidable(tx, staff, itemId, versionId, dto.reviewRound);
        await this.record(tx, staff, versionId, 'CHANGES_REQUESTED', dto.comment);
        const version = await tx.contentVersion.update({ where: { id: versionId }, data: { status: 'DRAFT' }, include });
        await this.audit(tx, staff, versionId, 'content_version_changes_requested', dto.reason, { contentItemId: itemId, reviewRound: dto.reviewRound });
        return version;
      }),
    );
  }

  comment(staff: StaffPrincipal, itemId: string, versionId: string, dto: CommentContentDto) {
    this.requireReviewerRole(staff);
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const current = await this.lock(tx, itemId, versionId);
        if (current.status === 'RETIRED') throw conflict('CONTENT_VERSION_RETIRED', 'A retired version takes no more comments.');
        const review = await this.record(tx, staff, versionId, 'COMMENT', dto.comment);
        await this.audit(tx, staff, versionId, 'content_version_commented', dto.reason, { contentItemId: itemId });
        return review;
      }),
    );
  }

  /** Every decision and comment on a version, oldest first. Staff only. */
  async reviews(itemId: string, versionId: string) {
    const version = await this.prisma.contentVersion.findFirst({ where: { id: versionId, contentItemId: itemId }, select: { id: true } });
    if (!version) throw new NotFoundException('Content version not found');
    return this.prisma.contentReview.findMany({ where: { contentVersionId: versionId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  }

  // ------------------------------------------------------------------ internals

  /** The permission is not enough: deciding or commenting needs the clinical reviewer role itself (R-34). */
  private requireReviewerRole(staff: StaffPrincipal) {
    if (!staff.roles.includes(StaffRole.CLINICAL_REVIEWER)) {
      throw forbidden('CONTENT_REVIEW_ROLE_REQUIRED', 'Only a clinical reviewer can do this.');
    }
  }

  /**
   * Text in a language other than English is approved only by a reviewer who says they read it in that language (M13.7 D4, PLT-031): the
   * statement is recorded with the approval. Who may say it for which language is the owner's process (a roster), not decided here.
   */
  private async languageRead(tx: Tx, itemId: string, said: string | undefined): Promise<void> {
    const item = await tx.contentItem.findUnique({ where: { id: itemId }, select: { language: true } });
    if (!item) throw new NotFoundException('Content item not found');
    if (item.language.split('-')[0] === 'en') return;
    if (said !== item.language) throw conflict('CONTENT_REVIEWER_LANGUAGE_REQUIRED', `Approving text in ${item.language} needs the reviewer to confirm they read it in ${item.language} (languageRead).`);
  }

  private async decidable(tx: Tx, staff: StaffPrincipal, itemId: string, versionId: string, reviewRound: number) {
    const current = await this.lock(tx, itemId, versionId);
    if (current.status !== 'IN_REVIEW') throw conflict('CONTENT_VERSION_INVALID_TRANSITION', 'Only a version in review can be decided.');
    if (current.authorId === staff.staffId) throw forbidden('CONTENT_REVIEWER_IS_AUTHOR', 'The reviewer cannot be the author.');
    if (current.reviewRound !== reviewRound) throw conflict('CONTENT_REVIEW_STALE', 'This version changed since you read it. Read it again.');
  }

  private async lock(tx: Tx, itemId: string, versionId: string) {
    const rows = await tx.$queryRaw<Array<{ status: string; authorId: string; reviewRound: number }>>`
      SELECT "status"::text AS "status", "authorId", "reviewRound" FROM "ContentVersion"
      WHERE "id" = ${versionId} AND "contentItemId" = ${itemId} FOR UPDATE`;
    if (!rows[0]) throw new NotFoundException('Content version not found');
    return rows[0];
  }

  private record(tx: Tx, staff: StaffPrincipal, contentVersionId: string, decision: ContentReviewDecision, comment?: string) {
    return tx.contentReview.create({
      data: { contentVersionId, reviewerId: staff.staffId, decision, comment: comment ?? null, checklistVersion: CONTENT_CHECKLIST_VERSION },
    });
  }

  private audit(tx: Tx, staff: StaffPrincipal, versionId: string, operation: string, reason: string, extra: Prisma.InputJsonObject) {
    // Content-free: ids and the operation, never the text or a comment.
    return this.auditService.record(
      { subjectId: null, staffActorId: staff.staffId, action: AuditAction.UPDATE, resourceType: 'CONTENT_VERSION', resourceId: versionId, metadata: { operation, reason, ...extra } },
      tx,
    );
  }
}
