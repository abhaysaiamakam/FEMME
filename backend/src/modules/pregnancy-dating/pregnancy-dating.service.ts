import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { parseCalendarDate, serializeCalendarDate } from '../../common/utils/calendar-date.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { withRevisionMarker, type RevisionColumns, type StoredProvenance } from '../health-records/record-markers.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import { PREGNANCY_DATING_RULES, rulesMarker } from './pregnancy-dating-rules.js';
import { summariseDating, todayIn } from './pregnancy-dating-summary.js';
import { datingProblem, governingEntry, type DatingBasis, type DatingProblem } from './pregnancy-dating-validation.js';
import { DEFAULT_TIME_ZONE } from '../health-profile/language-registry.js';
import type { CreatePregnancyDatingDto, UpdatePregnancyDatingDto } from './pregnancy-dating.dto.js';

type Tx = Prisma.TransactionClient;
const HOUR_MS = 3_600_000;

interface DatingRow extends StoredProvenance, RevisionColumns {
  id: string;
  pregnancyId: string;
  basis: DatingBasis;
  basisDate: Date;
  ageDays: number | null;
  createdAt: Date;
}

const WHY: Record<DatingProblem, string> = {
  AGE_NOT_ALLOWED: 'An age belongs only to an ultrasound or an IVF transfer',
  AGE_REQUIRED: 'This kind of basis needs an age in days',
  AGE_OUT_OF_RANGE: 'That age is not plausible',
  DATE_IN_FUTURE: 'The date must not be in the future',
  DATE_TOO_FAR_BACK: 'That would make the pregnancy longer than is plausible',
  DUE_DATE_TOO_EARLY: 'That due date is too long ago for a pregnancy that is still ongoing',
  DUE_DATE_TOO_LATE: 'That due date is too far ahead to be plausible',
  EMBRYO_AGE_NOT_ACCEPTED: 'That embryo age is not accepted',
};

const entryResponse = (row: DatingRow, governing: boolean) =>
  withRevisionMarker({
    id: row.id,
    pregnancyId: row.pregnancyId,
    basis: row.basis,
    basisDate: serializeCalendarDate(row.basisDate)!,
    ageDays: row.ageDays,
    governing,
    createdAt: row.createdAt,
    source: row.source,
    verification: row.verification,
    inputChannel: row.inputChannel,
    revision: row.revision,
    lastCorrectedAt: row.lastCorrectedAt,
  });

/**
 * The basis she gives for dating a pregnancy (M12.2 stage A). Entered by her, never inferred; FEMME never re-dates by itself. A
 * pregnancy that has ended takes no new entry. Owner only: every query is by the signed-in account. The rules every check reads are
 * the DRAFT file, flagged as not clinically reviewed in every response.
 */
@Injectable()
export class PregnancyDatingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audits: AuditService,
  ) {}

  protected now(): Date {
    return new Date();
  }

  async list(userId: string, pregnancyId: string) {
    const pregnancy = await this.prisma.pregnancy.findFirst({ where: { id: pregnancyId, userId }, select: { id: true, status: true } });
    if (!pregnancy) throw new NotFoundException('Record not found');
    const rows = await this.prisma.pregnancyDating.findMany({ where: { userId, pregnancyId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    return this.view(pregnancy, rows);
  }

  /**
   * Her week, trimester and due date for today, worked out from the basis she gave and nothing else (stage B). With no basis there is no
   * week. Once the pregnancy has ended there is none either, and no outcome: only that it has ended. Always an estimate, and always
   * marked with the draft rules it used.
   */
  async summary(userId: string, pregnancyId: string) {
    const pregnancy = await this.prisma.pregnancy.findFirst({ where: { id: pregnancyId, userId }, select: { id: true, status: true } });
    if (!pregnancy) throw new NotFoundException('Record not found');
    const header = { rules: rulesMarker(), pregnancy: { id: pregnancy.id, status: pregnancy.status } };
    if (pregnancy.status !== 'ONGOING') return { ...header, state: 'ENDED' as const };
    const [rows, preferences] = await Promise.all([
      this.prisma.pregnancyDating.findMany({ where: { userId, pregnancyId } }),
      this.prisma.userPreferences.findUnique({ where: { userId }, select: { timeZone: true } }),
    ]);
    const today = todayIn(this.now(), preferences?.timeZone ?? DEFAULT_TIME_ZONE);
    const entries = rows.map((row) => ({ id: row.id, basis: row.basis, basisDate: serializeCalendarDate(row.basisDate)!, ageDays: row.ageDays, createdAt: row.createdAt.toISOString() }));
    return { ...header, today, ...summariseDating(entries, today) };
  }

  async get(userId: string, pregnancyId: string, id: string) {
    const view = await this.list(userId, pregnancyId);
    const entry = view.entries.find((item) => item.id === id);
    if (!entry) throw new NotFoundException('Record not found');
    return entry;
  }

  async create(userId: string, pregnancyId: string, dto: CreatePregnancyDatingDto, claim?: IdempotencyClaim, channel: 'FORM' | 'TEXT' = 'FORM') {
    const basisDate = this.day(dto.basisDate, 'basisDate');
    const ageDays = dto.ageDays ?? null;
    return this.prisma.$transaction(async (tx) => {
      // shared lock: the pregnancy ending at the same moment cannot pass this
      const found = await tx.$queryRaw<Array<{ status: string }>>`SELECT "status"::text AS "status" FROM "Pregnancy" WHERE "id" = ${pregnancyId} AND "userId" = ${userId} FOR SHARE`;
      if (found.length === 0) throw new NotFoundException('Record not found');
      if (found[0].status !== 'ONGOING') throw new ConflictException('This pregnancy has ended');
      const count = await tx.pregnancyDating.count({ where: { userId, pregnancyId } });
      if (count >= PREGNANCY_DATING_RULES.values.maxEntriesPerPregnancy.value) throw new ConflictException('This pregnancy already holds as many dating entries as are allowed');
      this.assertPlausible({ basis: dto.basis, basisDate: dto.basisDate, ageDays }, true);
      const row = await tx.pregnancyDating.create({
        data: { userId, pregnancyId, basis: dto.basis, basisDate, ageDays, ...(channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry) },
      });
      await this.audit(tx, userId, AuditAction.CREATE, row.id, 'pregnancy_dating_created');
      await recordIdempotency(tx, claim, row.id);
      return this.one(tx, userId, pregnancyId, row.id);
    });
  }

  async update(userId: string, pregnancyId: string, id: string, dto: UpdatePregnancyDatingDto) {
    if (dto.expectedRevision === undefined) throw new BadRequestException('expectedRevision is required');
    const changedFields = [...(dto.basisDate != null ? ['basisDate'] : []), ...(dto.ageDays !== undefined ? ['ageDays'] : [])];
    if (changedFields.length === 0) throw new BadRequestException('At least one field must be supplied');
    const basisDate = dto.basisDate == null ? undefined : this.day(dto.basisDate, 'basisDate');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "PregnancyDating" WHERE "id" = ${id} AND "userId" = ${userId} AND "pregnancyId" = ${pregnancyId} FOR UPDATE`;
      const existing = await tx.pregnancyDating.findFirst({ where: { id, userId, pregnancyId } });
      if (!existing) throw new NotFoundException('Record not found');
      const pregnancy = await tx.pregnancy.findFirstOrThrow({ where: { id: pregnancyId, userId }, select: { status: true } });
      this.assertPlausible(
        { basis: existing.basis, basisDate: dto.basisDate ?? serializeCalendarDate(existing.basisDate)!, ageDays: dto.ageDays === undefined ? existing.ageDays : dto.ageDays },
        pregnancy.status === 'ONGOING',
      );
      const data: Prisma.PregnancyDatingUncheckedUpdateInput = {
        ...(basisDate !== undefined ? { basisDate } : {}),
        ...(dto.ageDays !== undefined ? { ageDays: dto.ageDays } : {}),
      };
      await preparePatientRevision(tx, { actorId: userId, existing, request: dto, changedFields });
      await tx.pregnancyDating.update({ where: { id }, data });
      await this.audit(tx, userId, AuditAction.UPDATE, id, 'pregnancy_dating_updated');
      return this.one(tx, userId, pregnancyId, id);
    });
  }

  async remove(userId: string, pregnancyId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      if ((await tx.pregnancyDating.deleteMany({ where: { id, userId, pregnancyId } })).count === 0) throw new NotFoundException('Record not found');
      await this.audit(tx, userId, AuditAction.DELETE, id, 'pregnancy_dating_deleted');
      return { id, deleted: true };
    });
  }

  // ----

  private async one(tx: Tx, userId: string, pregnancyId: string, id: string) {
    const pregnancy = await tx.pregnancy.findFirstOrThrow({ where: { id: pregnancyId, userId }, select: { id: true, status: true } });
    const rows = await tx.pregnancyDating.findMany({ where: { userId, pregnancyId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    return this.view(pregnancy, rows).entries.find((entry) => entry.id === id)!;
  }

  private view(pregnancy: { id: string; status: string }, rows: readonly DatingRow[]) {
    const governing = governingEntry(rows.map((row) => ({ id: row.id, basis: row.basis, createdAt: row.createdAt.toISOString() })));
    return {
      rules: rulesMarker(),
      pregnancy: { id: pregnancy.id, status: pregnancy.status },
      governingId: governing?.id ?? null,
      entries: rows.map((row) => entryResponse(row, row.id === governing?.id)),
    };
  }

  /** Refused with the reason, never corrected. For a pregnancy that has ended only the shape and the future are checked. */
  private assertPlausible(input: { basis: DatingBasis; basisDate: string; ageDays: number | null }, ongoing: boolean): void {
    const today = new Date(this.now().getTime() + 14 * HOUR_MS).toISOString().slice(0, 10);
    const problem = datingProblem(input, today);
    const structural: DatingProblem[] = ['AGE_NOT_ALLOWED', 'AGE_REQUIRED', 'DATE_IN_FUTURE', 'EMBRYO_AGE_NOT_ACCEPTED'];
    if (problem && (ongoing || structural.includes(problem))) throw new BadRequestException(WHY[problem]);
  }

  /** A real calendar day, from 1900, that has already begun somewhere on Earth for a date she recalls. */
  private day(value: string, field: string): Date {
    const day = parseCalendarDate(value, field)!;
    if (day.getUTCFullYear() < 1900) throw new BadRequestException(`${field} must not be before 1900`);
    return day;
  }

  /** The act only: no date, age or kind. */
  private audit(tx: Tx, userId: string, action: AuditAction, resourceId: string, operation: string) {
    return this.audits.record({ subjectId: userId, actorId: userId, action, resourceType: 'PREGNANCY_DATING', resourceId, metadata: { operation } }, tx);
  }
}
