import { BadRequestException, ConflictException, ForbiddenException, GoneException, HttpStatus, Injectable, NotFoundException, StreamableFile } from '@nestjs/common';

import { PrismaService } from '../../../database/prisma/prisma.service.js';
import { AuditAction, Prisma, type ExportRequest } from '../../../generated/prisma/client.js';
import { AuditService } from '../../audit/audit.service.js';
import { ListHealthTimelineDto } from '../../health-timeline/dto/list-health-timeline.dto.js';
import { HealthTimelineService } from '../../health-timeline/health-timeline.service.js';
import { recordIdempotency, type IdempotencyClaim } from '../../idempotency/idempotency.service.js';
import { OutboxService } from '../../outbox/outbox.service.js';
import { LocalPrivateStorageService } from '../../private-storage/local-private-storage.service.js';
import type { CreateExportDto } from './dto/create-export.dto.js';
import { EXPORT_REQUESTED_EVENT } from './export.constants.js';
import { IdentityConfirmationService } from './identity-confirmation.service.js';

const response = (row: ExportRequest) => ({
  id: row.id,
  scope: row.scope,
  // an export past its time is over, whether or not it has been cleared away yet
  status: row.status === 'READY' && row.expiresAt! <= new Date() ? 'EXPIRED' : row.status,
  filters: row.filters,
  createdAt: row.createdAt,
  expiresAt: row.expiresAt,
  sizeBytes: row.sizeBytes === null ? null : Number(row.sizeBytes),
  sha256: row.artefactSha256,
  failureCode: row.failureCode,
});

/**
 * Her export requests (M2.7 stage B). Every operation names the subject and the actor, who today must be the same
 * person (ADR-070). No staff route and no share reaches an export.
 */
@Injectable()
export class ExportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly storage: LocalPrivateStorageService,
    private readonly identity: IdentityConfirmationService,
    private readonly timeline: HealthTimelineService,
  ) {}

  async request(actorId: string, subjectId: string, dto: CreateExportDto, claim?: IdempotencyClaim) {
    this.assertOwner(actorId, subjectId);
    if (dto.filters !== undefined && dto.scope !== 'TIMELINE') throw new BadRequestException('Filters apply to a timeline export only');
    await this.identity.confirm(actorId, dto.password, 'export_request');
    // Filters the timeline would refuse are refused now, not after the job has started.
    if (dto.scope === 'TIMELINE') await this.timeline.listTimeline(subjectId, Object.assign(new ListHealthTimelineDto(), dto.filters ?? {}, { limit: 1 }));
    await this.clearExpired(subjectId);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const row = await tx.exportRequest.create({
          data: { userId: subjectId, requestedById: actorId, scope: dto.scope, ...(dto.filters ? { filters: JSON.parse(JSON.stringify(dto.filters)) as Prisma.InputJsonObject } : {}) },
        });
        await this.outbox.enqueue(tx, { type: EXPORT_REQUESTED_EVENT, dedupeKey: row.id, payload: { exportId: row.id } });
        await this.record(tx, actorId, row, AuditAction.EXPORT, 'export_requested');
        await recordIdempotency(tx, claim, row.id);
        return response(row);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException({ statusCode: HttpStatus.CONFLICT, error: 'EXPORT_ALREADY_IN_PROGRESS', message: 'An export is already being prepared. Wait for it or cancel it.' });
      }
      throw error;
    }
  }

  async list(actorId: string, subjectId: string) {
    this.assertOwner(actorId, subjectId);
    const rows = await this.prisma.exportRequest.findMany({ where: { userId: subjectId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 50 });
    return { data: rows.map(response) };
  }

  async get(actorId: string, subjectId: string, id: string) {
    this.assertOwner(actorId, subjectId);
    return response(await this.own(subjectId, id));
  }

  async download(actorId: string, subjectId: string, id: string, password: string | undefined): Promise<StreamableFile> {
    this.assertOwner(actorId, subjectId);
    const row = await this.own(subjectId, id);
    await this.identity.confirm(actorId, password, 'export_download');
    if (row.status === 'READY' && row.expiresAt! <= new Date()) {
      await this.clearExpired(subjectId);
      throw new GoneException('This export has expired. Ask for a new one.');
    }
    if (row.status !== 'READY') {
      if (row.status === 'EXPIRED') throw new GoneException('This export has expired. Ask for a new one.');
      throw new ConflictException({ statusCode: HttpStatus.CONFLICT, error: 'EXPORT_NOT_READY', message: 'This export is not ready to download.' });
    }
    const stream = await this.storage.openExportStream(row.artefactKey!);
    await this.record(this.prisma, actorId, row, AuditAction.READ, 'export_downloaded');
    return new StreamableFile(stream, { type: 'application/zip', disposition: `attachment; filename="femme-export-${row.id}.zip"`, length: Number(row.sizeBytes) });
  }

  /** Cancels a pending export or removes a finished one, with its file. Safe to repeat. */
  async remove(actorId: string, subjectId: string, id: string) {
    this.assertOwner(actorId, subjectId);
    const row = await this.own(subjectId, id);
    const updated = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.exportRequest.updateMany({
        where: { id, status: { in: ['REQUESTED', 'RUNNING', 'READY'] } },
        data: { status: 'CANCELLED', artefactKey: null },
      });
      if (changed.count === 1) await this.record(tx, actorId, row, AuditAction.DELETE, 'export_cancelled');
      return tx.exportRequest.findUniqueOrThrow({ where: { id } });
    });
    if (row.artefactKey) await this.storage.deleteExport(row.artefactKey);
    return response(updated);
  }

  /** Removes the files of exports whose time is over. A scheduled purge for everyone is stage E. */
  async clearExpired(subjectId: string): Promise<void> {
    const expired = await this.prisma.exportRequest.findMany({ where: { userId: subjectId, status: 'READY', expiresAt: { lte: new Date() } } });
    for (const row of expired) {
      await this.storage.deleteExport(row.artefactKey!);
      await this.prisma.exportRequest.updateMany({ where: { id: row.id, status: 'READY' }, data: { status: 'EXPIRED', artefactKey: null } });
    }
  }

  private assertOwner(actorId: string, subjectId: string): void {
    if (actorId !== subjectId) throw new ForbiddenException('Only she can export her data');
  }

  /** Another person's export answers exactly as one that does not exist. */
  private async own(subjectId: string, id: string): Promise<ExportRequest> {
    const row = await this.prisma.exportRequest.findFirst({ where: { id, userId: subjectId } });
    if (!row) throw new NotFoundException('Export not found');
    return row;
  }

  private record(tx: Prisma.TransactionClient, actorId: string, row: ExportRequest, action: AuditAction, operation: string) {
    return this.audit.record({ subjectId: row.userId, actorId, action, resourceType: 'DATA_EXPORT', resourceId: row.id, metadata: { operation, scope: row.scope } }, tx);
  }
}
