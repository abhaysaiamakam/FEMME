import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';

import { parseCalendarDate, serializeCalendarDate } from '../../common/utils/calendar-date.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, Prisma, type AppointmentKind } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { withRevisionMarker } from '../health-records/record-markers.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import { validTime, type CreateAppointmentDto, type UpdateAppointmentDto } from './pregnancy-tools.dto.js';

/** An engineering limit, not a clinical value. */
export const MAX_APPOINTMENTS = 500;

type Row = Prisma.AppointmentGetPayload<object>;

const response = (row: Row) =>
  withRevisionMarker({
    id: row.id, pregnancyId: row.pregnancyId, kind: row.kind, status: row.status, title: row.title, day: serializeCalendarDate(row.day)!,
    startTime: row.startTime, place: row.place, clinicianName: row.clinicianName, note: row.note, createdAt: row.createdAt,
    source: row.source, verification: row.verification, inputChannel: row.inputChannel, revision: row.revision, lastCorrectedAt: row.lastCorrectedAt,
  });

/**
 * Her appointments (H3, D1): antenatal, postpartum and other visits in one record. Owner only; her own words; nothing is inferred from them.
 * An appointment that names a pregnancy must name one of hers.
 */
@Injectable()
export class AppointmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audits: AuditService,
  ) {}

  /** Her planned visits from one day to another, for the proactive engine: only what it needs to say that a visit is coming (H4 stage A). */
  async upcoming(userId: string, from: Date, until: Date): Promise<Array<{ id: string; day: Date; revision: number }>> {
    return this.prisma.appointment.findMany({ where: { userId, status: 'PLANNED', day: { gte: from, lte: until } }, select: { id: true, day: true, revision: true }, orderBy: [{ day: 'asc' }, { id: 'asc' }], take: 50 });
  }

  /** The revision of each of these visits of hers that still exists, for checking that an item still rests on what it was made from. */
  async revisions(userId: string, ids: readonly string[]): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.appointment.findMany({ where: { userId, id: { in: [...ids] } }, select: { id: true, revision: true } });
    return new Map(rows.map((row) => [row.id, row.revision]));
  }

  async list(userId: string, query: { kind?: AppointmentKind; from?: string; to?: string; pregnancyId?: string }) {
    const from = query.from ? parseCalendarDate(query.from, 'from')! : undefined;
    const to = query.to ? parseCalendarDate(query.to, 'to')! : undefined;
    const rows = await this.prisma.appointment.findMany({
      where: { userId, ...(query.kind ? { kind: query.kind } : {}), ...(query.pregnancyId ? { pregnancyId: query.pregnancyId } : {}), ...(from || to ? { day: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}) },
      orderBy: [{ day: 'asc' }, { startTime: 'asc' }, { id: 'asc' }],
      take: MAX_APPOINTMENTS,
    });
    return { data: rows.map(response) };
  }

  async get(userId: string, id: string) {
    const row = await this.prisma.appointment.findFirst({ where: { id, userId } });
    if (!row) throw new NotFoundException('Record not found');
    return response(row);
  }

  async create(userId: string, dto: CreateAppointmentDto, claim?: IdempotencyClaim, channel: 'FORM' | 'TEXT' = 'FORM') {
    const day = this.day(dto.day);
    if (dto.startTime !== undefined && !validTime(dto.startTime)) throw new BadRequestException('startTime must be HH:MM');
    return this.prisma.$transaction(async (tx) => {
      if (dto.pregnancyId && !(await tx.pregnancy.findFirst({ where: { id: dto.pregnancyId, userId }, select: { id: true } }))) throw new NotFoundException('Record not found');
      if ((await tx.appointment.count({ where: { userId } })) >= MAX_APPOINTMENTS) throw new BadRequestException('You already hold as many appointments as are allowed');
      const row = await tx.appointment.create({
        data: { userId, kind: dto.kind, title: dto.title, day, startTime: dto.startTime ?? null, place: dto.place ?? null, clinicianName: dto.clinicianName ?? null, note: dto.note ?? null, pregnancyId: dto.pregnancyId ?? null, ...(channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry) },
      });
      await this.audit(tx, userId, AuditAction.CREATE, row.id, 'appointment_created');
      await recordIdempotency(tx, claim, row.id);
      return response(row);
    });
  }

  async update(userId: string, id: string, dto: UpdateAppointmentDto) {
    if (dto.expectedRevision === undefined) throw new BadRequestException('expectedRevision is required');
    const fields = (['status', 'title', 'day', 'startTime', 'place', 'clinicianName', 'note'] as const).filter((name) => dto[name] != null);
    if (fields.length === 0) throw new BadRequestException('At least one field must be supplied');
    if (dto.startTime != null && !validTime(dto.startTime)) throw new BadRequestException('startTime must be HH:MM');
    const day = dto.day == null ? undefined : this.day(dto.day);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Appointment" WHERE "id" = ${id} AND "userId" = ${userId} FOR UPDATE`;
      const existing = await tx.appointment.findFirst({ where: { id, userId } });
      if (!existing) throw new NotFoundException('Record not found');
      await preparePatientRevision(tx, { actorId: userId, existing, request: dto, changedFields: [...fields] });
      const row = await tx.appointment.update({
        where: { id },
        data: { ...(dto.status != null ? { status: dto.status } : {}), ...(dto.title != null ? { title: dto.title } : {}), ...(day !== undefined ? { day } : {}), ...(dto.startTime != null ? { startTime: dto.startTime } : {}), ...(dto.place != null ? { place: dto.place } : {}), ...(dto.clinicianName != null ? { clinicianName: dto.clinicianName } : {}), ...(dto.note != null ? { note: dto.note } : {}) },
      });
      await this.audit(tx, userId, AuditAction.UPDATE, id, 'appointment_updated');
      return response(row);
    });
  }

  async remove(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      if ((await tx.appointment.deleteMany({ where: { id, userId } })).count === 0) throw new NotFoundException('Record not found');
      await this.audit(tx, userId, AuditAction.DELETE, id, 'appointment_deleted');
      return { id, deleted: true };
    });
  }

  /** A real calendar day from 1900. An appointment may be in the future: that is its purpose. */
  private day(value: string): Date {
    const day = parseCalendarDate(value, 'day')!;
    if (day.getUTCFullYear() < 1900) throw new BadRequestException('day must not be before 1900');
    return day;
  }

  /** The act only: no title, place or name. */
  private audit(tx: Prisma.TransactionClient, userId: string, action: AuditAction, resourceId: string, operation: string) {
    return this.audits.record({ subjectId: userId, actorId: userId, action, resourceType: 'APPOINTMENT', resourceId, metadata: { operation } }, tx);
  }
}
