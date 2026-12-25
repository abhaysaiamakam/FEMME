import { createHash } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../../database/prisma/prisma.service.js';
import { Prisma, type DeletionRequest } from '../../../generated/prisma/client.js';
import { releaseVendorRequests } from '../../ai-platform/ai-vendor-requests.js';
import { EmailService } from '../../email/email.service.js';
import { OutboxService } from '../../outbox/outbox.service.js';
import { LocalPrivateStorageService } from '../../private-storage/local-private-storage.service.js';
import { DATA_RIGHTS_REGISTRY } from '../data-rights.registry.js';
import { PurgeHookRegistry } from './purge-hooks.js';

export const subjectHash = (userId: string): string => createHash('sha256').update(userId).digest('hex');

export type ErasureOutcome = 'COMPLETED' | 'BLOCKED' | 'FAILED' | 'NOTHING_TO_DO';

type Progress = Record<string, string>;

/**
 * Carries out one erasure (M2.7 stage D; D9, D11, DD-056, DD-057). The database is erased in one transaction that also
 * writes down which files remain; then the files are removed from that list; then the result is verified. A crash at any
 * point is resumed from the ledger: running it again is safe.
 */
@Injectable()
export class ErasureService {
  private readonly logger = new Logger(ErasureService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: LocalPrivateStorageService,
    private readonly email: EmailService,
    private readonly hooks: PurgeHookRegistry,
    private readonly outbox: OutboxService,
  ) {}

  async execute(requestId: string, now = new Date()): Promise<ErasureOutcome> {
    const request = await this.prisma.deletionRequest.findUnique({ where: { id: requestId } });
    if (!request || !['SCHEDULED', 'BLOCKED', 'FAILED', 'EXECUTING'].includes(request.status) || request.effectiveAt > now) return 'NOTHING_TO_DO';
    try {
      const subject = request.erasedSubjectId ?? request.userId;
      if (!subject) throw new Error('LEDGER_WITHOUT_SUBJECT');
      if (request.userId) {
        const blocked = await this.blockedBy(request.userId, now);
        if (blocked) {
          await this.mark(requestId, 'BLOCKED', { blockedBy: blocked });
          return 'BLOCKED';
        }
        if (!(await this.eraseDatabase(requestId, request.userId, now))) return 'NOTHING_TO_DO';
      }
      return await this.finish(requestId);
    } catch (error) {
      // names only: a database error could carry a value
      const name = error instanceof Error ? error.name : 'unknown';
      this.logger.error({ msg: 'erasure step failed', requestId, error: name });
      await this.mark(requestId, 'FAILED', { failedWith: name });
      return 'FAILED';
    }
  }

  /** A legal hold or break-glass access that is still open stops the erasure until it ends (D10, D14). */
  private async blockedBy(userId: string, now: Date): Promise<'LEGAL_HOLD' | 'STAFF_ACCESS_GRANT' | null> {
    if (await this.prisma.legalHold.count({ where: { userId, releasedAt: null } })) return 'LEGAL_HOLD';
    const grants = await this.prisma.staffAccessGrant.count({
      where: { subjectUserId: userId, OR: [{ status: 'PENDING_APPROVAL' }, { status: 'ACTIVE', expiresAt: { gt: now } }] },
    });
    return grants ? 'STAFF_ACCESS_GRANT' : null;
  }

  private async eraseDatabase(requestId: string, userId: string, now: Date): Promise<boolean> {
    const queued = await this.prisma.$transaction(
      async (tx) => {
        // Claimed here: a cancellation that committed first wins, and one that comes later finds nothing to cancel.
        const claimed = await tx.deletionRequest.updateMany({
          where: { id: requestId, userId, status: { in: ['SCHEDULED', 'BLOCKED', 'FAILED', 'EXECUTING'] } },
          data: { status: 'EXECUTING' },
        });
        if (claimed.count !== 1) return null;
        await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;

        const [user, documents, photos, exports, findings, extractions, consents, reports] = await Promise.all([
          tx.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } }),
          tx.medicalDocument.findMany({ where: { userId }, select: { storageKey: true } }),
          tx.pregnancyPhoto.findMany({ where: { userId }, select: { storageKey: true } }),
          tx.exportRequest.findMany({ where: { userId }, select: { id: true, artefactKey: true } }),
          tx.finding.findMany({ where: { userId }, select: { id: true } }),
          tx.documentExtraction.findMany({ where: { document: { userId } }, select: { id: true } }),
          tx.healthConsent.findMany({ where: { userId } }),
          tx.reportArtefact.findMany({ where: { userId }, select: { storageKey: true } }),
        ]);

        const hash = subjectHash(userId);
        // DD-056: what proves her consent decisions, with no account link, name, email or health content.
        if (consents.length) {
          await tx.consentEvidence.createMany({
            data: consents.map((row) => ({
              subjectHash: hash, type: row.type, purposeKey: row.purposeKey, policyVersion: row.policyVersion, policyContentSha256: row.policyContentSha256,
              decision: row.status, decidedAt: row.grantedAt ?? row.withdrawnAt ?? row.createdAt,
            })),
          });
        }

        await this.anonymiseAudit(tx, userId);

        // queued messages that name her or her findings; the database lets only finished ones be removed
        const mine = Prisma.sql`("payload" ->> 'userId' = ${userId}
          OR "payload" ->> 'findingId' IN (SELECT "id" FROM "Finding" WHERE "userId" = ${userId})
          OR "payload" ->> 'exportId' IN (SELECT "id" FROM "ExportRequest" WHERE "userId" = ${userId}))`;
        await tx.$executeRaw`UPDATE "OutboxEvent" SET "status" = 'DEAD', "lockedAt" = NULL, "lockToken" = NULL, "updatedAt" = now() WHERE "status" IN ('PENDING', 'PROCESSING') AND ${mine}`;
        await tx.$executeRaw`DELETE FROM "OutboxEvent" WHERE ${mine}`;

        const storageKeys = [...documents.map((row) => row.storageKey), ...photos.map((row) => row.storageKey), ...exports.flatMap((row) => (row.artefactKey ? [row.artefactKey] : [])), ...reports.map((row) => row.storageKey)];
        await tx.deletionRequest.update({
          where: { id: requestId },
          data: { storageKeys, erasedSubjectId: userId, requestedById: null, noticeEmail: user.email, progress: { databaseErasedAt: now.toISOString() } },
        });
        // a provider that kept something she sent is asked to delete it once this commits (M13.1, DAT-026); the event names the request only
        await releaseVendorRequests(tx, this.outbox, { userId });
        // everything else of hers goes with the account row
        await tx.user.delete({ where: { id: userId } });
        return { findingIds: new Set(findings.map((row) => row.id)), exportIds: new Set(exports.map((row) => row.id)), extractionIds: new Set(extractions.map((row) => row.id)) };
      },
      { timeout: 120_000, maxWait: 30_000 },
    );
    if (!queued) return false;
    await this.hooks.run({ userId, ...queued });
    return true;
  }

  private async clearLateTraces(userId: string): Promise<void> {
    await this.prisma.$transaction((tx) => this.anonymiseAudit(tx, userId));
    await this.hooks.run({ userId, findingIds: new Set(), exportIds: new Set(), extractionIds: new Set() });
  }

  private async anonymiseAudit(tx: Prisma.TransactionClient, userId: string): Promise<void> {
    await tx.$executeRaw`SELECT set_config('femme.account_erasure', ${userId}, true)`;
    await tx.$executeRaw`
      UPDATE "AuditEvent" SET
        "ipAddress" = CASE WHEN "actorId" = ${userId} THEN NULL ELSE "ipAddress" END,
        "userAgent" = CASE WHEN "actorId" = ${userId} THEN NULL ELSE "userAgent" END,
        "actorId" = NULLIF("actorId", ${userId}),
        "subjectId" = NULLIF("subjectId", ${userId}),
        "resourceId" = NULLIF("resourceId", ${userId}),
        "metadata" = CASE WHEN strpos("metadata"::text, ${userId}) > 0 THEN replace("metadata"::text, ${userId}, 'erased')::jsonb ELSE "metadata" END
      WHERE "actorId" = ${userId} OR "subjectId" = ${userId} OR "resourceId" = ${userId} OR strpos("metadata"::text, ${userId}) > 0`;
    await tx.$executeRaw`SELECT set_config('femme.account_erasure', '', true)`;
  }

  /** Removes the listed files, verifies, and closes the ledger keeping no identifier. */
  private async finish(requestId: string): Promise<ErasureOutcome> {
    let request: DeletionRequest = await this.prisma.deletionRequest.findUniqueOrThrow({ where: { id: requestId } });
    if (request.status === 'COMPLETED') return 'NOTHING_TO_DO';
    for (const key of request.storageKeys) request = await this.removeFile(request, key);

    const subject = request.erasedSubjectId!;
    // work already running when the account was removed may have written since
    await this.clearLateTraces(subject);
    const remaining = await this.remaining(subject);
    if (remaining.length) {
      this.logger.error({ msg: 'erasure verification found rows', requestId, tables: remaining });
      await this.mark(requestId, 'FAILED', { verificationFailed: remaining.join(',') });
      return 'FAILED';
    }

    const address = request.noticeEmail;
    await this.close(requestId);
    // the address is already gone from the ledger; a failed notice is not retried
    if (address) await this.email.sendDeletionCompletedEmail(address).catch(() => this.logger.warn({ msg: 'deletion completion notice not delivered', requestId }));
    return 'COMPLETED';
  }

  // The ledger is advanced one committed step at a time on purpose (D9): each of the writes below is a checkpoint that
  // a crashed or repeated run resumes from, so they must not be gathered into one transaction.

  private async mark(requestId: string, status: 'BLOCKED' | 'FAILED', progress: Progress): Promise<void> {
    await this.prisma.deletionRequest.updateMany({ where: { id: requestId, status: { not: 'COMPLETED' } }, data: { status, progress } });
  }

  /** The file first, then its name comes off the list: a crash between the two removes an absent file again, harmlessly. */
  private async removeFile(request: DeletionRequest, key: string): Promise<DeletionRequest> {
    if (key.startsWith('exports/')) await this.storage.deleteExport(key);
    else if (key.startsWith('reports/')) await this.storage.deleteReport(key);
    else await this.storage.delete(key);
    return this.prisma.deletionRequest.update({ where: { id: request.id }, data: { storageKeys: { set: request.storageKeys.filter((other) => other !== key) } } });
  }

  private async close(requestId: string): Promise<void> {
    await this.prisma.deletionRequest.update({
      where: { id: requestId },
      data: { status: 'COMPLETED', completedAt: new Date(), userId: null, requestedById: null, noticeEmail: null, erasedSubjectId: null, storageKeys: { set: [] }, progress: { verified: 'yes' } },
    });
  }

  /** Registry-driven: every column that names a patient, plus audit details and queued messages. */
  async remaining(userId: string): Promise<string[]> {
    const found: string[] = [];
    const count = async (sql: Prisma.Sql) => Number((await this.prisma.$queryRaw<Array<{ n: bigint }>>(sql))[0].n);
    if (await count(Prisma.sql`SELECT count(*) AS n FROM "User" WHERE "id" = ${userId}`)) found.push('User');
    for (const [table, entry] of Object.entries(DATA_RIGHTS_REGISTRY)) {
      for (const [column, kind] of Object.entries(entry.people ?? {})) {
        // the ledger holds the id until the line above this check closes it
        if (table === 'DeletionRequest' || !['HER', 'ACTOR', 'OTHER_PATIENT'].includes(kind)) continue;
        if (await count(Prisma.sql`SELECT count(*) AS n FROM ${Prisma.raw(`"${table}"`)} WHERE ${Prisma.raw(`"${column}"`)} = ${userId}`)) found.push(`${table}.${column}`);
      }
    }
    if (await count(Prisma.sql`SELECT count(*) AS n FROM "AuditEvent" WHERE "resourceId" = ${userId} OR strpos("metadata"::text, ${userId}) > 0`)) found.push('AuditEvent.details');
    if (await count(Prisma.sql`SELECT count(*) AS n FROM "OutboxEvent" WHERE "payload" ->> 'userId' = ${userId}`)) found.push('OutboxEvent.payload');
    return found;
  }
}
