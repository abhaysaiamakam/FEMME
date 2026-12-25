import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { DocumentObservationStatus, DocumentStatus, ExtractionStatus, LabFollowUpStatus, NotificationCategory } from '../../generated/prisma/client.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { recordDocumentEvent } from '../medical-documents/document-events.js';

export const FOLLOW_UP_TYPE = 'checkin.document-follow-up';
const TEMPLATE_VERSION = 1;
const DAY_MS = 24 * 3_600_000;
/** Past this from its time, a follow-up is not sent. */
export const FOLLOW_UP_EXPIRY_MS = 3 * DAY_MS;
/** What counts as a value she confirmed: as it stood, corrected by her, or by a clinician. Rejected ones do not count. */
const CONFIRMED: DocumentObservationStatus[] = [DocumentObservationStatus.USER_CONFIRMED, DocumentObservationStatus.USER_CORRECTED, DocumentObservationStatus.CLINICIAN_CONFIRMED, DocumentObservationStatus.CLINICIAN_CORRECTED];
const BATCH = 100;

/**
 * The reminder she may ask for after she finishes reviewing a document (M8.3 stage D; PRO-004, D10). Off unless she
 * turned it on, and only for reviews she finished after that. One per document, ever. It reads only whether a review is
 * finished and whether a value was confirmed, never a value. It writes only its own reminders, and notifications
 * through ordinary planning.
 */
@Injectable()
export class CheckInFollowUpsService {
  private readonly logger = new Logger(CheckInFollowUpsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Makes a reminder for each document she finished reviewing since she turned these on. */
  async planAll(now = new Date()): Promise<number> {
    let made = 0;
    let cursor: string | undefined;
    for (;;) {
      const preferences = await this.prisma.checkInPreference.findMany({
        where: { labFollowUpEnabled: true, labFollowUpSince: { not: null }, ...(cursor ? { id: { gt: cursor } } : {}) },
        orderBy: { id: 'asc' },
        take: BATCH,
        select: { id: true, userId: true, labFollowUpDays: true, labFollowUpSince: true },
      });
      for (const preference of preferences) {
        const finished = await this.prisma.documentExtraction.findMany({
          where: {
            status: ExtractionStatus.COMPLETED,
            reviewedAt: { gte: preference.labFollowUpSince!, lte: now },
            document: { userId: preference.userId, status: { not: DocumentStatus.ARCHIVED }, labFollowUp: { is: null } },
            observations: { some: { reviewStatus: { in: CONFIRMED } } },
          },
          select: { documentId: true, reviewedAt: true },
          orderBy: { reviewedAt: 'asc' },
          take: BATCH,
        });
        const first = new Map<string, Date>();
        for (const row of finished) if (row.reviewedAt && !first.has(row.documentId)) first.set(row.documentId, row.reviewedAt);
        if (!first.size) continue;
        const result = await this.prisma.labFollowUpReminder.createMany({
          data: [...first].map(([documentId, reviewedAt]) => ({ userId: preference.userId, documentId, dueAt: new Date(reviewedAt.getTime() + preference.labFollowUpDays * DAY_MS) })),
          skipDuplicates: true,
        });
        made += result.count;
      }
      if (preferences.length < BATCH) return made;
      cursor = preferences[preferences.length - 1].id;
    }
  }

  async sendDue(now = new Date()): Promise<Record<string, number>> {
    const results: Record<string, number> = {};
    const due = await this.prisma.labFollowUpReminder.findMany({ where: { status: LabFollowUpStatus.PLANNED, dueAt: { lte: now } }, orderBy: [{ dueAt: 'asc' }, { id: 'asc' }], take: BATCH * 10, select: { id: true } });
    for (const { id } of due) {
      try {
        const outcome = await this.sendOne(id, now);
        results[outcome] = (results[outcome] ?? 0) + 1;
      } catch (error) {
        this.logger.warn({ msg: 'follow-up could not be sent', reminderId: id, error: error instanceof Error ? error.name : 'unknown' });
        results.FAILED = (results.FAILED ?? 0) + 1;
      }
    }
    return results;
  }

  private async sendOne(id: string, now: Date): Promise<string> {
    const reminder = await this.prisma.labFollowUpReminder.findFirst({
      where: { id, status: LabFollowUpStatus.PLANNED },
      select: { id: true, userId: true, dueAt: true, documentId: true, document: { select: { status: true } }, user: { select: { status: true, deletedAt: true, checkInPreference: { select: { labFollowUpEnabled: true } } } } },
    });
    if (!reminder) return 'GONE';
    const late = now.getTime() - reminder.dueAt.getTime();
    if (late > FOLLOW_UP_EXPIRY_MS) return this.close(id, LabFollowUpStatus.EXPIRED, 'TOO_LATE');
    const wanted =
      reminder.user.status === 'ACTIVE' && !reminder.user.deletedAt && reminder.user.checkInPreference?.labFollowUpEnabled === true && reminder.document.status !== DocumentStatus.ARCHIVED;
    if (!wanted) return this.close(id, LabFollowUpStatus.CANCELLED, 'NO_LONGER_WANTED');
    const outcome = await this.notifications.plan(
      { userId: reminder.userId, type: FOLLOW_UP_TYPE, category: NotificationCategory.REMINDERS, templateVersion: TEMPLATE_VERSION, subjectRef: reminder.id, maxDelayMs: FOLLOW_UP_EXPIRY_MS - late },
      now,
    );
    if (outcome.planned || outcome.reason === 'DUPLICATE') {
      const status = await this.close(id, LabFollowUpStatus.SENT, null);
      // M5.5 (DOC-008): the follow-up she asked for appears in the document's history, once
      if (outcome.planned) await recordDocumentEvent(this.prisma, { userId: reminder.userId, documentId: reminder.documentId, kind: 'FOLLOW_UP_SENT', at: now });
      return status;
    }
    if (outcome.reason === 'ACCOUNT_INACTIVE') return this.close(id, LabFollowUpStatus.CANCELLED, outcome.reason);
    if (outcome.reason === 'TOO_LATE') return this.close(id, LabFollowUpStatus.EXPIRED, outcome.reason);
    return this.close(id, LabFollowUpStatus.SUPPRESSED, outcome.reason);
  }

  private async close(id: string, status: LabFollowUpStatus, reason: string | null): Promise<string> {
    await this.prisma.labFollowUpReminder.updateMany({ where: { id, status: LabFollowUpStatus.PLANNED }, data: { status, reason } });
    return status;
  }
}
