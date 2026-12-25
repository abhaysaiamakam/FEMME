import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { ConditionCatalogue } from '../condition-modules/condition-catalogue.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { withRevisionMarker } from '../health-records/record-markers.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import { ModuleSelectionService } from '../onboarding/module-selection.service.js';
import type { BodyAreasDto, UpdateBodyAreasDto } from './dto/skin-hair.dto.js';
import { SKIN_HAIR_LISTS_VERSION } from './pcos-lists.js';

const SKIN_HAIR_CODES = ['ACNE', 'HAIR_GROWTH', 'HAIR_LOSS'];
const RESOURCE = 'SKIN_HAIR_DETAIL';

/**
 * Where on her body an acne, hair-growth or hair-loss record of hers is (M10.4, D3, D5). The record itself keeps the date
 * and severity. No score. Owner only.
 */
@Injectable()
export class SkinHairService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalogue: ConditionCatalogue,
    private readonly selection: ModuleSelectionService,
    private readonly audit: AuditService,
  ) {}

  async add(userId: string, symptomEntryId: string, dto: BodyAreasDto, claim?: IdempotencyClaim) {
    try {
      return await this.prisma.$transaction((tx) => this.addWithin(tx, userId, symptomEntryId, dto, claim));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('This record already has its areas');
      throw error;
    }
  }

  /** The same, in the caller's transaction: a skin or hair record and its areas written together (M13.10, conversation). */
  async addWithin(tx: Prisma.TransactionClient, userId: string, symptomEntryId: string, dto: BodyAreasDto, claim?: IdempotencyClaim, channel: 'FORM' | 'TEXT' = 'FORM') {
    await this.assertOpen(tx, userId);
    const [symptom] = await tx.$queryRaw<Array<{ termCode: string | null; duplicateOfId: string | null }>>`
      SELECT "termCode", "duplicateOfId" FROM "SymptomEntry" WHERE "id" = ${symptomEntryId} AND "userId" = ${userId} FOR UPDATE`;
    if (!symptom) throw new NotFoundException('Symptom not found');
    if (!SKIN_HAIR_CODES.includes(symptom.termCode ?? '') || symptom.duplicateOfId !== null) {
      throw new BadRequestException('Body areas belong to acne, hair growth or hair loss');
    }
    const row = await tx.skinHairDetail.create({
      data: { userId, symptomEntryId, areas: dto.areas, listsVersion: SKIN_HAIR_LISTS_VERSION, ...(channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry) },
    });
    await this.record(tx, userId, AuditAction.CREATE, row.id, 'skin_hair_areas_added');
    await recordIdempotency(tx, claim, row.id);
    return withRevisionMarker(row);
  }

  async get(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.assertOpen(tx, userId);
      const row = await tx.skinHairDetail.findFirst({ where: { id, userId } });
      if (!row) throw new NotFoundException('Record not found');
      return withRevisionMarker(row);
    });
  }

  async update(userId: string, id: string, dto: UpdateBodyAreasDto) {
    return this.prisma.$transaction(async (tx) => {
      await this.assertOpen(tx, userId);
      const existing = await this.locked(tx, userId, id);
      await preparePatientRevision(tx, { actorId: userId, existing, request: dto, changedFields: ['areas'] });
      const row = await tx.skinHairDetail.update({ where: { id }, data: { areas: dto.areas, listsVersion: SKIN_HAIR_LISTS_VERSION } });
      await this.record(tx, userId, AuditAction.UPDATE, id, 'skin_hair_areas_updated');
      return withRevisionMarker(row);
    });
  }

  /** Removes the areas only; the symptom stays. */
  async remove(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.assertOpen(tx, userId);
      await this.locked(tx, userId, id);
      await tx.skinHairDetail.delete({ where: { id } });
      await this.record(tx, userId, AuditAction.DELETE, id, 'skin_hair_areas_removed');
      return { id, deleted: true };
    });
  }

  /** How many of her acne, hair-growth and hair-loss records name each body area: counts of what she chose from a list, for FEMME AI (M14.5). */
  async areaCounts(userId: string): Promise<{ counts: Array<[string, number]>; newestId: string | null }> {
    const open = await this.prisma.$transaction(async (tx) => {
      try {
        await this.assertOpen(tx, userId);
        return true;
      } catch {
        return false;
      }
    });
    if (!open) return { counts: [], newestId: null };
    const rows = await this.prisma.skinHairDetail.findMany({ where: { userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true, areas: true } });
    const counts = new Map<string, number>();
    for (const row of rows) for (const area of new Set(row.areas)) counts.set(area, (counts.get(area) ?? 0) + 1);
    return { counts: [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])), newestId: rows[0]?.id ?? null };
  }

  async assertOpen(tx: Prisma.TransactionClient, userId: string): Promise<void> {
    if (!this.catalogue.open('pcos') || !(await this.selection.isEnabled(tx, userId, 'pcos'))) throw new NotFoundException('Module not found');
  }

  private async locked(tx: Prisma.TransactionClient, userId: string, id: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "SkinHairDetail" WHERE "id" = ${id} AND "userId" = ${userId} FOR UPDATE`;
    if (rows.length === 0) throw new NotFoundException('Record not found');
    return tx.skinHairDetail.findUniqueOrThrow({ where: { id } });
  }

  private record(tx: Prisma.TransactionClient, userId: string, action: AuditAction, resourceId: string, operation: string) {
    return this.audit.record({ subjectId: userId, actorId: userId, action, resourceType: RESOURCE, resourceId, metadata: { operation, changedFields: ['areas'] } }, tx);
  }
}
