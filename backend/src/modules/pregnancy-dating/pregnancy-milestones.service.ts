import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { parseCalendarDate, serializeCalendarDate } from '../../common/utils/calendar-date.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { withRevisionMarker, type RevisionColumns, type StoredProvenance } from '../health-records/record-markers.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import type { CreatePregnancyMilestoneDto, UpdatePregnancyMilestoneDto } from './pregnancy-milestones.dto.js';

type Tx = Prisma.TransactionClient;
const HOUR_MS = 3_600_000;
/** The most milestones one pregnancy may hold: an engineering limit, not a clinical value. */
export const MAX_MILESTONES_PER_PREGNANCY = 100;

interface MilestoneRow extends StoredProvenance, RevisionColumns {
  id: string;
  pregnancyId: string;
  title: string;
  day: Date;
  createdAt: Date;
}

const response = (row: MilestoneRow) =>
  withRevisionMarker({
    id: row.id,
    pregnancyId: row.pregnancyId,
    title: row.title,
    day: serializeCalendarDate(row.day)!,
    createdAt: row.createdAt,
    source: row.source,
    verification: row.verification,
    inputChannel: row.inputChannel,
    revision: row.revision,
    lastCorrectedAt: row.lastCorrectedAt,
  });

/**
 * The milestones she notes in a pregnancy (M12.2 stage B, D5, AC8): her own short words and a day, owner only. They appear on her
 * timeline with a neutral heading. The standard week markers are not records: they are worked out from the week.
 */
@Injectable()
export class PregnancyMilestonesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audits: AuditService,
  ) {}

  protected now(): Date {
    return new Date();
  }

  async list(userId: string, pregnancyId: string) {
    await this.assertHers(this.prisma, userId, pregnancyId);
    const rows = await this.prisma.pregnancyMilestone.findMany({ where: { userId, pregnancyId }, orderBy: [{ day: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }] });
    return { data: rows.map(response) };
  }

  async get(userId: string, pregnancyId: string, id: string) {
    const row = await this.prisma.pregnancyMilestone.findFirst({ where: { id, userId, pregnancyId } });
    if (!row) throw new NotFoundException('Record not found');
    return response(row);
  }

  async create(userId: string, pregnancyId: string, dto: CreatePregnancyMilestoneDto, claim?: IdempotencyClaim, channel: 'FORM' | 'TEXT' = 'FORM') {
    const day = this.day(dto.day);
    return this.prisma.$transaction(async (tx) => {
      await this.assertHers(tx, userId, pregnancyId);
      if ((await tx.pregnancyMilestone.count({ where: { userId, pregnancyId } })) >= MAX_MILESTONES_PER_PREGNANCY) throw new ConflictException('This pregnancy already holds as many milestones as are allowed');
      const row = await tx.pregnancyMilestone.create({ data: { userId, pregnancyId, title: dto.title, day, ...(channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry) } });
      await this.audit(tx, userId, AuditAction.CREATE, row.id, 'pregnancy_milestone_created');
      await recordIdempotency(tx, claim, row.id);
      return response(row);
    });
  }

  async update(userId: string, pregnancyId: string, id: string, dto: UpdatePregnancyMilestoneDto) {
    if (dto.expectedRevision === undefined) throw new BadRequestException('expectedRevision is required');
    const changedFields = [...(dto.title != null ? ['title'] : []), ...(dto.day != null ? ['day'] : [])];
    if (changedFields.length === 0) throw new BadRequestException('At least one field must be supplied');
    const day = dto.day == null ? undefined : this.day(dto.day);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "PregnancyMilestone" WHERE "id" = ${id} AND "userId" = ${userId} AND "pregnancyId" = ${pregnancyId} FOR UPDATE`;
      const existing = await tx.pregnancyMilestone.findFirst({ where: { id, userId, pregnancyId } });
      if (!existing) throw new NotFoundException('Record not found');
      await preparePatientRevision(tx, { actorId: userId, existing, request: dto, changedFields });
      const row = await tx.pregnancyMilestone.update({ where: { id }, data: { ...(dto.title != null ? { title: dto.title } : {}), ...(day !== undefined ? { day } : {}) } });
      await this.audit(tx, userId, AuditAction.UPDATE, id, 'pregnancy_milestone_updated');
      return response(row);
    });
  }

  async remove(userId: string, pregnancyId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      if ((await tx.pregnancyMilestone.deleteMany({ where: { id, userId, pregnancyId } })).count === 0) throw new NotFoundException('Record not found');
      await this.audit(tx, userId, AuditAction.DELETE, id, 'pregnancy_milestone_deleted');
      return { id, deleted: true };
    });
  }

  // ----

  private async assertHers(db: Tx | PrismaService, userId: string, pregnancyId: string): Promise<void> {
    if (!(await db.pregnancy.findFirst({ where: { id: pregnancyId, userId }, select: { id: true } }))) throw new NotFoundException('Record not found');
  }

  /** A real calendar day, from 1900, that has already begun somewhere on Earth. */
  private day(value: string): Date {
    const day = parseCalendarDate(value, 'day')!;
    if (day.getUTCFullYear() < 1900) throw new BadRequestException('day must not be before 1900');
    if (value > new Date(this.now().getTime() + 14 * HOUR_MS).toISOString().slice(0, 10)) throw new BadRequestException('day must not be in the future');
    return day;
  }

  /** The act only: no title or day. */
  private audit(tx: Tx, userId: string, action: AuditAction, resourceId: string, operation: string) {
    return this.audits.record({ subjectId: userId, actorId: userId, action, resourceType: 'PREGNANCY_MILESTONE', resourceId, metadata: { operation } }, tx);
  }
}
