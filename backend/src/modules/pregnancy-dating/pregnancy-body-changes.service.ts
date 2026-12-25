import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { parseCalendarDate, serializeCalendarDate } from '../../common/utils/calendar-date.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, Prisma, type PregnancyBodyChangeCategory } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { withRevisionMarker, type RevisionColumns, type StoredProvenance } from '../health-records/record-markers.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import type { CreatePregnancyBodyChangeDto, UpdatePregnancyBodyChangeDto } from './pregnancy-body-changes.dto.js';

type Tx = Prisma.TransactionClient;
const HOUR_MS = 3_600_000;
/** The most entries one pregnancy may hold: an engineering limit, not a clinical value. */
export const MAX_BODY_CHANGES_PER_PREGNANCY = 500;

interface BodyChangeRow extends StoredProvenance, RevisionColumns {
  id: string;
  pregnancyId: string;
  day: Date;
  category: PregnancyBodyChangeCategory;
  note: string;
  createdAt: Date;
}

const response = (row: BodyChangeRow) =>
  withRevisionMarker({
    id: row.id,
    pregnancyId: row.pregnancyId,
    day: serializeCalendarDate(row.day)!,
    category: row.category,
    note: row.note,
    createdAt: row.createdAt,
    source: row.source,
    verification: row.verification,
    inputChannel: row.inputChannel,
    revision: row.revision,
    lastCorrectedAt: row.lastCorrectedAt,
  });

/**
 * How her body is changing (M12.2 stage C, D6, PRG-016): dated entries, each a category from a small draft list and a short note, in
 * her own words. Owner only, on no timeline and no share. It reads nothing, calculates nothing and says nothing about what is normal.
 * No photo yet (stage D).
 */
@Injectable()
export class PregnancyBodyChangesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audits: AuditService,
  ) {}

  protected now(): Date {
    return new Date();
  }

  async list(userId: string, pregnancyId: string) {
    await this.assertHers(this.prisma, userId, pregnancyId);
    const rows = await this.prisma.pregnancyBodyChange.findMany({ where: { userId, pregnancyId }, orderBy: [{ day: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }] });
    return { data: rows.map(response) };
  }

  async get(userId: string, pregnancyId: string, id: string) {
    const row = await this.prisma.pregnancyBodyChange.findFirst({ where: { id, userId, pregnancyId } });
    if (!row) throw new NotFoundException('Record not found');
    return response(row);
  }

  async create(userId: string, pregnancyId: string, dto: CreatePregnancyBodyChangeDto, claim?: IdempotencyClaim, channel: 'FORM' | 'TEXT' = 'FORM') {
    const day = this.day(dto.day);
    return this.prisma.$transaction(async (tx) => {
      await this.assertHers(tx, userId, pregnancyId);
      if ((await tx.pregnancyBodyChange.count({ where: { userId, pregnancyId } })) >= MAX_BODY_CHANGES_PER_PREGNANCY) throw new ConflictException('This pregnancy already holds as many entries as are allowed');
      const row = await tx.pregnancyBodyChange.create({ data: { userId, pregnancyId, day, category: dto.category, note: dto.note, ...(channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry) } });
      await this.audit(tx, userId, AuditAction.CREATE, row.id, 'pregnancy_body_change_created');
      await recordIdempotency(tx, claim, row.id);
      return response(row);
    });
  }

  async update(userId: string, pregnancyId: string, id: string, dto: UpdatePregnancyBodyChangeDto) {
    if (dto.expectedRevision === undefined) throw new BadRequestException('expectedRevision is required');
    const changedFields = [...(dto.day != null ? ['day'] : []), ...(dto.category != null ? ['category'] : []), ...(dto.note != null ? ['note'] : [])];
    if (changedFields.length === 0) throw new BadRequestException('At least one field must be supplied');
    const day = dto.day == null ? undefined : this.day(dto.day);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "PregnancyBodyChange" WHERE "id" = ${id} AND "userId" = ${userId} AND "pregnancyId" = ${pregnancyId} FOR UPDATE`;
      const existing = await tx.pregnancyBodyChange.findFirst({ where: { id, userId, pregnancyId } });
      if (!existing) throw new NotFoundException('Record not found');
      await preparePatientRevision(tx, { actorId: userId, existing, request: dto, changedFields });
      const row = await tx.pregnancyBodyChange.update({
        where: { id },
        data: { ...(day !== undefined ? { day } : {}), ...(dto.category != null ? { category: dto.category } : {}), ...(dto.note != null ? { note: dto.note } : {}) },
      });
      await this.audit(tx, userId, AuditAction.UPDATE, id, 'pregnancy_body_change_updated');
      return response(row);
    });
  }

  async remove(userId: string, pregnancyId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      if ((await tx.pregnancyBodyChange.deleteMany({ where: { id, userId, pregnancyId } })).count === 0) throw new NotFoundException('Record not found');
      await this.audit(tx, userId, AuditAction.DELETE, id, 'pregnancy_body_change_deleted');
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

  /** The act only: no day, category or words. */
  private audit(tx: Tx, userId: string, action: AuditAction, resourceId: string, operation: string) {
    return this.audits.record({ subjectId: userId, actorId: userId, action, resourceType: 'PREGNANCY_BODY_CHANGE', resourceId, metadata: { operation } }, tx);
  }
}
