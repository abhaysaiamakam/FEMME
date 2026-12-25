import { BadRequestException, HttpStatus, Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { EmailService } from '../email/email.service.js';
import { calendarDay } from './calendar-day.js';
import { ContentPublicationService } from './content-publication.service.js';
import { ContentRuleLinks } from './rules/content-rule-links.service.js';

/** How far ahead a review counts as due soon. */
export const DUE_SOON_DAYS = 30;
/** D13: who owns clinical knowledge governance, and how often it is reviewed. */
export const GOVERNANCE_OWNER = 'The project owner, until a clinical lead exists';

const LIST = 200;
const day = (value: Date) => value.toISOString().slice(0, 10);
const midnight = (value: Date) => new Date(`${day(value)}T00:00:00.000Z`);

/** As the database adds three months: the same day, or the last day of a shorter month. */
export function threeMonthsAfter(date: Date): Date {
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 4, 0)).getUTCDate();
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 3, Math.min(date.getUTCDate(), lastDay)));
}

/** ISO 8601 week, for example `2026-W50`. */
export function isoWeek(date: Date): string {
  const thursday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  thursday.setUTCDate(thursday.getUTCDate() + 4 - (thursday.getUTCDay() || 7));
  const week = Math.ceil(((thursday.getTime() - Date.UTC(thursday.getUTCFullYear(), 0, 1)) / 86_400_000 + 1) / 7);
  return `${thursday.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/**
 * What is due, overdue or flagged; the weekly reminder; and the periodic governance review (M3.2 stage D; GOV-041,
 * GOV-042; D12, D13). Staff only. Nothing here changes content.
 */
@Injectable()
export class GovernanceReportsService {
  private readonly logger = new Logger(GovernanceReportsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly email: EmailService,
    private readonly publication: ContentPublicationService,
    private readonly rules: ContentRuleLinks,
  ) {}

  /** Lists show the first 200 of each kind, most overdue first; the counts are of everything. */
  async report(now = new Date()) {
    const today = midnight(now);
    const soon = new Date(today.getTime() + DUE_SOON_DAYS * 86_400_000);
    const [content, sources, rules, published, latest] = await Promise.all([
      this.prisma.contentVersion.findMany({
        where: { status: { in: ['APPROVED', 'PUBLISHED'] }, nextReviewDueOn: { lte: soon } },
        select: { id: true, contentItemId: true, number: true, status: true, nextReviewDueOn: true, contentItem: { select: { key: true } } },
        orderBy: [{ nextReviewDueOn: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.evidenceSource.findMany({
        where: { status: 'ACTIVE', OR: [{ nextAssessmentDue: { lte: soon } }, { reliability: 'NOT_ASSESSED' }] },
        select: { id: true, title: true, nextAssessmentDue: true },
        orderBy: [{ nextAssessmentDue: 'asc' }, { id: 'asc' }],
      }),
      this.rules.reviewsDue(this.prisma, soon),
      this.publication.published(now, null),
      this.prisma.governanceReview.findFirst({ orderBy: [{ reviewedOn: 'desc' }, { createdAt: 'desc' }] }),
    ]);
    const overdue = (date: Date | null) => date !== null && date < today;
    const flagged = published.filter((version) => version.flags.length > 0);
    return {
      dueSoonDays: DUE_SOON_DAYS,
      counts: {
        contentOverdue: content.filter((row) => overdue(row.nextReviewDueOn)).length,
        contentDueSoon: content.filter((row) => !overdue(row.nextReviewDueOn)).length,
        publishedFlagged: flagged.length,
        publishedWithdrawn: published.filter((version) => !version.servable).length,
        rulesOverdue: rules.filter((row) => overdue(row.nextReviewDueOn)).length,
        rulesDueSoon: rules.filter((row) => !overdue(row.nextReviewDueOn)).length,
        sourcesOverdue: sources.filter((row) => overdue(row.nextAssessmentDue)).length,
        sourcesDueSoon: sources.filter((row) => row.nextAssessmentDue !== null && !overdue(row.nextAssessmentDue)).length,
        sourcesUnassessed: sources.filter((row) => row.nextAssessmentDue === null).length,
        governanceReviewOverdue: !latest || latest.nextDueOn < today ? 1 : 0,
      },
      content: content.slice(0, LIST).map(({ contentItem, ...row }) => ({ key: contentItem.key, ...row, overdue: overdue(row.nextReviewDueOn) })),
      flagged: flagged.slice(0, LIST),
      rules: rules.slice(0, LIST).map((row) => ({ ...row, overdue: overdue(row.nextReviewDueOn) })),
      sources: sources.slice(0, LIST).map((row) => ({ ...row, overdue: overdue(row.nextAssessmentDue) })),
      governanceReview: {
        owner: GOVERNANCE_OWNER,
        last: latest ? { reviewedOn: day(latest.reviewedOn), nextDueOn: day(latest.nextDueOn), recordedById: latest.recordedById } : null,
        overdue: !latest || latest.nextDueOn < today,
      },
    };
  }

  /**
   * The weekly reminder (D12), run daily: once per ISO week, to active clinical reviewers, when anything needs attention.
   * Counts only. Safe to run at any time and on any number of instances: the week itself is the claim.
   */
  async remind(now = new Date()): Promise<{ sent: number } | { skipped: 'NOTHING_DUE' | 'ALREADY_SENT' }> {
    const { counts } = await this.report(now);
    const due = Object.fromEntries(Object.entries(counts).filter(([, count]) => count > 0));
    if (!Object.keys(due).length) return { skipped: 'NOTHING_DUE' };
    const week = isoWeek(now);
    const claimed = await this.prisma.governanceDigest.createMany({ data: [{ week, counts: due }], skipDuplicates: true });
    if (!claimed.count) return { skipped: 'ALREADY_SENT' };
    const reviewers = await this.prisma.staffAccount.findMany({
      where: { status: 'ACTIVE', roles: { some: { role: 'CLINICAL_REVIEWER', revokedAt: null } } },
      select: { id: true, email: true },
    });
    let sent = 0;
    for (const reviewer of reviewers) {
      await this.email.sendGovernanceDigestEmail(reviewer.email, due).then(() => (sent += 1)).catch(() => this.logger.warn({ msg: 'governance reminder not delivered', staffId: reviewer.id }));
    }
    await this.prisma.governanceDigest.update({ where: { week }, data: { recipients: sent } });
    return { sent };
  }

  reviews() {
    return this.prisma.governanceReview.findMany({ orderBy: [{ reviewedOn: 'desc' }, { createdAt: 'desc' }], take: LIST });
  }

  /** GOV-042: records that the periodic review took place. The next is due within a quarter (D13). */
  async record(staffId: string, input: { reviewedOn: string; nextDueOn: string; summary: string; reason: string }) {
    const reviewedOn = calendarDay(input.reviewedOn);
    const nextDueOn = calendarDay(input.nextDueOn);
    if (!reviewedOn || !nextDueOn || reviewedOn > midnight(new Date()) || nextDueOn <= reviewedOn || nextDueOn > threeMonthsAfter(reviewedOn)) {
      throw new BadRequestException({ statusCode: HttpStatus.BAD_REQUEST, error: 'GOVERNANCE_REVIEW_DATES_INVALID', message: 'The review date cannot be in the future, and the next review is due within three months of it.' });
    }
    return this.prisma.$transaction(async (tx) => {
      const review = await tx.governanceReview.create({ data: { reviewedOn, nextDueOn, summary: input.summary, recordedById: staffId } });
      await this.audit.record({ subjectId: null, staffActorId: staffId, action: AuditAction.CREATE, resourceType: 'GOVERNANCE_REVIEW', resourceId: review.id, metadata: { operation: 'governance_review_recorded', reason: input.reason } }, tx);
      return review;
    });
  }
}
