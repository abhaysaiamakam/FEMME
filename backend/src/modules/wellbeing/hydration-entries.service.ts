import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, Prisma } from '../../generated/prisma/client.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { AuditService } from '../audit/audit.service.js';
import { dateEditFields, preferenceTimeZone, recordDateColumns, requestDate, storedDate, withDeclaredDates } from '../health-records/record-dates.js';
import { withRevisionMarker, type RevisionColumns, type StoredProvenance } from '../health-records/record-markers.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { recordOfflineChange } from '../idempotency/offline-change.js';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import { codeUnit } from '../units/unit-coding.js';
import { UNIT_BY_CODE } from '../units/unit-registry.js';
import { TERM_CODING_COLUMNS, codeTerm } from '../vocabularies/term-coding.js';
import type { CreateHydrationEntryDto, UpdateHydrationEntryDto } from './dto/hydration-entry.dto.js';
import type { ListLogEntriesDto } from './dto/list-log-entries.dto.js';
import { authorizeLogEntry, authorizeLogList, inPageOrder, lockLogEntry, logPageIds, logProvenance, logResourceType, type LogChannel } from './log-entries.js';

/** Columns the server derives from the unit text. */
const UNIT_CODING_COLUMNS: readonly string[] = ['unitCode', 'unitMapping'];

/** A volume unit the registry knows; stored in the registry's spelling, as typed measurements are (ADR-065). */
function volumeUnit(text: string) {
  const coding = codeUnit(text.replace(/\s+/g, ' '), 'VOLUME');
  const unit = coding.unitCode === null ? undefined : UNIT_BY_CODE.get(coding.unitCode);
  if (!unit || coding.unitCode === null) throw new BadRequestException('unit must be a volume unit, for example mL, L or fl oz');
  return { unit: unit.display, unitCode: coding.unitCode, unitMapping: coding.unitMapping };
}

/** The drink she named, with its vocabulary reading; nothing at all when she named none. */
function drinkColumns(drink: string | null, termCode: string | null | undefined) {
  if (drink === null) {
    if (termCode !== undefined && termCode !== null) throw new BadRequestException('termCode needs the drink it describes');
    return { drink: null, termVocabulary: null, termCode: null, termDisplay: null, termVersion: null, termMapping: null };
  }
  return { drink, ...codeTerm('drink-kind', drink, termCode) };
}

const DATES = ['occurred'] as const;
const TIME_REQUIRED = 'A time is required: send occurredAt, or occurredOn with precision UNKNOWN if she does not know it';

export function hydrationEntryResponse<R extends StoredProvenance & RevisionColumns>(row: R) {
  return withRevisionMarker(withDeclaredDates(row, 'HydrationEntry', DATES));
}

@Injectable()
export class HydrationEntriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly auditService: AuditService,
  ) {}

  /** Her own entries, or, with an explicit LIFESTYLE share for clinical care, another woman's. Newest first. */
  async list(actorId: string, ownerId: string, query: ListLogEntriesDto) {
    return this.prisma.$transaction(async (tx) => {
      await authorizeLogList(this.accessControl, tx, 'HydrationEntry', actorId, ownerId);
      const page = await logPageIds(tx, 'HydrationEntry', ownerId, query.limit ?? 50, query.cursor);
      const rows = await tx.hydrationEntry.findMany({ where: { id: { in: page.ids }, userId: ownerId } });
      return { data: inPageOrder(page.ids, rows).map(hydrationEntryResponse), nextCursor: page.nextCursor };
    });
  }

  async get(actorId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const entry = await tx.hydrationEntry.findUnique({ where: { id } });
      if (!entry) throw new NotFoundException('Drink entry not found');
      await authorizeLogEntry(this.accessControl, tx, 'HydrationEntry', actorId, entry, 'READ');
      return hydrationEntryResponse(entry);
    });
  }

  async create(userId: string, dto: CreateHydrationEntryDto, channel: LogChannel, claim?: IdempotencyClaim) {
    return this.prisma.$transaction(async (tx) => {
      const occurred = requestDate('occurred', dto, await preferenceTimeZone(tx, userId));
      if (!occurred) throw new BadRequestException(TIME_REQUIRED);

      const provenance = logProvenance(channel);
      const entry = await tx.hydrationEntry.create({
        data: {
          userId,
          amount: new Prisma.Decimal(dto.amount),
          ...volumeUnit(dto.unit),
          ...drinkColumns(dto.drink ?? null, dto.termCode),
          ...recordDateColumns('occurred', occurred),
          // Provenance is assigned by the server workflow (ADR-041).
          ...provenance,
        },
      });

      await authorizeLogEntry(this.accessControl, tx, 'HydrationEntry', userId, entry, 'CREATE');
      await this.audit(tx, userId, userId, AuditAction.CREATE, entry.id, 'hydration_entry_created', {
        // Field names only: an audit entry never holds health content.
        changedFields: Object.entries(dto).filter(([, value]) => value !== undefined).map(([field]) => field).sort(),
        source: provenance.source,
        verification: provenance.verification,
      });
      await recordIdempotency(tx, claim, entry.id);
      return hydrationEntryResponse(entry);
    });
  }

  async update(actorId: string, id: string, dto: UpdateHydrationEntryDto) {
    const changes = ['amount', 'unit', 'drink', 'termCode', 'occurredAt', 'occurredOn'] as const;
    if (changes.every((field) => dto[field] === undefined)) throw new BadRequestException('At least one field must be supplied');

    return this.prisma.$transaction(async (tx) => {
      await lockLogEntry(tx, 'HydrationEntry', id);
      const existing = await tx.hydrationEntry.findUniqueOrThrow({ where: { id } });
      await authorizeLogEntry(this.accessControl, tx, 'HydrationEntry', actorId, existing, 'UPDATE');

      const occurred = requestDate('occurred', dto, await preferenceTimeZone(tx, existing.userId), storedDate(existing, 'occurred'));
      if (occurred === null) throw new BadRequestException(TIME_REQUIRED);
      const dates = dateEditFields(dto, DATES);
      const unit = dto.unit === undefined ? undefined : volumeUnit(dto.unit);
      const drink = dto.drink !== undefined ? dto.drink : existing.drink;
      const data: Prisma.HydrationEntryUncheckedUpdateInput = {
        ...(dto.amount !== undefined ? { amount: new Prisma.Decimal(dto.amount) } : {}),
        // Another spelling of the stored unit is not a change.
        ...(unit && unit.unit !== existing.unit ? unit : {}),
        ...((dto.drink !== undefined && dto.drink !== existing.drink) || dto.termCode !== undefined
          ? drinkColumns(drink, dto.termCode)
          : {}),
        ...(occurred !== undefined ? recordDateColumns('occurred', occurred) : {}),
      };
      // Derived columns are not fields she edited.
      const userFields = [
        ...Object.keys(data).filter((field) => !UNIT_CODING_COLUMNS.includes(field) && !TERM_CODING_COLUMNS.includes(field) && !dates.columns.includes(field)),
        ...dates.sent,
        ...(dto.termCode !== undefined ? ['termCode'] : []),
      ];

      // Revision context for the database trigger (ADR-043).
      await preparePatientRevision(tx, { actorId, existing, request: dto, changedFields: userFields });
      const updated = await tx.hydrationEntry.update({ where: { id }, data });
      await this.audit(tx, actorId, existing.userId, AuditAction.UPDATE, id, 'hydration_entry_updated', { changedFields: [...userFields].sort() });
      return hydrationEntryResponse(updated);
    });
  }

  async delete(actorId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockLogEntry(tx, 'HydrationEntry', id);
      const existing = await tx.hydrationEntry.findUniqueOrThrow({ where: { id } });
      await authorizeLogEntry(this.accessControl, tx, 'HydrationEntry', actorId, existing, 'DELETE');
      await recordOfflineChange(tx, 'DELETE', existing);
      await tx.hydrationEntry.delete({ where: { id } });
      await this.audit(tx, actorId, existing.userId, AuditAction.DELETE, id, 'hydration_entry_deleted');
      return { id, deleted: true };
    });
  }

  private audit(tx: Prisma.TransactionClient, actorId: string, subjectId: string, action: AuditAction, resourceId: string, operation: string, metadata: Record<string, unknown> = {}) {
    return this.auditService.record(
      { subjectId, actorId, action, resourceType: logResourceType('HydrationEntry'), resourceId, metadata: { operation, ...metadata } },
      tx,
    );
  }
}
