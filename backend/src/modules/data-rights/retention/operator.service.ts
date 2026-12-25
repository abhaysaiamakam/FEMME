import { ConflictException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../../database/prisma/prisma.service.js';
import { AuditAction, Prisma } from '../../../generated/prisma/client.js';
import { AuditService } from '../../audit/audit.service.js';
import { STORAGE_DELETE_EVENT } from '../deletion/deletion.constants.js';
import { subjectHash } from '../deletion/erasure.service.js';
import { LEGAL_BASIS, RETENTION_POLICIES, RETENTION_POLICY_VERSION } from './retention.policies.js';
import { lockAccountData } from '../account-lock.js';

const PAGE = 100;

const holdResponse = (row: { id: string; userId: string | null; reason: string; placedById: string; placedAt: Date; releasedById: string | null; releasedAt: Date | null; releaseReason: string | null }) => ({
  id: row.id,
  userId: row.userId,
  reason: row.reason,
  placedById: row.placedById,
  placedAt: row.placedAt,
  releasedById: row.releasedById,
  releasedAt: row.releasedAt,
  releaseReason: row.releaseReason,
});

/**
 * The operator side (GOV-017, D14, D16): what stage export and deletion jobs are in, never what is in them, and legal
 * holds. No route here reads an export, a filter, a file name, an email address or a health value.
 */
@Injectable()
export class DataRightsOperatorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async exports(staffId: string) {
    const [rows, counts] = await Promise.all([
      this.prisma.exportRequest.findMany({
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: PAGE,
        select: { id: true, userId: true, scope: true, status: true, attempts: true, failureCode: true, sizeBytes: true, createdAt: true, expiresAt: true },
      }),
      this.prisma.exportRequest.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);
    await this.looked(staffId, 'exports');
    return { counts: Object.fromEntries(counts.map((row) => [row.status, row._count._all])), data: rows.map((row) => ({ ...row, sizeBytes: row.sizeBytes === null ? null : Number(row.sizeBytes) })) };
  }

  async deletions(staffId: string) {
    const [rows, counts, stuckFiles] = await Promise.all([
      this.prisma.deletionRequest.findMany({
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: PAGE,
        select: { id: true, userId: true, kind: true, status: true, effectiveAt: true, createdAt: true, cancelledAt: true, completedAt: true, progress: true, storageKeys: true },
      }),
      this.prisma.deletionRequest.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.outboxEvent.count({ where: { type: STORAGE_DELETE_EVENT, status: 'DEAD' } }),
    ]);
    await this.looked(staffId, 'deletions');
    return {
      counts: Object.fromEntries(counts.map((row) => [row.status, row._count._all])),
      /** Document files whose removal has given up and needs a person. */
      documentFilesNotRemoved: stuckFiles,
      data: rows.map(({ storageKeys, progress, ...row }) => {
        const state = progress as Record<string, string>;
        return { ...row, filesRemaining: storageKeys.length, blockedBy: state.blockedBy ?? null, failure: state.verificationFailed ? 'VERIFICATION_FAILED' : (state.failedWith ?? null) };
      }),
    };
  }

  async retention(staffId: string) {
    const latest = await this.prisma.retentionRun.findMany({ distinct: ['category'], orderBy: [{ category: 'asc' }, { ranAt: 'desc' }] });
    const byPolicy = new Map(latest.map((row) => [row.category, row]));
    await this.looked(staffId, 'retention');
    return {
      version: RETENTION_POLICY_VERSION,
      legalBasis: LEGAL_BASIS,
      policies: RETENTION_POLICIES.map((value) => {
        const run = byPolicy.get(value.id);
        return {
          id: value.id, what: value.what, category: value.category, keepForSeconds: value.keepFor === null ? null : value.keepFor / 1000, from: value.from,
          lastRun: run ? { ranAt: run.ranAt, purgedCount: run.purgedCount, succeeded: run.succeeded, failureCode: run.failureCode } : null,
        };
      }),
    };
  }

  async holds(staffId: string) {
    const rows = await this.prisma.legalHold.findMany({ orderBy: [{ placedAt: 'desc' }, { id: 'desc' }], take: PAGE });
    await this.looked(staffId, 'holds');
    return { data: rows.map(holdResponse) };
  }

  async place(staffId: string, userId: string, reason: string) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        if (!(await tx.user.count({ where: { id: userId } }))) throw new NotFoundException('Account not found');
        // M11.4: a deletion that has started finishes first; one that starts now sees the hold.
        await lockAccountData(tx, userId);
        const hold = await tx.legalHold.create({ data: { userId, subjectHash: subjectHash(userId), placedById: staffId, reason } });
        await this.record(tx, staffId, userId, hold.id, 'legal_hold_placed');
        return holdResponse(hold);
      });
    } catch (error) {
      // the account was erased while the hold was being placed
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') throw new NotFoundException('Account not found');
      throw error;
    }
  }

  async release(staffId: string, holdId: string, reason: string) {
    return this.prisma.$transaction(async (tx) => {
      const hold = await tx.legalHold.findUnique({ where: { id: holdId } });
      if (!hold) throw new NotFoundException('Hold not found');
      const changed = await tx.legalHold.updateMany({ where: { id: holdId, releasedAt: null }, data: { releasedAt: new Date(), releasedById: staffId, releaseReason: reason } });
      if (changed.count !== 1) throw new ConflictException({ statusCode: HttpStatus.CONFLICT, error: 'HOLD_ALREADY_RELEASED', message: 'This hold was already released.' });
      await this.record(tx, staffId, hold.userId, holdId, 'legal_hold_released');
      return holdResponse(await tx.legalHold.findUniqueOrThrow({ where: { id: holdId } }));
    });
  }

  private async looked(staffId: string, view: string): Promise<void> {
    await this.audit.record({ subjectId: null, staffActorId: staffId, action: AuditAction.READ, resourceType: 'DATA_RIGHTS_OPERATIONS', metadata: { operation: 'data_rights_viewed', view } });
  }

  /** The reason stays on the hold itself; the audit event holds ids only. */
  private record(tx: Prisma.TransactionClient, staffId: string, subjectId: string | null, holdId: string, operation: string) {
    return this.audit.record({ subjectId, staffActorId: staffId, action: AuditAction.UPDATE, resourceType: 'LEGAL_HOLD', resourceId: holdId, metadata: { operation } }, tx);
  }
}
