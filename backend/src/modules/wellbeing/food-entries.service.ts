import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, type Prisma } from '../../generated/prisma/client.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { AuditService } from '../audit/audit.service.js';
import { dateEditFields, preferenceTimeZone, recordDateColumns, requestDate, storedDate, withDeclaredDates } from '../health-records/record-dates.js';
import { withRevisionMarker, type RevisionColumns, type StoredProvenance } from '../health-records/record-markers.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { recordOfflineChange } from '../idempotency/offline-change.js';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import { chooseTerms } from '../vocabularies/term-coding.js';
import type { CreateFoodEntryDto, UpdateFoodEntryDto } from './dto/food-entry.dto.js';
import type { ListLogEntriesDto } from './dto/list-log-entries.dto.js';
import { authorizeLogEntry, authorizeLogList, inPageOrder, lockLogEntry, logPageIds, logProvenance, logResourceType, type LogChannel } from './log-entries.js';

/** The groups she chose; never worked out from her description. */
function foodGroups(codes: string[] | null | undefined) {
  const chosen = chooseTerms('food-category', codes);
  return { categories: chosen.codes, categoriesVersion: chosen.version };
}

const DATES = ['occurred'] as const;
const TIME_REQUIRED = 'A time is required: send occurredAt, or occurredOn with precision UNKNOWN if she does not know it';

export function foodEntryResponse<R extends StoredProvenance & RevisionColumns>(row: R) {
  return withRevisionMarker(withDeclaredDates(row, 'FoodEntry', DATES));
}

@Injectable()
export class FoodEntriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly auditService: AuditService,
  ) {}

  /** Her own entries, or, with an explicit LIFESTYLE share for clinical care, another woman's. Newest first. */
  async list(actorId: string, ownerId: string, query: ListLogEntriesDto) {
    return this.prisma.$transaction(async (tx) => {
      await authorizeLogList(this.accessControl, tx, 'FoodEntry', actorId, ownerId);
      const page = await logPageIds(tx, 'FoodEntry', ownerId, query.limit ?? 50, query.cursor);
      const rows = await tx.foodEntry.findMany({ where: { id: { in: page.ids }, userId: ownerId } });
      return { data: inPageOrder(page.ids, rows).map(foodEntryResponse), nextCursor: page.nextCursor };
    });
  }

  async get(actorId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const entry = await tx.foodEntry.findUnique({ where: { id } });
      if (!entry) throw new NotFoundException('Food entry not found');
      await authorizeLogEntry(this.accessControl, tx, 'FoodEntry', actorId, entry, 'READ');
      return foodEntryResponse(entry);
    });
  }

  async create(userId: string, dto: CreateFoodEntryDto, channel: LogChannel, claim?: IdempotencyClaim) {
    return this.prisma.$transaction(async (tx) => {
      const occurred = requestDate('occurred', dto, await preferenceTimeZone(tx, userId));
      if (!occurred) throw new BadRequestException(TIME_REQUIRED);

      const provenance = logProvenance(channel);
      const entry = await tx.foodEntry.create({
        data: {
          userId,
          mealType: dto.mealType,
          description: dto.description,
          ...foodGroups(dto.categories),
          ...recordDateColumns('occurred', occurred),
          // Provenance is assigned by the server workflow (ADR-041).
          ...provenance,
        },
      });

      await authorizeLogEntry(this.accessControl, tx, 'FoodEntry', userId, entry, 'CREATE');
      await this.audit(tx, userId, userId, AuditAction.CREATE, entry.id, 'food_entry_created', {
        // Field names only: an audit entry never holds health content.
        changedFields: Object.entries(dto).filter(([, value]) => value !== undefined).map(([field]) => field).sort(),
        source: provenance.source,
        verification: provenance.verification,
      });
      await recordIdempotency(tx, claim, entry.id);
      return foodEntryResponse(entry);
    });
  }

  async update(actorId: string, id: string, dto: UpdateFoodEntryDto) {
    const changes = ['mealType', 'description', 'categories', 'occurredAt', 'occurredOn'] as const;
    if (changes.every((field) => dto[field] === undefined)) throw new BadRequestException('At least one field must be supplied');

    return this.prisma.$transaction(async (tx) => {
      await lockLogEntry(tx, 'FoodEntry', id);
      const existing = await tx.foodEntry.findUniqueOrThrow({ where: { id } });
      await authorizeLogEntry(this.accessControl, tx, 'FoodEntry', actorId, existing, 'UPDATE');

      const occurred = requestDate('occurred', dto, await preferenceTimeZone(tx, existing.userId), storedDate(existing, 'occurred'));
      if (occurred === null) throw new BadRequestException(TIME_REQUIRED);
      const dates = dateEditFields(dto, DATES);
      // Sending the same groups again changes nothing.
      const groups = dto.categories !== undefined && JSON.stringify(dto.categories ?? []) !== JSON.stringify(existing.categories ?? []);
      const data: Prisma.FoodEntryUncheckedUpdateInput = {
        ...(dto.mealType !== undefined ? { mealType: dto.mealType } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(groups ? foodGroups(dto.categories) : {}),
        ...(occurred !== undefined ? recordDateColumns('occurred', occurred) : {}),
      };
      const userFields = [
        ...Object.keys(data).filter((field) => field !== 'categoriesVersion' && !dates.columns.includes(field)),
        ...dates.sent,
      ];

      // Revision context for the database trigger (ADR-043).
      await preparePatientRevision(tx, { actorId, existing, request: dto, changedFields: userFields });
      const updated = await tx.foodEntry.update({ where: { id }, data });
      await this.audit(tx, actorId, existing.userId, AuditAction.UPDATE, id, 'food_entry_updated', { changedFields: [...userFields].sort() });
      return foodEntryResponse(updated);
    });
  }

  async delete(actorId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockLogEntry(tx, 'FoodEntry', id);
      const existing = await tx.foodEntry.findUniqueOrThrow({ where: { id } });
      await authorizeLogEntry(this.accessControl, tx, 'FoodEntry', actorId, existing, 'DELETE');
      await recordOfflineChange(tx, 'DELETE', existing);
      await tx.foodEntry.delete({ where: { id } });
      await this.audit(tx, actorId, existing.userId, AuditAction.DELETE, id, 'food_entry_deleted');
      return { id, deleted: true };
    });
  }

  private audit(tx: Prisma.TransactionClient, actorId: string, subjectId: string, action: AuditAction, resourceId: string, operation: string, metadata: Record<string, unknown> = {}) {
    return this.auditService.record(
      { subjectId, actorId, action, resourceType: logResourceType('FoodEntry'), resourceId, metadata: { operation, ...metadata } },
      tx,
    );
  }
}
