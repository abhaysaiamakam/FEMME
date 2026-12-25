import { readdir, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';

import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../../database/prisma/prisma.service.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { LocalPrivateStorageService } from '../../private-storage/local-private-storage.service.js';
import { getPrivateStorageStagingDirectory } from '../../private-storage/private-storage.constants.js';
import { STORAGE_DELETE_EVENT } from '../deletion/deletion.constants.js';
import { RETENTION_POLICIES, policy } from './retention.policies.js';

/** Rows removed by one statement, so that a large backlog never holds long locks. */
export const PURGE_BATCH = 2_000;
const MAX_BATCHES = 500;

/** Accounts under a legal hold: nothing about them is purged. */
const held = Prisma.sql`(SELECT "userId" FROM "LegalHold" WHERE "releasedAt" IS NULL AND "userId" IS NOT NULL)`;

/**
 * An internal message names a person by her id or by an export of hers. A recalculation message names a finding only, and
 * findings are not read here (owner-only, M7.1): all of them are kept while any account is held.
 */
const aboutHeld = Prisma.sql`(COALESCE("payload"->>'userId', '') IN ${held}
  OR COALESCE("payload"->>'exportId', '') IN (SELECT "id" FROM "ExportRequest" WHERE "userId" IN ${held})
  OR (COALESCE("payload"->>'findingId', '') <> '' AND EXISTS ${held}))`;
/** A document message names her through the extraction and its document. */
const documentOfHeld = Prisma.sql`"extractionId" IN (SELECT e."id" FROM "DocumentExtraction" e JOIN "MedicalDocument" d ON d."id" = e."documentId" WHERE d."userId" IN ${held})`;

/** A purge that removed some things and then reports what stopped it for the rest. */
class PartialPurgeError extends Error {
  constructor(
    readonly purged: number,
    cause: unknown,
  ) {
    super('partial purge', { cause });
    this.name = cause instanceof Error ? cause.name : 'unknown';
  }
}

type Purge = (cutoff: Date, now: Date) => Promise<number>;

/**
 * Removes what has outlived its period (M2.7 stage E; DAT-030, DAT-031, GOV-016). Each policy runs on its own: one that
 * fails is recorded and does not stop the others. Runs keep counts only. Safe to run at any time and more than once.
 */
@Injectable()
export class RetentionService {
  private readonly logger = new Logger(RetentionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: LocalPrivateStorageService,
  ) {}

  /** One entry per purging policy of the registry (a test requires it). */
  private readonly purges: Record<string, Purge> = {
    R4: (_cutoff, now) => this.exportFiles(now),
    R5: (cutoff) => this.rows('ExportRequest', Prisma.sql`"createdAt" < ${cutoff} AND "status" IN ('EXPIRED', 'FAILED', 'CANCELLED') AND "artefactKey" IS NULL AND "userId" NOT IN ${held}`),
    R6: (cutoff) => this.rows('AuthSession', Prisma.sql`LEAST(COALESCE("revokedAt", "expiresAt"), "expiresAt") < ${cutoff} AND "userId" NOT IN ${held}`),
    R7: async (cutoff) => {
      let total = 0;
      for (const table of ['EmailVerificationToken', 'PasswordResetToken', 'AccountReactivationToken', 'MfaLoginChallenge']) {
        total += await this.rows(table, Prisma.sql`"expiresAt" < ${cutoff} AND "userId" NOT IN ${held}`);
      }
      return total;
    },
    R8: (cutoff) => this.rows('IdempotencyRecord', Prisma.sql`"expiresAt" < ${cutoff} AND "userId" NOT IN ${held}`),
    R9: async (cutoff) =>
      (await this.rows('OutboxEvent', Prisma.sql`"status" = 'DELIVERED' AND "updatedAt" < ${cutoff} AND NOT ${aboutHeld}`)) +
      (await this.rows('DocumentProcessingOutbox', Prisma.sql`"status" = 'PUBLISHED' AND "updatedAt" < ${cutoff} AND NOT ${documentOfHeld}`)),
    R10: async (cutoff) =>
      (await this.rows('OutboxEvent', Prisma.sql`"status" = 'DEAD' AND "type" <> ${STORAGE_DELETE_EVENT} AND "updatedAt" < ${cutoff} AND NOT ${aboutHeld}`)) +
      (await this.rows('DocumentProcessingOutbox', Prisma.sql`"status" = 'FAILED' AND "updatedAt" < ${cutoff} AND NOT ${documentOfHeld}`)),
    R11: (cutoff) => this.stagedFiles(cutoff),
    R12: (cutoff) => this.auditEvents(cutoff),
    R13: (cutoff) => this.rows('DeletionRequest', Prisma.sql`"status" IN ('COMPLETED', 'CANCELLED') AND COALESCE("completedAt", "cancelledAt") < ${cutoff} AND ("userId" IS NULL OR "userId" NOT IN ${held})`),
    R14: (cutoff) => this.rows('ConsentEvidence', Prisma.sql`"recordedAt" < ${cutoff}`),
    // only grants whose account is gone: grants about existing accounts stay with them
    R15: (cutoff) => this.rows('StaffAccessGrant', Prisma.sql`"subjectUserId" IS NULL AND COALESCE("revokedAt", "rejectedAt", "expiresAt", "createdAt") < ${cutoff}`),
    R16: (cutoff) => this.rows('RetentionRun', Prisma.sql`"ranAt" < ${cutoff}`),
    // deliveries go with their notification
    R24: (cutoff) => this.rows('EngagementDay', Prisma.sql`"day" < ${cutoff} AND "userId" NOT IN ${held}`),
    R25: (cutoff) => this.rows('AdaptationOutcome', Prisma.sql`"appliedOn" < ${cutoff} AND "userId" NOT IN ${held}`),
    R26: (cutoff) => this.rows('PersonalisationMetricDay', Prisma.sql`"day" < ${cutoff}`),
    R27: (cutoff) => this.rows('ProactiveObservation', Prisma.sql`"validUntil" < ${cutoff} AND "status" IN ('DISMISSED', 'WITHDRAWN', 'EXPIRED') AND "userId" NOT IN ${held}`),
    R28: (cutoff) => this.rows('ProactiveDecision', Prisma.sql`"createdAt" < ${cutoff} AND "userId" NOT IN ${held}`),
    R29: (cutoff) => this.rows('ProactiveRun', Prisma.sql`"startedAt" < ${cutoff}`),
    R30: (cutoff) => this.rows('ReportDraft', Prisma.sql`"updatedAt" < ${cutoff} AND "status" IN ('DRAFT', 'EXPIRED', 'FAILED', 'SUPERSEDED') AND "userId" NOT IN ${held}`),
    R22: (cutoff) => this.rows('KnownDevice', Prisma.sql`"lastSeenAt" < ${cutoff} AND "userId" NOT IN ${held}`),
    R21: async (cutoff) =>
      (await this.rows('Notification', Prisma.sql`"createdAt" < ${cutoff} AND "userId" NOT IN ${held}`)) +
      (await this.rows('MedicationReminder', Prisma.sql`"scheduledFor" < ${cutoff} AND "userId" NOT IN ${held}`)) +
      (await this.rows('CheckInOccurrence', Prisma.sql`"scheduledFor" < ${cutoff} AND "userId" NOT IN ${held}`)) +
      (await this.rows('LabFollowUpReminder', Prisma.sql`"dueAt" < ${cutoff} AND "userId" NOT IN ${held}`)),
  };

  /** The policy ids that have a purge. */
  purging(): string[] {
    return Object.keys(this.purges);
  }

  async run(now = new Date()): Promise<Record<string, number | 'FAILED'>> {
    const results: Record<string, number | 'FAILED'> = {};
    for (const value of RETENTION_POLICIES) {
      if (value.keepFor === null) continue;
      try {
        results[value.id] = await this.purges[value.id](new Date(now.getTime() - policy(value.id).keepFor!), now);
        await this.logRun(value.id, results[value.id] as number, true);
      } catch (error) {
        const name = error instanceof Error ? error.name : 'unknown';
        this.logger.error({ msg: 'retention purge failed', policy: value.id, error: name });
        results[value.id] = 'FAILED';
        await this.logRun(value.id, error instanceof PartialPurgeError ? error.purged : 0, false, name);
      }
    }
    return results;
  }

  /** A run that removed nothing is recorded too: it shows the purge is alive. */
  private async logRun(category: string, purgedCount: number, succeeded: boolean, failureCode?: string): Promise<void> {
    await this.prisma.retentionRun.create({ data: { category, purgedCount, succeeded, failureCode: failureCode?.slice(0, 64) ?? null } });
  }

  /** Table names are fixed code. Deletes in batches until nothing matches. */
  private async rows(table: string, where: Prisma.Sql): Promise<number> {
    const name = Prisma.raw(`"${table}"`);
    let total = 0;
    for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
      const removed = await this.prisma.$executeRaw`DELETE FROM ${name} WHERE "id" IN (SELECT "id" FROM ${name} WHERE ${where} LIMIT ${PURGE_BATCH})`;
      total += removed;
      if (removed < PURGE_BATCH) break;
    }
    return total;
  }

  /** The only deletion of audit events the database allows (R12); never one about a held account. */
  private async auditEvents(cutoff: Date): Promise<number> {
    let total = 0;
    for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
      const removed = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('femme.audit_retention_purge', 'on', true)`;
        return tx.$executeRaw`DELETE FROM "AuditEvent" WHERE "id" IN (
          SELECT "id" FROM "AuditEvent" WHERE "occurredAt" < ${cutoff}
            AND ("subjectId" IS NULL OR "subjectId" NOT IN ${held}) AND ("actorId" IS NULL OR "actorId" NOT IN ${held})
          LIMIT ${PURGE_BATCH})`;
      });
      total += removed;
      if (removed < PURGE_BATCH) break;
    }
    return total;
  }

  private async exportFiles(now: Date): Promise<number> {
    const expired = await this.prisma.$queryRaw<Array<{ id: string; artefactKey: string }>>`
      SELECT "id", "artefactKey" FROM "ExportRequest" WHERE "status" = 'READY' AND "expiresAt" <= ${now} AND "userId" NOT IN ${held} LIMIT ${PURGE_BATCH}`;
    // one file that cannot be removed must not keep all the others
    let removed = 0;
    let failure: unknown;
    for (const row of expired) {
      try {
        await this.expireExport(row.id, row.artefactKey);
        removed += 1;
      } catch (error) {
        failure = error;
      }
    }
    if (failure !== undefined) throw new PartialPurgeError(removed, failure);
    return removed;
  }

  /** The file first: if marking fails, the next run removes an absent file and marks it. */
  private async expireExport(id: string, artefactKey: string): Promise<void> {
    await this.storage.deleteExport(artefactKey);
    await this.prisma.exportRequest.updateMany({ where: { id, status: 'READY' }, data: { status: 'EXPIRED', artefactKey: null } });
  }

  private async stagedFiles(cutoff: Date): Promise<number> {
    const directory = getPrivateStorageStagingDirectory();
    const names = await readdir(directory).catch(() => [] as string[]);
    let total = 0;
    for (const name of names) {
      const path = join(directory, name);
      const info = await stat(path).catch(() => null);
      if (!info?.isFile() || info.mtime >= cutoff) continue;
      await unlink(path).then(() => (total += 1)).catch(() => undefined);
    }
    return total;
  }
}
