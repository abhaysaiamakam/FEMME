import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, Prisma } from '../../generated/prisma/client.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { withRevisionMarker } from '../health-records/record-markers.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import type { AddPainDetailDto, PainDetailsDto, UpdatePainDetailDto } from './dto/pain.dto.js';
import { PainAccessService } from './pain-access.service.js';
import { PAIN_LISTS_VERSION } from './pain-lists.js';

export const PAIN_CODES = ['PELVIC_PAIN', 'CRAMPS'];
const RESOURCE = 'PAIN_DETAIL';
const INCLUDE = { medicines: { orderBy: { createdAt: 'asc' } } } satisfies Prisma.PainDetailInclude;

function view(row: Prisma.PainDetailGetPayload<{ include: typeof INCLUDE }>) {
  const { medicines, ...detail } = row;
  return { ...withRevisionMarker(detail), medicines: medicines.map(withRevisionMarker) };
}

/** The fields she sent; one she left out is not touched. */
const columns = (details: PainDetailsDto | undefined) => Object.fromEntries(Object.entries(details ?? {}).filter(([, value]) => value !== undefined)) as Partial<PainDetailsDto>;

/**
 * What a pelvic pain or cramps record of hers was like (M10.6/M10.7, D2, D3). The record keeps the date, strength and
 * place. Owner only, including pain with sex, opening the bowels and passing urine, which no share can read.
 */
@Injectable()
export class PainDetailsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: PainAccessService,
  ) {}

  async add(userId: string, symptomEntryId: string, dto: AddPainDetailDto, claim?: IdempotencyClaim) {
    try {
      return await this.prisma.$transaction((tx) => this.addWithin(tx, userId, symptomEntryId, dto, claim));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('This record already has its details');
      throw error;
    }
  }

  /** The same, in the caller's transaction: a pain and its details written together (M13.10, conversation). `channel` says how she gave them. */
  async addWithin(tx: Prisma.TransactionClient, userId: string, symptomEntryId: string, dto: AddPainDetailDto, claim?: IdempotencyClaim, channel: 'FORM' | 'TEXT' = 'FORM') {
    await this.access.assertOpen(tx, userId);
    const [symptom] = await tx.$queryRaw<Array<{ termCode: string | null; duplicateOfId: string | null }>>`
      SELECT "termCode", "duplicateOfId" FROM "SymptomEntry" WHERE "id" = ${symptomEntryId} AND "userId" = ${userId} FOR UPDATE`;
    if (!symptom) throw new NotFoundException('Pain not found');
    if (!PAIN_CODES.includes(symptom.termCode ?? '') || symptom.duplicateOfId !== null) throw new BadRequestException('These details belong to pelvic pain or cramps');
    const given = columns(dto.details);
    const row = await tx.painDetail.create({ data: { ...given, userId, symptomEntryId, listsVersion: PAIN_LISTS_VERSION, ...(channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry) } });
    await this.access.record(tx, userId, AuditAction.CREATE, RESOURCE, row.id, 'pain_detail_added', Object.keys(given));
    await recordIdempotency(tx, claim, row.id);
    return this.read(tx, userId, row.id);
  }

  async get(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.access.assertOpen(tx, userId);
      return this.read(tx, userId, id);
    });
  }

  async update(userId: string, id: string, dto: UpdatePainDetailDto) {
    const data = columns(dto.details);
    const changedFields = Object.keys(data);
    if (changedFields.length === 0) throw new BadRequestException('At least one field must be supplied');
    return this.prisma.$transaction(async (tx) => {
      await this.access.assertOpen(tx, userId);
      const existing = await this.locked(tx, userId, id);
      await preparePatientRevision(tx, { actorId: userId, existing, request: dto, changedFields });
      await tx.painDetail.update({ where: { id }, data: { ...data, listsVersion: PAIN_LISTS_VERSION } });
      await this.access.record(tx, userId, AuditAction.UPDATE, RESOURCE, id, 'pain_detail_updated', changedFields);
      return this.read(tx, userId, id);
    });
  }

  /** Removes the details and their medicine links; the pain record and the doses stay. */
  async remove(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.access.assertOpen(tx, userId);
      await this.locked(tx, userId, id);
      await tx.painDetail.delete({ where: { id } });
      await this.access.record(tx, userId, AuditAction.DELETE, RESOURCE, id, 'pain_detail_removed');
      return { id, deleted: true };
    });
  }

  private async locked(tx: Prisma.TransactionClient, userId: string, id: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "PainDetail" WHERE "id" = ${id} AND "userId" = ${userId} FOR UPDATE`;
    if (rows.length === 0) throw new NotFoundException('Pain record not found');
    return tx.painDetail.findUniqueOrThrow({ where: { id } });
  }

  private async read(tx: Prisma.TransactionClient, userId: string, id: string) {
    const row = await tx.painDetail.findFirst({ where: { id, userId }, include: INCLUDE });
    if (!row) throw new NotFoundException('Pain record not found');
    return view(row);
  }
}
