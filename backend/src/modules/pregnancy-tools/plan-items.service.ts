import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, Prisma, type PlanItemKind } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { withRevisionMarker } from '../health-records/record-markers.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import type { CreatePlanItemDto, UpdatePlanItemDto } from './pregnancy-tools.dto.js';

export const MAX_PLAN_ITEMS = 300;

/** A starting hospital bag list: everyday things only, offered once and editable. It is not a recommendation about her care. */
export const DEFAULT_CHECKLIST: ReadonlyArray<readonly [string, string]> = [
  ['Documents', 'Maternity notes and any scan or test reports'], ['Documents', 'Photo ID and contact numbers'],
  ['For labour', 'Comfortable clothes'], ['For labour', 'Lip balm and hair ties'], ['For labour', 'Snacks and a water bottle'],
  ['After the birth', 'Nightwear and a dressing gown'], ['After the birth', 'Maternity pads and underwear'], ['After the birth', 'Toiletries'],
  ['For the baby', 'Baby clothes and nappies'], ['For the baby', 'A blanket and a hat'], ['For the baby', 'A car seat for the journey home'],
  ['Other', 'Phone and charger'],
];

type Row = Prisma.PlanItemGetPayload<object>;
const response = (row: Row) =>
  withRevisionMarker({
    id: row.id, pregnancyId: row.pregnancyId, kind: row.kind, section: row.section, text: row.text, done: row.done, position: row.position, createdAt: row.createdAt,
    source: row.source, verification: row.verification, inputChannel: row.inputChannel, revision: row.revision, lastCorrectedAt: row.lastCorrectedAt,
  });

/** Her hospital bag checklist and her birth plan (H3). Her own lines; a default checklist is offered once and never imposed. */
@Injectable()
export class PlanItemsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audits: AuditService,
  ) {}

  /** Her newest ongoing pregnancy, or null. */
  async ongoingPregnancyId(userId: string): Promise<string | null> {
    return (await this.prisma.pregnancy.findFirst({ where: { userId, status: 'ONGOING' }, orderBy: { createdAt: 'desc' }, select: { id: true } }))?.id ?? null;
  }

  async list(userId: string, pregnancyId: string, kind?: PlanItemKind) {
    await this.assertHers(this.prisma, userId, pregnancyId);
    const rows = await this.prisma.planItem.findMany({ where: { userId, pregnancyId, ...(kind ? { kind } : {}) }, orderBy: [{ kind: 'asc' }, { section: 'asc' }, { position: 'asc' }, { id: 'asc' }] });
    return { data: rows.map(response) };
  }

  async get(userId: string, pregnancyId: string, id: string) {
    const row = await this.prisma.planItem.findFirst({ where: { id, userId, pregnancyId } });
    if (!row) throw new NotFoundException('Record not found');
    return response(row);
  }

  async create(userId: string, pregnancyId: string, dto: CreatePlanItemDto, claim?: IdempotencyClaim) {
    return this.prisma.$transaction(async (tx) => {
      await this.assertHers(tx, userId, pregnancyId);
      const held = await tx.planItem.count({ where: { userId, pregnancyId } });
      if (held >= MAX_PLAN_ITEMS) throw new ConflictException('This pregnancy already holds as many lines as are allowed');
      const row = await tx.planItem.create({ data: { userId, pregnancyId, kind: dto.kind, section: dto.section, text: dto.text, position: Math.min(held, 1000), ...WORKFLOW_PROVENANCE.patientStructuredEntry } });
      await this.audit(tx, userId, AuditAction.CREATE, row.id, 'plan_item_created');
      await recordIdempotency(tx, claim, row.id);
      return response(row);
    });
  }

  /** Offers the default checklist once: refused when she already has any checklist line. */
  async addDefaults(userId: string, pregnancyId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.assertHers(tx, userId, pregnancyId);
      if ((await tx.planItem.count({ where: { userId, pregnancyId, kind: 'CHECKLIST' } })) > 0) throw new ConflictException('This pregnancy already has a checklist');
      const rows: Row[] = [];
      for (const [index, [section, text]] of DEFAULT_CHECKLIST.entries()) {
        rows.push(await tx.planItem.create({ data: { userId, pregnancyId, kind: 'CHECKLIST', section, text, position: index, ...WORKFLOW_PROVENANCE.patientStructuredEntry } }));
      }
      await this.audit(tx, userId, AuditAction.CREATE, pregnancyId, 'plan_items_defaults_added');
      return { data: rows.map(response) };
    });
  }

  async update(userId: string, pregnancyId: string, id: string, dto: UpdatePlanItemDto) {
    if (dto.expectedRevision === undefined) throw new BadRequestException('expectedRevision is required');
    const fields = (['done', 'text', 'section'] as const).filter((name) => dto[name] != null);
    if (fields.length === 0) throw new BadRequestException('At least one field must be supplied');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "PlanItem" WHERE "id" = ${id} AND "userId" = ${userId} AND "pregnancyId" = ${pregnancyId} FOR UPDATE`;
      const existing = await tx.planItem.findFirst({ where: { id, userId, pregnancyId } });
      if (!existing) throw new NotFoundException('Record not found');
      await preparePatientRevision(tx, { actorId: userId, existing, request: dto, changedFields: [...fields] });
      const row = await tx.planItem.update({ where: { id }, data: { ...(dto.done != null ? { done: dto.done } : {}), ...(dto.text != null ? { text: dto.text } : {}), ...(dto.section != null ? { section: dto.section } : {}) } });
      await this.audit(tx, userId, AuditAction.UPDATE, id, 'plan_item_updated');
      return response(row);
    });
  }

  async remove(userId: string, pregnancyId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      if ((await tx.planItem.deleteMany({ where: { id, userId, pregnancyId } })).count === 0) throw new NotFoundException('Record not found');
      await this.audit(tx, userId, AuditAction.DELETE, id, 'plan_item_deleted');
      return { id, deleted: true };
    });
  }

  private async assertHers(db: Prisma.TransactionClient | PrismaService, userId: string, pregnancyId: string): Promise<void> {
    if (!(await db.pregnancy.findFirst({ where: { id: pregnancyId, userId }, select: { id: true } }))) throw new NotFoundException('Record not found');
  }

  /** The act only: no text. */
  private audit(tx: Prisma.TransactionClient, userId: string, action: AuditAction, resourceId: string, operation: string) {
    return this.audits.record({ subjectId: userId, actorId: userId, action, resourceType: 'PLAN_ITEM', resourceId, metadata: { operation } }, tx);
  }
}
