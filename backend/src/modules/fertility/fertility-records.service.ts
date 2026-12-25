import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { parseCalendarDate, serializeCalendarDate } from '../../common/utils/calendar-date.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { withRevisionMarker, type RevisionColumns, type StoredProvenance } from '../health-records/record-markers.js';
import { preparePatientRevision, type RevisionRequestDto } from '../health-records/record-revision.js';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import { ModuleSelectionService } from '../onboarding/module-selection.service.js';
import type {
  CreateAttemptDayDto, CreatePregnancyTestDto, CreateTryingPeriodDto, ListFertilityRecordsDto, UpdatePregnancyTestDto, UpdateTryingPeriodDto,
} from './dto/fertility-records.dto.js';

type Tx = Prisma.TransactionClient;
const HOUR_MS = 3_600_000;
type Dated = StoredProvenance & RevisionColumns & { id: string };

const tryingResponse = (row: Dated & { startedOn: Date; endedOn: Date | null }) =>
  withRevisionMarker({ ...row, startedOn: serializeCalendarDate(row.startedOn)!, endedOn: serializeCalendarDate(row.endedOn) });
const testResponse = (row: Dated & { day: Date }) => withRevisionMarker({ ...row, day: serializeCalendarDate(row.day)! });
const attemptResponse = (row: { id: string; day: Date }) => ({ id: row.id, day: serializeCalendarDate(row.day)! });

/**
 * Her conception records (M7.5, D3, D6). Owner only: every query is by the signed-in account, and there is no sharing,
 * staff or emergency path. Nothing here changes another record, sends a message or is counted by anything (R2, R7).
 * Creating needs the journey switched on; reading, correcting and deleting what she recorded never do.
 */
@Injectable()
export class FertilityRecordsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audits: AuditService,
    private readonly modules: ModuleSelectionService,
  ) {}

  protected now(): Date {
    return new Date();
  }

  // ---- when she was trying

  async listTrying(userId: string) {
    const rows = await this.prisma.tryingPeriod.findMany({ where: { userId }, orderBy: { startedOn: 'desc' }, take: 200 });
    return { data: rows.map(tryingResponse) };
  }

  async getTrying(userId: string, id: string) {
    const row = await this.prisma.tryingPeriod.findFirst({ where: { id, userId } });
    if (!row) throw new NotFoundException('Record not found');
    return tryingResponse(row);
  }

  async createTrying(userId: string, dto: CreateTryingPeriodDto, claim?: IdempotencyClaim, channel: 'FORM' | 'TEXT' = 'FORM') {
    const startedOn = this.day(dto.startedOn, 'startedOn');
    const endedOn = dto.endedOn ? this.day(dto.endedOn, 'endedOn') : null;
    assertPeriod(startedOn, endedOn, dto.ending ?? null);
    return this.unique('There is already a period from this day, or one that has not ended', () =>
      this.prisma.$transaction(async (tx) => {
        await this.assertOpen(tx, userId);
        const row = await tx.tryingPeriod.create({ data: { userId, startedOn, endedOn, ending: dto.ending ?? null, ...(channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry) } });
        await this.audit(tx, userId, AuditAction.CREATE, row.id, 'trying_period_created');
        await recordIdempotency(tx, claim, row.id);
        return tryingResponse(row);
      }),
    );
  }

  async updateTrying(userId: string, id: string, dto: UpdateTryingPeriodDto) {
    const data: Prisma.TryingPeriodUncheckedUpdateInput = {
      ...(dto.startedOn !== undefined ? { startedOn: this.day(dto.startedOn, 'startedOn') } : {}),
      ...(dto.endedOn !== undefined ? { endedOn: dto.endedOn === null ? null : this.day(dto.endedOn, 'endedOn') } : {}),
      // taking the end away takes its ending with it
      ...(dto.ending !== undefined ? { ending: dto.ending } : dto.endedOn === null ? { ending: null } : {}),
    };
    const changedFields = changes(data, dto);
    return this.unique('There is already a period from this day, or one that has not ended', () =>
      this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "TryingPeriod" WHERE "id" = ${id} AND "userId" = ${userId} FOR UPDATE`;
        const existing = await tx.tryingPeriod.findFirst({ where: { id, userId } });
        if (!existing) throw new NotFoundException('Record not found');
        assertPeriod(
          (data.startedOn as Date | undefined) ?? existing.startedOn,
          data.endedOn === undefined ? existing.endedOn : (data.endedOn as Date | null),
          data.ending === undefined ? existing.ending : (data.ending as string | null),
        );
        await preparePatientRevision(tx, { actorId: userId, existing, request: dto, changedFields });
        const row = await tx.tryingPeriod.update({ where: { id }, data });
        await this.audit(tx, userId, AuditAction.UPDATE, id, 'trying_period_updated');
        return tryingResponse(row);
      }),
    );
  }

  async deleteTrying(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      if ((await tx.tryingPeriod.deleteMany({ where: { id, userId } })).count === 0) throw new NotFoundException('Record not found');
      await this.audit(tx, userId, AuditAction.DELETE, id, 'trying_period_deleted');
      return { id, deleted: true };
    });
  }

  // ---- pregnancy tests

  async listTests(userId: string, query: ListFertilityRecordsDto) {
    const limit = query.limit ?? 50;
    const before = query.before === undefined ? null : parseCalendarDate(query.before, 'before')!;
    const rows = await this.prisma.pregnancyTest.findMany({ where: { userId, ...(before ? { day: { lt: before } } : {}) }, orderBy: { day: 'desc' }, take: limit + 1 });
    const data = rows.slice(0, limit).map(testResponse);
    return { data, nextBefore: rows.length > limit ? data[data.length - 1].day : null };
  }

  async getTest(userId: string, id: string) {
    const row = await this.prisma.pregnancyTest.findFirst({ where: { id, userId } });
    if (!row) throw new NotFoundException('Record not found');
    return testResponse(row);
  }

  async createTest(userId: string, dto: CreatePregnancyTestDto, claim?: IdempotencyClaim, channel: 'FORM' | 'TEXT' = 'FORM') {
    const day = this.day(dto.day, 'day');
    return this.unique('There is already a test for this day', () =>
      this.prisma.$transaction(async (tx) => {
        await this.assertOpen(tx, userId);
        const row = await tx.pregnancyTest.create({ data: { userId, day, result: dto.result, ...(channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry) } });
        await this.audit(tx, userId, AuditAction.CREATE, row.id, 'pregnancy_test_created');
        await recordIdempotency(tx, claim, row.id);
        return testResponse(row);
      }),
    );
  }

  async updateTest(userId: string, id: string, dto: UpdatePregnancyTestDto) {
    const data: Prisma.PregnancyTestUncheckedUpdateInput = {
      ...(dto.day !== undefined ? { day: this.day(dto.day, 'day') } : {}),
      ...(dto.result !== undefined ? { result: dto.result } : {}),
    };
    const changedFields = changes(data, dto);
    return this.unique('There is already a test for this day', () =>
      this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "PregnancyTest" WHERE "id" = ${id} AND "userId" = ${userId} FOR UPDATE`;
        const existing = await tx.pregnancyTest.findFirst({ where: { id, userId } });
        if (!existing) throw new NotFoundException('Record not found');
        await preparePatientRevision(tx, { actorId: userId, existing, request: dto, changedFields });
        const row = await tx.pregnancyTest.update({ where: { id }, data });
        await this.audit(tx, userId, AuditAction.UPDATE, id, 'pregnancy_test_updated');
        return testResponse(row);
      }),
    );
  }

  async deleteTest(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      if ((await tx.pregnancyTest.deleteMany({ where: { id, userId } })).count === 0) throw new NotFoundException('Record not found');
      await this.audit(tx, userId, AuditAction.DELETE, id, 'pregnancy_test_deleted');
      return { id, deleted: true };
    });
  }

  // ---- the optional attempts log (D6): off until she turns it on

  async listAttempts(userId: string, query: ListFertilityRecordsDto) {
    const limit = query.limit ?? 50;
    const before = query.before === undefined ? null : parseCalendarDate(query.before, 'before')!;
    const enabled = (await this.prisma.fertilityLogSetting.count({ where: { userId } })) > 0;
    const rows = await this.prisma.attemptDay.findMany({ where: { userId, ...(before ? { day: { lt: before } } : {}) }, orderBy: { day: 'desc' }, take: limit + 1 });
    const data = rows.slice(0, limit).map(attemptResponse);
    return { enabled, data, nextBefore: rows.length > limit ? data[data.length - 1].day : null };
  }

  /** Whether her attempts log is on. Conversation never turns it on: that choice is hers, in her fertility settings. */
  async attemptLogOn(userId: string): Promise<boolean> {
    return (await this.prisma.fertilityLogSetting.count({ where: { userId } })) > 0;
  }

  async setAttemptLog(userId: string, enabled: boolean) {
    return this.prisma.$transaction(async (tx) => {
      if (enabled) {
        await this.assertOpen(tx, userId);
        await tx.fertilityLogSetting.upsert({ where: { userId }, update: {}, create: { userId } });
      } else {
        // turning it off stops new entries; what she logged stays until she deletes it (R8)
        await tx.fertilityLogSetting.deleteMany({ where: { userId } });
      }
      return { enabled };
    });
  }

  async createAttempt(userId: string, dto: CreateAttemptDayDto, claim?: IdempotencyClaim, channel: 'FORM' | 'TEXT' = 'FORM') {
    const day = this.day(dto.day, 'day');
    return this.unique('There is already an entry for this day', () =>
      this.prisma.$transaction(async (tx) => {
        await this.assertOpen(tx, userId);
        // locked so that turning the log off and adding cannot pass each other (R6)
        const on = await tx.$queryRaw<unknown[]>`SELECT "userId" FROM "FertilityLogSetting" WHERE "userId" = ${userId} FOR UPDATE`;
        if (on.length === 0) throw new ConflictException('The attempts log is off');
        const row = await tx.attemptDay.create({ data: { userId, day, ...(channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry) } });
        await this.audit(tx, userId, AuditAction.CREATE, row.id, 'attempt_day_created');
        await recordIdempotency(tx, claim, row.id);
        return attemptResponse(row);
      }),
    );
  }

  async getAttempt(userId: string, id: string) {
    const row = await this.prisma.attemptDay.findFirst({ where: { id, userId } });
    if (!row) throw new NotFoundException('Record not found');
    return attemptResponse(row);
  }

  async deleteAttempt(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      if ((await tx.attemptDay.deleteMany({ where: { id, userId } })).count === 0) throw new NotFoundException('Record not found');
      await this.audit(tx, userId, AuditAction.DELETE, id, 'attempt_day_deleted');
      return { id, deleted: true };
    });
  }

  /** Every entry at once (R8). */
  async deleteAllAttempts(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.attemptDay.deleteMany({ where: { userId } });
      await this.audit(tx, userId, AuditAction.DELETE, userId, 'attempt_log_deleted');
      return { deleted: count };
    });
  }

  // ---- documents linked to the journey (D4)

  async listDocuments(userId: string) {
    const rows = await this.prisma.fertilityDocument.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { documentId: true, aboutPartner: true, document: { select: { type: true, status: true, uploadedAt: true } } },
      take: 200,
    });
    return { data: rows.map((row) => ({ documentId: row.documentId, aboutPartner: row.aboutPartner, ...row.document })) };
  }

  async linkDocument(userId: string, documentId: string, aboutPartner: boolean) {
    return this.prisma.$transaction(async (tx) => {
      await this.assertOpen(tx, userId);
      await tx.$queryRaw`SELECT "id" FROM "MedicalDocument" WHERE "id" = ${documentId} FOR UPDATE`;
      // another account's document answers as a missing one
      if (!(await tx.medicalDocument.findFirst({ where: { id: documentId, userId }, select: { id: true } }))) throw new NotFoundException('Medical document not found');
      if (aboutPartner) {
        const used =
          (await tx.laboratoryResult.count({ where: { sourceDocumentId: documentId } })) +
          (await tx.medicalCondition.count({ where: { sourceDocumentId: documentId } })) +
          (await tx.medication.count({ where: { prescriptionDocumentId: documentId } }));
        if (used > 0) throw new ConflictException('Values from this document are already in your records. Remove them first.');
        // questions found in it are not asked
        await tx.documentConditionMention.deleteMany({ where: { documentId, answer: null } });
      }
      await tx.fertilityDocument.upsert({ where: { documentId }, update: { aboutPartner }, create: { userId, documentId, aboutPartner } });
      await this.audit(tx, userId, AuditAction.UPDATE, documentId, 'fertility_document_linked');
      return { documentId, aboutPartner };
    });
  }

  async unlinkDocument(userId: string, documentId: string) {
    return this.prisma.$transaction(async (tx) => {
      if ((await tx.fertilityDocument.deleteMany({ where: { documentId, userId } })).count === 0) throw new NotFoundException('Medical document not found');
      await this.audit(tx, userId, AuditAction.UPDATE, documentId, 'fertility_document_unlinked');
      return { documentId, linked: false };
    });
  }

  // ----

  private async assertOpen(tx: Tx, userId: string) {
    if (!(await this.modules.isEnabled(tx, userId, 'fertility'))) throw new NotFoundException('Module not found');
  }

  /** A real calendar day, from 1900, that has already begun somewhere on Earth. */
  private day(value: string, field: string): Date {
    const day = parseCalendarDate(value, field)!;
    if (day.getUTCFullYear() < 1900) throw new BadRequestException(`${field} must not be before 1900`);
    if (value > new Date(this.now().getTime() + 14 * HOUR_MS).toISOString().slice(0, 10)) throw new BadRequestException(`${field} must not be in the future`);
    return day;
  }

  private async unique<T>(message: string, write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException(message);
      throw error;
    }
  }

  /** The act only: no date, result or ending (R1). */
  private audit(tx: Tx, userId: string, action: AuditAction, resourceId: string, operation: string) {
    return this.audits.record({ subjectId: userId, actorId: userId, action, resourceType: 'FERTILITY_RECORD', resourceId, metadata: { operation } }, tx);
  }
}

function assertPeriod(startedOn: Date, endedOn: Date | null, ending: string | null): void {
  if (endedOn && endedOn < startedOn) throw new BadRequestException('endedOn must not be before startedOn');
  if (ending !== null && !endedOn) throw new BadRequestException('ending needs endedOn');
}

/** A change says what it was based on (R3), and changes something. */
function changes(data: object, request: RevisionRequestDto): string[] {
  if (request.expectedRevision === undefined) throw new BadRequestException('expectedRevision is required');
  const fields = Object.keys(data);
  if (fields.length === 0) throw new BadRequestException('At least one field must be supplied');
  return fields;
}
