import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, Prisma, type AppointmentNoteKind } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { withRevisionMarker } from '../health-records/record-markers.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import type { CreateAppointmentNoteDto, UpdateAppointmentNoteDto } from './appointment-notes.dto.js';

export const MAX_NOTES_PER_APPOINTMENT = 100;

type Row = Prisma.AppointmentNoteGetPayload<object>;
export const noteResponse = (row: Row) =>
  withRevisionMarker({
    id: row.id, appointmentId: row.appointmentId, kind: row.kind, text: row.text, done: row.done, position: row.position, createdAt: row.createdAt,
    source: row.source, verification: row.verification, inputChannel: row.inputChannel, revision: row.revision, lastCorrectedAt: row.lastCorrectedAt,
  });

/**
 * Her notes about an appointment (H4 stage A, M9.6): the questions she wants to ask, what was said, what to do next, and any medicine change
 * she was told about. **Her words only.** Nothing is checked, summarised or acted on: a medicine change she notes does not change her medicines,
 * and a follow-up is not a reminder. Owner only; a note belongs to one of her own appointments.
 */
@Injectable()
export class AppointmentNotesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audits: AuditService,
  ) {}

  async list(userId: string, appointmentId: string, kind?: AppointmentNoteKind) {
    await this.assertHers(this.prisma, userId, appointmentId);
    const rows = await this.prisma.appointmentNote.findMany({ where: { userId, appointmentId, ...(kind ? { kind } : {}) }, orderBy: [{ kind: 'asc' }, { position: 'asc' }, { id: 'asc' }] });
    return { data: rows.map(noteResponse) };
  }

  async get(userId: string, appointmentId: string, id: string) {
    const row = await this.prisma.appointmentNote.findFirst({ where: { id, userId, appointmentId } });
    if (!row) throw new NotFoundException('Record not found');
    return noteResponse(row);
  }

  async create(userId: string, appointmentId: string, dto: CreateAppointmentNoteDto, claim?: IdempotencyClaim) {
    return this.prisma.$transaction(async (tx) => {
      await this.assertHers(tx, userId, appointmentId);
      const held = await tx.appointmentNote.count({ where: { userId, appointmentId } });
      if (held >= MAX_NOTES_PER_APPOINTMENT) throw new ConflictException('This appointment already holds as many notes as are allowed');
      const row = await tx.appointmentNote.create({ data: { userId, appointmentId, kind: dto.kind, text: dto.text, position: Math.min(held, 1000), ...WORKFLOW_PROVENANCE.patientStructuredEntry } });
      await this.audit(tx, userId, AuditAction.CREATE, row.id, 'appointment_note_created');
      await recordIdempotency(tx, claim, row.id);
      return noteResponse(row);
    });
  }

  async update(userId: string, appointmentId: string, id: string, dto: UpdateAppointmentNoteDto) {
    if (dto.expectedRevision === undefined) throw new BadRequestException('expectedRevision is required');
    const fields = (['done', 'text'] as const).filter((name) => dto[name] != null);
    if (fields.length === 0) throw new BadRequestException('At least one field must be supplied');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "AppointmentNote" WHERE "id" = ${id} AND "userId" = ${userId} AND "appointmentId" = ${appointmentId} FOR UPDATE`;
      const existing = await tx.appointmentNote.findFirst({ where: { id, userId, appointmentId } });
      if (!existing) throw new NotFoundException('Record not found');
      await preparePatientRevision(tx, { actorId: userId, existing, request: dto, changedFields: [...fields] });
      const row = await tx.appointmentNote.update({ where: { id }, data: { ...(dto.done != null ? { done: dto.done } : {}), ...(dto.text != null ? { text: dto.text } : {}) } });
      await this.audit(tx, userId, AuditAction.UPDATE, id, 'appointment_note_updated');
      return noteResponse(row);
    });
  }

  async remove(userId: string, appointmentId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      if ((await tx.appointmentNote.deleteMany({ where: { id, userId, appointmentId } })).count === 0) throw new NotFoundException('Record not found');
      await this.audit(tx, userId, AuditAction.DELETE, id, 'appointment_note_deleted');
      return { id, deleted: true };
    });
  }

  private async assertHers(db: Prisma.TransactionClient | PrismaService, userId: string, appointmentId: string): Promise<void> {
    if (!(await db.appointment.findFirst({ where: { id: appointmentId, userId }, select: { id: true } }))) throw new NotFoundException('Record not found');
  }

  /** The act only: no text. */
  private audit(tx: Prisma.TransactionClient, userId: string, action: AuditAction, resourceId: string, operation: string) {
    return this.audits.record({ subjectId: userId, actorId: userId, action, resourceType: 'APPOINTMENT_NOTE', resourceId, metadata: { operation } }, tx);
  }
}
