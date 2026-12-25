import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { ContentServingService } from '../governance/content-serving.service.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { withProvenance } from '../health-records/record-markers.js';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import type { CreateMovementSessionDto } from './pregnancy-tools.dto.js';
import { timedRange } from './timed-instants.js';
import { guidanceFor, MOVEMENTS_GUIDANCE_KEY } from './urgent-guidance.js';

export const MAX_MOVEMENT_SESSIONS = 2000;
const MAX_SESSION_MINUTES = 24 * 60;

type Row = Prisma.MovementSessionGetPayload<object>;

/**
 * Her baby-movement counting sessions (H3, PRG-040). The count is hers; **nothing here ever calls a count normal, low or high.** When she says
 * she is worried, the answer always carries urgent guidance (approved wording when published, otherwise a plain fallback), and so does every
 * later read of that session.
 */
@Injectable()
export class MovementSessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audits: AuditService,
    private readonly content: ContentServingService,
  ) {}

  protected now(): Date {
    return new Date();
  }

  private async response(row: Row) {
    return withProvenance({
      id: row.id, pregnancyId: row.pregnancyId, startedAt: row.startedAt, endedAt: row.endedAt, movements: row.movements, worried: row.worried, note: row.note,
      createdAt: row.createdAt, source: row.source, verification: row.verification, inputChannel: row.inputChannel,
      guidance: row.worried ? await guidanceFor(this.content, MOVEMENTS_GUIDANCE_KEY) : null,
    });
  }

  async list(userId: string, pregnancyId: string) {
    await this.assertHers(this.prisma, userId, pregnancyId);
    const rows = await this.prisma.movementSession.findMany({ where: { userId, pregnancyId }, orderBy: [{ startedAt: 'desc' }, { id: 'desc' }], take: 200 });
    return { data: await Promise.all(rows.map((row) => this.response(row))) };
  }

  async get(userId: string, pregnancyId: string, id: string) {
    const row = await this.prisma.movementSession.findFirst({ where: { id, userId, pregnancyId } });
    if (!row) throw new NotFoundException('Record not found');
    return this.response(row);
  }

  async create(userId: string, pregnancyId: string, dto: CreateMovementSessionDto, claim?: IdempotencyClaim) {
    const range = timedRange(dto.startedAt, dto.endedAt, this.now(), MAX_SESSION_MINUTES);
    const row = await this.prisma.$transaction(async (tx) => {
      await this.assertHers(tx, userId, pregnancyId);
      if ((await tx.movementSession.count({ where: { userId, pregnancyId } })) >= MAX_MOVEMENT_SESSIONS) throw new ConflictException('This pregnancy already holds as many sessions as are allowed');
      const created = await tx.movementSession.create({ data: { userId, pregnancyId, ...range, movements: dto.movements, worried: dto.worried ?? false, note: dto.note ?? null, ...WORKFLOW_PROVENANCE.patientStructuredEntry } });
      await this.audit(tx, userId, AuditAction.CREATE, created.id, 'movement_session_created');
      await recordIdempotency(tx, claim, created.id);
      return created;
    });
    return this.response(row);
  }

  async remove(userId: string, pregnancyId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      if ((await tx.movementSession.deleteMany({ where: { id, userId, pregnancyId } })).count === 0) throw new NotFoundException('Record not found');
      await this.audit(tx, userId, AuditAction.DELETE, id, 'movement_session_deleted');
      return { id, deleted: true };
    });
  }

  private async assertHers(db: Prisma.TransactionClient | PrismaService, userId: string, pregnancyId: string): Promise<void> {
    if (!(await db.pregnancy.findFirst({ where: { id: pregnancyId, userId }, select: { id: true } }))) throw new NotFoundException('Record not found');
  }

  /** The act only: no count, no note. */
  private audit(tx: Prisma.TransactionClient, userId: string, action: AuditAction, resourceId: string, operation: string) {
    return this.audits.record({ subjectId: userId, actorId: userId, action, resourceType: 'MOVEMENT_SESSION', resourceId, metadata: { operation } }, tx);
  }
}
