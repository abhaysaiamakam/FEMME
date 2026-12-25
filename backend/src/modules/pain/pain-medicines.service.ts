import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, Prisma } from '../../generated/prisma/client.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { withRevisionMarker } from '../health-records/record-markers.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import type { LinkPainMedicineDto, UpdatePainMedicineDto } from './dto/pain.dto.js';
import { PainAccessService } from './pain-access.service.js';

const RESOURCE = 'PAIN_DETAIL_MEDICINE';

/**
 * A dose she recorded, linked to a pain record, and what she said about it (CND-END-010, 011). Her answer only: nothing
 * totals it, calls a medicine effective or warns about it.
 */
@Injectable()
export class PainMedicinesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: PainAccessService,
  ) {}

  async link(userId: string, painDetailId: string, dto: LinkPainMedicineDto, claim?: IdempotencyClaim) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.access.assertOpen(tx, userId);
        const detail = await tx.painDetail.findFirst({ where: { id: painDetailId, userId }, select: { id: true } });
        if (!detail) throw new NotFoundException('Pain record not found');
        const dose = await tx.medicationDoseLog.findFirst({ where: { id: dto.doseLogId, userId }, select: { status: true } });
        if (!dose) throw new NotFoundException('Dose not found');
        if (dose.status !== 'TAKEN') throw new BadRequestException('Only a dose she took can be linked');
        const link = await tx.painDetailMedicine.create({
          data: { userId, painDetailId, doseLogId: dto.doseLogId, response: dto.response ?? null, ...WORKFLOW_PROVENANCE.patientStructuredEntry },
        });
        await this.access.record(tx, userId, AuditAction.CREATE, RESOURCE, link.id, 'pain_medicine_linked', ['doseLogId', ...(dto.response ? ['response'] : [])]);
        await recordIdempotency(tx, claim, link.id);
        return withRevisionMarker(link);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('This dose is already linked to a pain record');
      throw error;
    }
  }

  async get(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.access.assertOpen(tx, userId);
      const link = await tx.painDetailMedicine.findFirst({ where: { id, userId } });
      if (!link) throw new NotFoundException('Medicine link not found');
      return withRevisionMarker(link);
    });
  }

  async update(userId: string, id: string, dto: UpdatePainMedicineDto) {
    return this.prisma.$transaction(async (tx) => {
      await this.access.assertOpen(tx, userId);
      const existing = await this.locked(tx, userId, id);
      await preparePatientRevision(tx, { actorId: userId, existing, request: dto, changedFields: ['response'] });
      const updated = await tx.painDetailMedicine.update({ where: { id }, data: { response: dto.response } });
      await this.access.record(tx, userId, AuditAction.UPDATE, RESOURCE, id, 'pain_medicine_updated', ['response']);
      return withRevisionMarker(updated);
    });
  }

  /** Removes the link only; the dose record stays. */
  async remove(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.access.assertOpen(tx, userId);
      await this.locked(tx, userId, id);
      await tx.painDetailMedicine.delete({ where: { id } });
      await this.access.record(tx, userId, AuditAction.DELETE, RESOURCE, id, 'pain_medicine_unlinked');
      return { id, deleted: true };
    });
  }

  private async locked(tx: Prisma.TransactionClient, userId: string, id: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "PainDetailMedicine" WHERE "id" = ${id} AND "userId" = ${userId} FOR UPDATE`;
    if (rows.length === 0) throw new NotFoundException('Medicine link not found');
    return tx.painDetailMedicine.findUniqueOrThrow({ where: { id } });
  }
}
