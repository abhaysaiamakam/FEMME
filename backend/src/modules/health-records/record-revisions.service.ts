import { Injectable, NotFoundException } from '@nestjs/common';
import { withRevisionMarker, type RevisionColumns, type StoredProvenance } from './record-markers.js';

import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AccessControlService } from '../access-control/access-control.service.js';

import type { PermissionScope } from '../access-control/constants/permission-scopes.js';
import { EDITABLE_HEALTH_RECORD_TABLES } from './health-record-registry.js';
import { revisionMarker } from './record-revision.js';

type RevisionedRow = {
  id: string;
  userId: string;
  revision: number;
  lastCorrectedAt: Date | null;
  revisionBaselineLegacy: boolean;
};

type ReadDelegate = {
  findUnique(args: {
    where: { id: string };
    select: Record<keyof RevisionedRow, true>;
  }): Promise<RevisionedRow | null>;
};

/**
 * Revision history of one editable health record (HDF-020/021, ADR-043).
 * Readable with the same permission scope as the record itself, and only by
 * the owner for owner-only records; unknown, non-editable and inaccessible
 * records all answer 404.
 */
/**
 * Typed response mapper for a revision snapshot (M2.6, TD-39, ADR-055): a
 * snapshot with complete stored provenance carries the same markers as the
 * record it captured; any other JSON value is returned unchanged.
 */
export function snapshotResponse(snapshot: Prisma.JsonValue) {
  if (snapshot === null || typeof snapshot !== 'object' || Array.isArray(snapshot)) return snapshot;
  return withRevisionMarker(snapshot as unknown as Record<string, unknown> & StoredProvenance & RevisionColumns);
}

/** M5.7: the document a condition came from is hers to see, not a share's. */
function withoutSourceDocument(snapshot: Prisma.JsonValue): Prisma.JsonValue {
  if (snapshot === null || typeof snapshot !== 'object' || Array.isArray(snapshot)) return snapshot;
  const { sourceDocumentId: _source, ...rest } = snapshot;
  void _source;
  return rest;
}

@Injectable()
export class RecordRevisionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
  ) {}

  async listRevisions(actorId: string, routeKey: string, recordId: string) {
    const entry = EDITABLE_HEALTH_RECORD_TABLES.find(
      (candidate) => candidate.correction.routeKey === routeKey,
    );

    if (!entry) {
      throw new NotFoundException('Record not found');
    }

    return this.prisma.$transaction(async (tx) => {
      // The table name comes from the registry, never from the request.
      const delegateName = entry.table.charAt(0).toLowerCase() + entry.table.slice(1);
      const delegate = (tx as unknown as Record<string, ReadDelegate>)[delegateName];

      const record = await delegate.findUnique({
        where: { id: recordId },
        select: {
          id: true,
          userId: true,
          revision: true,
          lastCorrectedAt: true,
          revisionBaselineLegacy: true,
          ...(entry.rowScopes ? { [entry.rowScopes.column]: true } : {}),
        },
      });

      if (!record) {
        throw new NotFoundException('Record not found');
      }

      // Owner-only records (goals) are never shared, whatever scopes a share holds
      // (plan §5.1); the refusal is indistinguishable from a missing record.
      if (entry.ownerOnly && actorId !== record.userId) {
        throw new NotFoundException('Record not found');
      }

      // Row-dependent scopes (plan §5.2, amendment 5): the history needs every scope
      // that any state in it needed, so the extra scopes apply when the stored row
      // OR any of its revision snapshots sets the column (e.g. a once-categorised event).
      const scopes = [
        entry.permissionScope,
        ...(entry.rowScopes && (await this.historyNeedsRowScopes(tx, entry.table, record as Record<string, unknown>, entry.rowScopes.column))
          ? entry.rowScopes.extraScopes
          : []),
      ];
      await this.authorize(tx, actorId, record.userId, record.id, scopes);

      const revisions = await tx.recordRevision.findMany({
        where: { recordTable: entry.table, recordId: record.id },
        orderBy: { revision: 'asc' },
        select: {
          revision: true,
          snapshotKind: true,
          snapshot: true,
          changedFields: true,
          actorKind: true,
          actorId: true,
          workflow: true,
          reasonCode: true,
          note: true,
          createdAt: true,
        },
      });

      return {
        recordType: routeKey,
        recordId: record.id,
        ...revisionMarker(record.revision, record.lastCorrectedAt),
        // Created before M2.2: history before the first revision was not kept.
        historyStartsAtMigration: record.revisionBaselineLegacy,
        // Each entry holds the state the record had before that revision;
        // a snapshot carries the markers its own stored columns imply.
        revisions: revisions.map((revision) => {
          const hidden = entry.table === 'MedicalCondition' && actorId !== record.userId;
          return {
            ...revision,
            changedFields: hidden ? revision.changedFields.filter((field) => field !== 'sourceDocumentId') : revision.changedFields,
            snapshot: snapshotResponse(hidden ? withoutSourceDocument(revision.snapshot) : revision.snapshot),
          };
        }),
      };
    });
  }

  /** True when the stored row, or any revision snapshot of it, sets `column`. */
  private async historyNeedsRowScopes(
    tx: Prisma.TransactionClient,
    table: string,
    record: Record<string, unknown>,
    column: string,
  ): Promise<boolean> {
    if (record[column] != null) return true;
    const rows = await tx.$queryRaw<Array<{ found: number }>>`
      SELECT 1 AS "found" FROM "RecordRevision"
      WHERE "recordTable" = ${table} AND "recordId" = ${record.id as string}
        AND "snapshot" ->> ${column} IS NOT NULL
      LIMIT 1`;
    return rows.length > 0;
  }

  private async authorize(
    tx: Prisma.TransactionClient,
    actorId: string,
    ownerId: string,
    recordId: string,
    scopes: readonly PermissionScope[],
  ): Promise<void> {
    const decision = await this.accessControl.authorize(tx, {
      actorId,
      ownerId,
      resourceType: 'RECORD_REVISION',
      resourceId: recordId,
      action: 'READ',
      requiredScopes: scopes,
      purpose: actorId === ownerId ? 'PERSONAL_HEALTH_MANAGEMENT' : 'CLINICAL_CARE',
    });

    if (!decision.authorized) {
      throw new NotFoundException('Record not found');
    }
  }
}
