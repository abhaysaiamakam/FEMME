import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

import { ConfigService } from '@nestjs/config';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AccessControlService } from '../access-control/access-control.service.js';

import { buildHealthTimelineQuery } from './health-timeline.query.js';
import { ListHealthTimelineDto } from './dto/list-health-timeline.dto.js';
import {
  TimelineEventType,
  type TimelineCursor,
  type TimelineRow,
} from './timeline.types.js';
import { informationClassOfPair } from '../health-records/provenance.js';
import { revisionMarker } from '../health-records/record-revision.js';
import { Prisma, type RecordSource, type VerificationStatus } from '../../generated/prisma/client.js';
import { fromColumns } from '../health-records/partial-date.js';
import { EDITABLE_HEALTH_RECORD_TABLES } from '../health-records/health-record-registry.js';
import { findTerm } from '../vocabularies/vocabulary-registry.js';

/** Record table to the type its revision history is asked by. */
const HISTORY_TYPES: ReadonlyMap<string, string> = new Map(EDITABLE_HEALTH_RECORD_TABLES.map((entry) => [entry.table, entry.correction.routeKey]));

export interface TimelineScope {
  key: string;
  types: TimelineEventType[];
  where: Prisma.Sql;
}

/** Whether predictions are in what these filters build: the one rule, for the timeline, its export and deletion. */
export function includesPredictions(filters: { includePredictions?: boolean; types?: readonly string[] }): boolean {
  return filters.includePredictions === true || filters.types?.includes(TimelineEventType.CYCLE_PREDICTION) === true;
}

@Injectable()
export class HealthTimelineService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly configService: ConfigService,
  ) {}

  private buildFilterKey(
    filters: ListHealthTimelineDto,
    includePredictions: boolean,
  ): string {
    const canonicalFilters = JSON.stringify({
      from: filters.from ? new Date(filters.from).toISOString() : null,
      to: filters.to ? new Date(filters.to).toISOString() : null,
      types: filters.types ? [...filters.types].sort() : null,
      includePredictions,
      // Only when set, so that a cursor issued before these filters existed stays valid.
      ...(filters.conditionId ? { conditionId: filters.conditionId } : {}),
      ...(filters.symptomCode ? { symptomCode: filters.symptomCode } : {}),
      ...(filters.symptomId ? { symptomId: filters.symptomId } : {}),
      ...(filters.domains ? { domains: [...filters.domains].sort() } : {}),
    });

    // Keep opaque cursors compact and independent of filter-list length.
    return createHash('sha256').update(canonicalFilters).digest('hex');
  }

  private getCursorSigningKey(): Buffer {
    const jwtSecret =
      this.configService.getOrThrow<string>('JWT_ACCESS_SECRET');

    return createHmac('sha256', jwtSecret)
      .update('FEMME:health-timeline:cursor-signing-key:v1')
      .digest();
  }

  private decodeCursor(
    rawCursor: string,
    filterKey: string,
    ownerId: string,
  ): TimelineCursor {
    try {
      if (rawCursor.length > 512) {
        throw new Error('Cursor too long');
      }

      const parts = rawCursor.split('.');

      if (parts.length !== 2) {
        throw new Error('Invalid cursor format');
      }

      const [payloadPart, signaturePart] = parts;

      if (
        !/^[A-Za-z0-9_-]+$/.test(payloadPart) ||
        !/^[A-Za-z0-9_-]+$/.test(signaturePart)
      ) {
        throw new Error('Invalid cursor encoding');
      }

      const suppliedSignature = Buffer.from(signaturePart, 'base64url');

      const expectedSignature = createHmac('sha256', this.getCursorSigningKey())
        .update(payloadPart)
        .digest();

      if (
        suppliedSignature.length !== expectedSignature.length ||
        !timingSafeEqual(suppliedSignature, expectedSignature)
      ) {
        throw new Error('Invalid cursor signature');
      }

      const decoded: unknown = JSON.parse(
        Buffer.from(payloadPart, 'base64url').toString('utf8'),
      );

      if (typeof decoded !== 'object' || decoded === null) {
        throw new Error('Invalid cursor payload');
      }

      const candidate = decoded as Record<string, unknown>;
      const parsedDate =
        typeof candidate.occurredAt === 'string'
          ? new Date(candidate.occurredAt)
          : null;

      if (
        candidate.version !== 2 ||
        typeof candidate.precisionRank !== 'number' ||
        !Number.isInteger(candidate.precisionRank) ||
        candidate.precisionRank < 0 ||
        candidate.precisionRank > 4 ||
        candidate.ownerId !== ownerId ||
        candidate.filterKey !== filterKey ||
        typeof candidate.occurredAt !== 'string' ||
        !parsedDate ||
        !Number.isFinite(parsedDate.getTime()) ||
        parsedDate.toISOString() !== candidate.occurredAt ||
        typeof candidate.type !== 'string' ||
        typeof candidate.sourceId !== 'string' ||
        candidate.sourceId.length === 0 ||
        candidate.sourceId.length > 128 ||
        !Object.values(TimelineEventType).includes(
          candidate.type as TimelineEventType,
        )
      ) {
        throw new Error('Invalid cursor fields');
      }

      return {
        version: 2,
        ownerId,
        filterKey,
        occurredAt: parsedDate.toISOString(),
        precisionRank: candidate.precisionRank,
        type: candidate.type as TimelineEventType,
        sourceId: candidate.sourceId,
      };
    } catch {
      throw new BadRequestException(
        'The timeline cursor is invalid, modified, or does not match this account and its filters',
      );
    }
  }

  private encodeCursor(
    row: TimelineRow,
    filterKey: string,
    ownerId: string,
  ): string {
    const cursor: TimelineCursor = {
      version: 2,
      ownerId,
      filterKey,
      // The undated list pages by type and id only; its sort key is unused.
      occurredAt: (row.occurredAt ?? new Date(0)).toISOString(),
      precisionRank: row.precisionRank,
      type: row.type,
      sourceId: row.sourceId,
    };

    const payload = Buffer.from(JSON.stringify(cursor)).toString('base64url');

    const signature = createHmac('sha256', this.getCursorSigningKey())
      .update(payload)
      .digest('base64url');

    return `${payload}.${signature}`;
  }

  async listTimeline(actorId: string, filters: ListHealthTimelineDto) {
    const limit = filters.limit ?? 30;
    const includePredictions = includesPredictions(filters);

    if (
      filters.from &&
      filters.to &&
      new Date(filters.from).getTime() > new Date(filters.to).getTime()
    ) {
      throw new BadRequestException(
        'The from date must be earlier than or equal to the to date',
      );
    }

    this.assertSymptomFilter(filters);
    const filterKey = this.buildFilterKey(filters, includePredictions);

    const cursor = filters.cursor
      ? this.decodeCursor(filters.cursor, filterKey, actorId)
      : null;

    return this.prisma.$transaction(async (tx) => {
      await this.authorizeOwner(tx, actorId);

      const rows = await tx.$queryRaw<TimelineRow[]>(
        buildHealthTimelineQuery({
          actorId,
          filters,
          cursor,
          limit,
          includePredictions,
        }),
      );

      const hasMore = rows.length > limit;
      const page = hasMore ? rows.slice(0, limit) : rows;
      const last = page[page.length - 1];

      
const linked = await this.linkedDuplicates(tx, actorId, page);
const data = page.map((row) => this.toItem(row, linked));


      // Items with an UNKNOWN date are served by GET /health/timeline/undated (plan §4.4).
      const [{ count: undatedCount }] = await tx.$queryRaw<Array<{ count: number }>>(
        buildHealthTimelineQuery({ actorId, filters, cursor: null, limit, includePredictions, mode: 'undatedCount' }),
      );

      return {
        data,
        undatedCount,
        pageInfo: {
          limit,
          hasMore,
          nextCursor:
            hasMore && last
              ? this.encodeCursor(last, filterKey, actorId)
              : null,
        },
        appliedFilters: {
          from: filters.from ?? null,
          to: filters.to ?? null,
          types: filters.types ?? null,
          includePredictions,
          ...this.recordFilters(filters),
        },
      };
    });
  }

  /**
   * Items whose date is UNKNOWN (plan §4.4): never placed on a dated page,
   * listed here by type and id. The `types` and prediction filters apply.
   */
  async listUndated(actorId: string, filters: ListHealthTimelineDto) {
    const limit = filters.limit ?? 30;
    const includePredictions = includesPredictions(filters);
    // The undated list ignores from/to; its cursor binds to the type filters only.
    this.assertSymptomFilter(filters);
    const undatedFilters = Object.assign(new ListHealthTimelineDto(), {
      types: filters.types, domains: filters.domains, conditionId: filters.conditionId, symptomCode: filters.symptomCode, symptomId: filters.symptomId,
    });
    const filterKey = `undated:${this.buildFilterKey(undatedFilters, includePredictions)}`;
    const cursor = filters.cursor ? this.decodeCursor(filters.cursor, filterKey, actorId) : null;

    return this.prisma.$transaction(async (tx) => {
      await this.authorizeOwner(tx, actorId);
      const rows = await tx.$queryRaw<TimelineRow[]>(
        buildHealthTimelineQuery({ actorId, filters, cursor, limit, includePredictions, mode: 'undated' }),
      );
      const hasMore = rows.length > limit;
      const page = hasMore ? rows.slice(0, limit) : rows;
      const last = page[page.length - 1];
      const linked = await this.linkedDuplicates(tx, actorId, page);
      return {
        data: page.map((row) => this.toItem(row, linked)),
        pageInfo: { limit, hasMore, nextCursor: hasMore && last ? this.encodeCursor(last, filterKey, actorId) : null },
        appliedFilters: { types: filters.types ?? null, includePredictions, ...this.recordFilters(filters) },
      };
    });
  }

  /**
   * Her own items of some types, narrowed further (M10.2): the same query, dates, cursor and item shape as the timeline.
   * The cursor is bound to the scope's key, so it cannot be reused for another module or section.
   */
  async scopedPage(tx: Prisma.TransactionClient, actorId: string, scope: TimelineScope, page: { from?: string; to?: string; cursor?: string; limit: number; undated: boolean }) {
    await this.authorizeOwner(tx, actorId);
    const filters = Object.assign(new ListHealthTimelineDto(), { types: scope.types, ...(page.undated ? {} : { from: page.from, to: page.to }) });
    const mode = page.undated ? ('undated' as const) : ('dated' as const);
    const filterKey = `${mode}:${scope.key}:${this.buildFilterKey(filters, false)}`;
    const cursor = page.cursor ? this.decodeCursor(page.cursor, filterKey, actorId) : null;
    const rows = await tx.$queryRaw<TimelineRow[]>(
      buildHealthTimelineQuery({ actorId, filters, cursor, limit: page.limit, includePredictions: false, mode, restriction: scope.where }),
    );
    const data = rows.slice(0, page.limit);
    const linked = await this.linkedDuplicates(tx, actorId, data);
    return {
      data: data.map((row) => this.toItem(row, linked)),
      nextCursor: rows.length > page.limit ? this.encodeCursor(data[data.length - 1], filterKey, actorId) : null,
    };
  }

  /**
   * How many items each scope holds, dated (within the range) or undated, in one query. The scopes must not share a type:
   * an item is counted under its type.
   */
  async scopedCounts(tx: Prisma.TransactionClient, actorId: string, scopes: readonly TimelineScope[], range: { from?: string; to?: string; undated: boolean }): Promise<number[]> {
    await this.authorizeOwner(tx, actorId);
    if (scopes.length === 0) return [];
    const filters = Object.assign(new ListHealthTimelineDto(), { types: scopes.flatMap((scope) => scope.types), from: range.from, to: range.to });
    const restriction = Prisma.join(
      scopes.map((scope) => Prisma.sql`("type" IN (${Prisma.join(scope.types.map((type) => Prisma.sql`${type}`))}) AND (${scope.where}))`),
      ' OR ',
    );
    const rows = await tx.$queryRaw<Array<{ type: TimelineEventType; count: number }>>(
      buildHealthTimelineQuery({ actorId, filters, cursor: null, limit: 1, includePredictions: false, mode: range.undated ? 'undatedTypeCounts' : 'datedTypeCounts', restriction }),
    );
    return scopes.map((scope) => rows.filter((row) => scope.types.includes(row.type)).reduce((total, row) => total + row.count, 0));
  }

  private assertSymptomFilter(filters: ListHealthTimelineDto): void {
    if (filters.symptomCode && filters.symptomId) throw new BadRequestException('Send either symptomCode or symptomId, not both');
    if (filters.symptomCode && !findTerm('symptom', filters.symptomCode)) throw new BadRequestException('symptomCode is not a term of the symptom vocabulary');
  }

  private recordFilters(filters: ListHealthTimelineDto) {
    return {
      domains: filters.domains ?? null,
      conditionId: filters.conditionId ?? null,
      symptomCode: filters.symptomCode ?? null,
      symptomId: filters.symptomId ?? null,
    };
  }

  // First release is deliberately owner-only. Do not reinterpret the broad
  // shared HEALTH_TIMELINE scope as permission to expose every clinical
  // domain to a recipient.
  /**
   * Every item matching the filters, dated pages first and then the undated ones, for her data export (M2.7). The same
   * query, cursor and item shape as the timeline itself, read through the caller's transaction and authorised once.
   */
  async *itemsForExport(tx: Prisma.TransactionClient, actorId: string, filters: ListHealthTimelineDto) {
    this.assertSymptomFilter(filters);
    await this.authorizeOwner(tx, actorId);
    const limit = 500;
    const includePredictions = filters.includePredictions === true || filters.types?.includes(TimelineEventType.CYCLE_PREDICTION) === true;
    for (const mode of [undefined, 'undated'] as const) {
      // the undated list ignores from and to, as listUndated does
      const used = mode ? Object.assign(new ListHealthTimelineDto(), { types: filters.types, domains: filters.domains, conditionId: filters.conditionId, symptomCode: filters.symptomCode, symptomId: filters.symptomId }) : filters;
      const filterKey = this.buildFilterKey(used, includePredictions);
      let cursor: TimelineCursor | null = null;
      for (;;) {
        const rows: TimelineRow[] = await tx.$queryRaw<TimelineRow[]>(buildHealthTimelineQuery({ actorId, filters: used, cursor, limit, includePredictions, ...(mode ? { mode } : {}) }));
        const page = rows.slice(0, limit);
        const linked = await this.linkedDuplicates(tx, actorId, page);
        for (const row of page) yield this.toItem(row, linked);
        if (rows.length <= limit) break;
        cursor = this.decodeCursor(this.encodeCursor(page[page.length - 1], filterKey, actorId), filterKey, actorId);
      }
    }
  }

  private async authorizeOwner(tx: Prisma.TransactionClient, actorId: string): Promise<void> {
    const decision = await this.accessControl.authorize(tx, {
      actorId,
      ownerId: actorId,
      resourceType: 'HEALTH_TIMELINE',
      resourceId: actorId,
      action: 'READ',
      requiredScope: 'HEALTH_TIMELINE',
      purpose: 'PERSONAL_HEALTH_MANAGEMENT',
    });

    if (!decision.authorized) {
      throw new ForbiddenException('Unable to access the health timeline');
    }
  }

  /**
   * One timeline item. `date` is the item's partial date, never more precise
   * than stored; `occurredAt` is set only for an exact instant (no period is
   * ever turned into an instant); `datePrecision` uses DAY, not DATE (OD-6).
   */
  /** For the records on this page: which others are set aside for them as duplicates (M2.4). One query. */
  private async linkedDuplicates(tx: Prisma.TransactionClient, actorId: string, page: TimelineRow[]) {
    const ids = [...new Set(page.map((row) => row.sourceId))];
    const linked = new Map<string, string[]>();
    if (ids.length === 0) return linked;
    const rows = await tx.$queryRaw<Array<{ key: string; id: string }>>`
      SELECT 'CycleRecord:' || "duplicateOfId" AS "key", "id" FROM "CycleRecord" WHERE "userId" = ${actorId} AND "duplicateOfId" IN (${Prisma.join(ids)})
      UNION ALL SELECT 'SymptomEntry:' || "duplicateOfId", "id" FROM "SymptomEntry" WHERE "userId" = ${actorId} AND "duplicateOfId" IN (${Prisma.join(ids)})
      UNION ALL SELECT 'Measurement:' || "duplicateOfId", "id" FROM "Measurement" WHERE "userId" = ${actorId} AND "duplicateOfId" IN (${Prisma.join(ids)})
      UNION ALL SELECT 'LaboratoryResult:' || "duplicateOfId", "id" FROM "LaboratoryResult" WHERE "userId" = ${actorId} AND "duplicateOfId" IN (${Prisma.join(ids)})
      ORDER BY 2`;
    for (const row of rows) linked.set(row.key, [...(linked.get(row.key) ?? []), row.id]);
    return linked;
  }

  private toItem(row: TimelineRow, linked: ReadonlyMap<string, string[]>) {
    const duplicates = linked.get(`${row.sourceType}:${row.sourceId}`);
    const date = fromColumns({
      at: row.datePrecision === 'DATETIME' ? row.occurredAt : null,
      on: row.dateOn,
      precision: row.datePrecision,
      timeZone: row.dateTimeZone,
      timeZoneSource: row.dateTimeZoneSource ?? 'NOT_CAPTURED',
    });

    return {
      id: `${row.type}:${row.sourceId}`,
      type: row.type,
      occurredAt: row.datePrecision === 'DATETIME' ? row.occurredAt : null,
      date: date?.serialize() ?? null,
      datePrecision: row.datePrecision,
      dateMatch: row.dateMatch,
      dateBasis: row.dateBasis,
      title: row.title,
      summary: row.summary,

      provenance: {
        sourceType: row.sourceType,
        sourceId: row.sourceId,
        source: row.source,
        verification: row.verification,
        inputChannel: row.inputChannel,
        // Derived class (ADR-041); review-activity rows carry no record provenance.
        informationClass:
          row.source && row.verification
            ? informationClassOfPair(row.source as RecordSource, row.verification as VerificationStatus)
            : null,
      },

      // Revision marker (M2.2, ADR-043); null where the record is never corrected in place.
      revision: row.revision === null ? null : revisionMarker(row.revision, row.lastCorrectedAt),

      // Where its history is (M2.5, TML-018): GET /health/records/:recordType/:recordId/revisions. Nothing of it is copied here.
      history: row.revision === null || !HISTORY_TYPES.has(row.sourceType) ? null : { recordType: HISTORY_TYPES.get(row.sourceType)!, recordId: row.sourceId },

      relationships: {
        ...(row.conditionId ? { conditionId: row.conditionId } : {}),
        ...(row.medicationId ? { medicationId: row.medicationId } : {}),
        ...(row.documentId ? { documentId: row.documentId } : {}),
        ...(row.observationId ? { observationId: row.observationId } : {}),
        // Records set aside as duplicates of this one: still readable by their own id.
        ...(duplicates ? { setAsideDuplicateIds: duplicates } : {}),
      },
    };
  }
}
