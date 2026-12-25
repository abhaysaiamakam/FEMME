import { InjectQueue } from '@nestjs/bullmq';
import { BadRequestException, ConflictException, HttpStatus, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';

import { PrismaService } from '../../../database/prisma/prisma.service.js';
import { AuditAction, Prisma } from '../../../generated/prisma/client.js';
import { AuditService } from '../../audit/audit.service.js';
import { findingSlotLock } from '../../findings/deletion-generation.js';
import { FindingsDataRightsService } from '../../findings/findings-data-rights.service.js';
import { ANALYSIS_RECALCULATION_QUEUE } from '../../findings/findings.constants.js';
import { includesPredictions } from '../../health-timeline/health-timeline.service.js';
import { OutboxService } from '../../outbox/outbox.service.js';
import { lockAccountData } from '../account-lock.js';
import { STORAGE_DELETE_EVENT } from './deletion.constants.js';

const CONFIRMATION = 'DELETE';
const JOB_STATES = ['waiting', 'delayed', 'prioritized', 'completed', 'failed'] as const;
const JOB_PAGE = 500;

type ExportRow = { id: string; userId: string; scope: string; filters: Record<string, unknown> | null; artefactKey: string | null };

/** She deletes one summary with every earlier version of it (M11.4 Amendments 1 and 2). Her records are untouched. */
@Injectable()
export class FindingDeletionService {
  private readonly logger = new Logger(FindingDeletionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly findings: FindingsDataRightsService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    @InjectQueue(ANALYSIS_RECALCULATION_QUEUE) private readonly analyses: Queue,
  ) {}

  async remove(userId: string, findingId: string, confirm: string) {
    if (confirm !== CONFIRMATION) throw new BadRequestException(`Type ${CONFIRMATION} to delete this summary and all its earlier versions`);
    const done = await this.prisma.$transaction((tx) => this.removeWithin(tx, userId, findingId), { timeout: 30_000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    await this.dropJobs(done.findingIds);
    return { versionsDeleted: done.versions, exportsCancelled: done.exportsCancelled, notice: 'Copies you have already downloaded are not affected.' };
  }

  private async removeWithin(tx: Prisma.TransactionClient, userId: string, findingId: string) {
    // placing a legal hold takes the same lock, so a hold is either seen here or waits for this to finish
    await lockAccountData(tx, userId);
    const slot = await tx.finding.findFirst({ where: { id: findingId, userId }, select: { analysisKey: true, findingType: true, subjectKey: true } });
    if (!slot) throw new NotFoundException('Finding not found');
    if (await tx.legalHold.count({ where: { userId, releasedAt: null } })) {
      throw new ConflictException({ statusCode: HttpStatus.CONFLICT, error: 'LEGAL_HOLD', message: 'This cannot be deleted while your account is under a legal hold.' });
    }

    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${findingSlotLock(userId, slot.analysisKey, slot.findingType, slot.subjectKey)}, 0))`;
    // calculations already started for this analysis will write nothing (Amendment 2, B3)
    await tx.findingDeletionGeneration.upsert({
      where: { userId_analysisKey: { userId, analysisKey: slot.analysisKey } },
      create: { userId, analysisKey: slot.analysisKey, generation: 1 },
      update: { generation: { increment: 1 } },
    });

    const chain = { userId, analysisKey: slot.analysisKey, findingType: slot.findingType, subjectKey: slot.subjectKey };
    const findingIds = (await tx.finding.findMany({ where: chain, select: { id: true } })).map((row) => row.id);
    if (!findingIds.length) throw new NotFoundException('Finding not found');

    let predictions = await tx.cyclePrediction.count({ where: { userId, findingId: { in: findingIds } } });
    // estimates made before findings existed have no finding to go with (Amendment 2, B2)
    if (slot.analysisKey === 'cycle-prediction' && slot.findingType === 'next-period') {
      predictions += (await tx.cyclePrediction.deleteMany({ where: { userId, findingId: null, type: 'NEXT_PERIOD' } })).count;
    }

    // the database removes only a finished event, so what is still waiting is stopped first
    const naming = Prisma.sql`"payload"->>'findingId' IN (${Prisma.join(findingIds)})`;
    await tx.$executeRaw`UPDATE "OutboxEvent" SET "status" = 'DEAD', "lockedAt" = NULL, "lockToken" = NULL, "updatedAt" = now() WHERE "status" IN ('PENDING', 'PROCESSING') AND ${naming}`;
    await tx.$executeRaw`DELETE FROM "OutboxEvent" WHERE ${naming}`;
    const versions = await this.findings.eraseSummary(userId, slot, tx);
    const cancelled = await this.cancelExports(tx, userId, predictions > 0);

    // the analysis is not named: its name can name a condition
    await this.audit.record(
      { subjectId: userId, actorId: userId, action: AuditAction.DELETE, resourceType: 'FINDING', resourceId: userId, metadata: { operation: 'finding_history_deleted', versions, exportsCancelled: cancelled } },
      tx,
    );
    return { versions, findingIds: new Set(findingIds), exportsCancelled: cancelled };
  }

  /** An export that holds what she deletes may not stay: everything, and a timeline with predictions in it. */
  private async cancelExports(tx: Prisma.TransactionClient, userId: string, hadPredictions: boolean): Promise<number> {
    // locked, so that a build marking itself ready at this moment is read as ready, with its file
    const rows = await tx.$queryRaw<ExportRow[]>`
      SELECT "id", "userId", "scope"::text AS "scope", "filters", "artefactKey" FROM "ExportRequest"
      WHERE "userId" = ${userId} AND "status" IN ('READY', 'RUNNING') FOR UPDATE`;
    const holding = rows.filter((row) => row.scope === 'ALL' || (hadPredictions && row.scope === 'TIMELINE' && includesPredictions(row.filters ?? {})));
    for (const row of holding) {
      await tx.exportRequest.update({ where: { id: row.id }, data: { status: 'CANCELLED', artefactKey: null } });
      if (row.artefactKey) {
        const object = row.artefactKey.replace(/^exports\//, '').replace(/\.zip$/, '');
        await this.outbox.enqueue(tx, { type: STORAGE_DELETE_EVENT, dedupeKey: `export-${row.id}`, payload: { exportObject: object } });
      }
      await this.audit.record(
        { subjectId: userId, actorId: userId, action: AuditAction.DELETE, resourceType: 'DATA_EXPORT', resourceId: row.id, metadata: { operation: 'export_cancelled', scope: row.scope } },
        tx,
      );
    }
    return holding.length;
  }

  /** Queued recalculations of what is gone. Any that stays finds nothing and ends, so a failure here is not hers. */
  private async dropJobs(findingIds: ReadonlySet<string>): Promise<void> {
    try {
      const found: Job[] = [];
      for (let start = 0; ; start += JOB_PAGE) {
        const jobs = await this.analyses.getJobs([...JOB_STATES], start, start + JOB_PAGE - 1);
        found.push(...jobs.filter((job) => job && findingIds.has((job.data as { findingId?: string } | null)?.findingId ?? '')));
        if (jobs.length < JOB_PAGE) break;
      }
      for (const job of found) await job.remove().catch(() => undefined);
    } catch {
      this.logger.warn({ msg: 'queued jobs of deleted findings could not be removed' });
    }
  }
}
