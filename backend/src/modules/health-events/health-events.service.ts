
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import { withRevisionMarker, type RevisionColumns, type StoredProvenance } from '../health-records/record-markers.js';

import {
  AuditAction,
  HealthEventType,
  Prisma,
  RecordSource,
  VerificationStatus,
} from '../../generated/prisma/client.js';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { AuditService } from '../audit/audit.service.js';

import type { AccessPurpose } from '../access-control/constants/access-purposes.js';
import type { AuthorizationAction } from '../access-control/types/authorization.types.js';

import { CreateHealthEventDto } from './dto/create-health-event.dto.js';
import { UpdateHealthEventDto } from './dto/update-health-event.dto.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import {
  assertRecordDateOrder,
  parseRecordDate,
  preferenceTimeZone,
  readRecordDate,
  recordDateColumns,
  withRecordDates,
} from '../health-records/record-dates.js';
import type { PermissionScope } from '../access-control/constants/permission-scopes.js';
import type { PartialDate } from '../health-records/partial-date.js';

/** Event types that may carry an end (plan §3.1). */
const TYPES_WITH_END: readonly HealthEventType[] = [HealthEventType.HOSPITAL_ADMISSION, HealthEventType.TREATMENT];
const DATE_FIELDS = ['occurred', 'ended'] as const;
/** Events that are a contact with healthcare (M2.5, IDN-012): they may name a clinician and a facility and hold documents. */
export const INTERACTION_TYPES: readonly HealthEventType[] = [HealthEventType.APPOINTMENT, HealthEventType.PROCEDURE, HealthEventType.HOSPITAL_ADMISSION];

/**
 * Scopes for reading an event, derived from the STORED row, never from the
 * request (plan §5.1, §5.2, D4): a gynaecological or obstetric event needs
 * HEALTH_TIMELINE AND REPRODUCTIVE_HEALTH.
 */
export function healthEventScopes(event: { category: string | null }): PermissionScope[] {
  return event.category ? ['HEALTH_TIMELINE', 'REPRODUCTIVE_HEALTH'] : ['HEALTH_TIMELINE'];
}

/** API shape of an event: partial dates serialised (plan §4.3). */
export function healthEventResponse(event: Record<string, unknown>) {
  return withRevisionMarker(withRecordDates(event, DATE_FIELDS) as Record<string, unknown> & { id: string } & StoredProvenance & RevisionColumns);
}

/** Newest first by sort key (plan §4.4); undated events last; ties by id. */
function byOccurredDescending(a: Record<string, unknown>, b: Record<string, unknown>): number {
  const ka = readRecordDate(a, 'occurred')?.sortKey() ?? null;
  const kb = readRecordDate(b, 'occurred')?.sortKey() ?? null;
  if (ka !== kb) {
    if (ka === null) return 1;
    if (kb === null) return -1;
    return kb - ka;
  }
  return String(b.id).localeCompare(String(a.id));
}

function assertInteraction(type: HealthEventType, clinicianName: string | null | undefined, facilityName: string | null | undefined): void {
  if ((clinicianName != null || facilityName != null) && !INTERACTION_TYPES.includes(type)) {
    throw new BadRequestException('Only an appointment, procedure or hospital admission can name a clinician or facility');
  }
}

/** An interaction carries the ids of its documents; other events cannot hold any and have no such field. */
function withDocuments<E extends { id: string; type: HealthEventType }>(event: E, documents: Map<string, string[]>) {
  return INTERACTION_TYPES.includes(event.type) ? { ...event, documentIds: documents.get(event.id) ?? [] } : event;
}

@Injectable()
export class HealthEventsService {
  private static readonly MAX_METADATA_LENGTH = 16_384;

  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly auditService: AuditService,
  ) {}

  private purposeFor(actorId: string, ownerId: string): AccessPurpose {
    return actorId === ownerId
      ? 'PERSONAL_HEALTH_MANAGEMENT'
      : 'CLINICAL_CARE';
  }

  private async authorizeEvent(
    tx: Prisma.TransactionClient,
    actorId: string,
    event: { id: string; userId: string; category: string | null },
    action: AuthorizationAction,
  ): Promise<void> {
    const decision = await this.accessControl.authorize(tx, {
      actorId,
      ownerId: event.userId,
      resourceType: 'HEALTH_EVENT',
      resourceId: event.id,
      action,
      requiredScopes: healthEventScopes(event),
      purpose: this.purposeFor(actorId, event.userId),
    });

    // Do not reveal another user's records to unauthorized actors.
    if (!decision.authorized) {
      throw new NotFoundException('Health event not found');
    }
  }

  private normalizeMetadata(
    metadata: Record<string, unknown> | undefined,
  ): Prisma.InputJsonValue | undefined {
    if (metadata === undefined) {
      return undefined;
    }

    let serialized: string;

    try {
      serialized = JSON.stringify(metadata);
    } catch {
      throw new BadRequestException('Invalid event metadata');
    }

    if (
      !serialized ||
      serialized.length > HealthEventsService.MAX_METADATA_LENGTH
    ) {
      throw new BadRequestException(
        'Event metadata exceeds the permitted size',
      );
    }

    try {
      return JSON.parse(serialized) as Prisma.InputJsonValue;
    } catch {
      throw new BadRequestException('Invalid event metadata');
    }
  }

  private async assertConditionOwnership(
    tx: Prisma.TransactionClient,
    userId: string,
    conditionId: string,
  ): Promise<void> {
    const condition = await tx.medicalCondition.findFirst({
      where: {
        id: conditionId,
        userId,
      },
      select: { id: true },
    });

    if (!condition) {
      throw new BadRequestException(
        'conditionId must reference a condition belonging to the authenticated user',
      );
    }
  }

  async listMyEvents(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const decision = await this.accessControl.authorize(tx, {
        actorId: userId,
        ownerId: userId,
        resourceType: 'HEALTH_EVENT_COLLECTION',
        resourceId: userId,
        action: 'READ',
        requiredScope: 'HEALTH_TIMELINE',
        purpose: 'PERSONAL_HEALTH_MANAGEMENT',
      });

      if (!decision.authorized) {
        throw new ForbiddenException('Unable to access health timeline');
      }

      const events = await tx.healthEvent.findMany({ where: { userId } });
      const documents = await this.linkedDocuments(tx, userId);
      return events.sort(byOccurredDescending).map((event) => healthEventResponse(withDocuments(event, documents)));
    });
  }

  async getEvent(actorId: string, eventId: string) {
    return this.prisma.$transaction(async (tx) => {
      const event = await tx.healthEvent.findUnique({
        where: { id: eventId },
      });

      if (!event) {
        throw new NotFoundException('Health event not found');
      }

      await this.authorizeEvent(tx, actorId, event, 'READ');

      // Which documents belong to it is hers to see; a document itself always needs its own permission.
      if (actorId !== event.userId) return healthEventResponse(event);
      return healthEventResponse(withDocuments(event, await this.linkedDocuments(tx, actorId, event.id)));
    });
  }

  /** Her documents that are not archived, by the interaction they belong to. */
  private async linkedDocuments(tx: Prisma.TransactionClient, userId: string, healthEventId?: string): Promise<Map<string, string[]>> {
    const rows = await tx.medicalDocument.findMany({
      where: { userId, healthEventId: healthEventId ?? { not: null }, status: { not: 'ARCHIVED' } },
      orderBy: [{ uploadedAt: 'asc' }, { id: 'asc' }],
      select: { id: true, healthEventId: true },
    });
    const byEvent = new Map<string, string[]>();
    for (const row of rows) byEvent.set(row.healthEventId!, [...(byEvent.get(row.healthEventId!) ?? []), row.id]);
    return byEvent;
  }

  async createEvent(
    userId: string,
    dto: CreateHealthEventDto,
    claim?: IdempotencyClaim,
    channel: 'FORM' | 'TEXT' = 'FORM',
  ) {
    return this.prisma.$transaction(async (tx) => {
      if (dto.conditionId) {
        await this.assertConditionOwnership(
          tx,
          userId,
          dto.conditionId,
        );
      }

      const metadata = this.normalizeMetadata(dto.metadata);

      const zone = await preferenceTimeZone(tx, userId);
      const occurred = parseRecordDate('occurred', { date: dto.occurredOn, legacyInstant: dto.occurredAt, legacyTimeZone: dto.timeZone }, zone);
      if (!occurred) {
        throw new BadRequestException('occurredOn (or occurredAt) is required');
      }
      const ended = parseRecordDate('ended', { date: dto.endedOn }, zone) ?? null;
      this.assertEventDates(dto.type, occurred, ended);
      assertInteraction(dto.type, dto.clinicianName ?? null, dto.facilityName ?? null);

      const event = await tx.healthEvent.create({
        data: {
          userId,
          type: dto.type,
          category: dto.category ?? null,
          title: dto.title,
          description: dto.description?.trim() || null,
          clinicianName: dto.clinicianName ?? null,
          facilityName: dto.facilityName ?? null,
          ...recordDateColumns('occurred', occurred),
          ...recordDateColumns('ended', ended),
          conditionId: dto.conditionId ?? null,
          ...(metadata !== undefined ? { metadata } : {}),

          // Provenance is assigned by the backend.
          ...(channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry),
        },
      });

      await this.authorizeEvent(tx, userId, event, 'CREATE');

      await this.auditService.record(
        {
          subjectId: userId,
          actorId: userId,
          action: AuditAction.CREATE,
          resourceType: 'HEALTH_EVENT',
          resourceId: event.id,
          metadata: {
            operation: 'health_event_created',
            changedFields: [
              'type',
              'title',
              'description',
              'occurredAt',
              ...(ended ? ['endedAt'] : []),
              ...(dto.category ? ['category'] : []),
              ...(dto.clinicianName ? ['clinicianName'] : []),
              ...(dto.facilityName ? ['facilityName'] : []),
              ...(dto.conditionId ? ['conditionId'] : []),
              ...(dto.metadata !== undefined ? ['metadata'] : []),
            ].sort(),
            source: RecordSource.USER_ENTERED,
            verification: VerificationStatus.UNVERIFIED,
          },
        },
        tx,
      );

      await recordIdempotency(tx, claim, event.id);

      // A new event has no document yet; the same shape as her read of it.
      return healthEventResponse(withDocuments(event, new Map()));
    });
  }

  /** End only for HOSPITAL_ADMISSION and TREATMENT; never a certain reversal (plan §3.1, §4). */
  private assertEventDates(type: HealthEventType, occurred: PartialDate | null, ended: PartialDate | null): void {
    if (ended && !TYPES_WITH_END.includes(type)) {
      throw new BadRequestException('Only a hospital admission or a treatment can have an end date');
    }
    assertRecordDateOrder(occurred, ended, 'endedOn cannot be before occurredOn');
  }

  /** The capture zone of a recorded instant never changes for the same instant (plan §4.1). */
  private assertCaptureUnchanged(field: 'occurred' | 'ended', existing: Record<string, unknown>, next: PartialDate | null | undefined): void {
    if (!next) return;
    const before = readRecordDate(existing, field)?.serialize();
    const after = next.serialize();
    if (before?.precision === 'DATETIME' && after.precision === 'DATETIME' && before.value === after.value &&
        (before.timeZone !== after.timeZone || before.timeZoneSource !== after.timeZoneSource)) {
      throw new ConflictException(`The capture time zone of ${field}On is immutable; correct the instant to record a new capture`);
    }
  }

  async updateEvent(
    actorId: string,
    eventId: string,
    dto: UpdateHealthEventDto,
  ) {
    const hasChanges =
      dto.type !== undefined ||
      dto.title !== undefined ||
      dto.description !== undefined ||
      dto.occurredAt !== undefined ||
      dto.occurredOn !== undefined ||
      dto.endedOn !== undefined ||
      dto.category !== undefined ||
      dto.clinicianName !== undefined ||
      dto.facilityName !== undefined ||
      dto.conditionId !== undefined ||
      dto.metadata !== undefined;

    if (!hasChanges) {
      throw new BadRequestException(
        'At least one field must be supplied',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      // Serialize concurrent updates and deletes.
      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "HealthEvent"
        WHERE "id" = ${eventId}
        FOR UPDATE
      `;

      if (lockedRows.length === 0) {
        throw new NotFoundException('Health event not found');
      }

      const existing = await tx.healthEvent.findUnique({
        where: { id: eventId },
      });

      if (!existing) {
        throw new NotFoundException('Health event not found');
      }

      await this.authorizeEvent(tx, actorId, existing, 'UPDATE');

      if (
        dto.conditionId !== undefined &&
        dto.conditionId !== null
      ) {
        await this.assertConditionOwnership(
          tx,
          existing.userId,
          dto.conditionId,
        );
      }

      const metadata = this.normalizeMetadata(dto.metadata);

      const zone = await preferenceTimeZone(tx, existing.userId);
      const occurred = parseRecordDate('occurred', { date: dto.occurredOn, legacyInstant: dto.occurredAt, legacyTimeZone: dto.timeZone }, zone);
      if (occurred === null) {
        throw new BadRequestException('occurredOn cannot be removed; send UNKNOWN when the date is not known');
      }
      const ended = parseRecordDate('ended', { date: dto.endedOn }, zone);
      this.assertCaptureUnchanged('occurred', existing, occurred);
      this.assertCaptureUnchanged('ended', existing, ended);
      this.assertEventDates(
        dto.type ?? existing.type,
        occurred ?? readRecordDate(existing, 'occurred'),
        ended !== undefined ? ended : readRecordDate(existing, 'ended'),
      );

      // The rules apply to the event as it would be after the edit.
      const nextType = dto.type ?? existing.type;
      assertInteraction(
        nextType,
        dto.clinicianName !== undefined ? dto.clinicianName : existing.clinicianName,
        dto.facilityName !== undefined ? dto.facilityName : existing.facilityName,
      );
      // Only an interaction can hold documents, so only leaving that group needs the check.
      if (INTERACTION_TYPES.includes(existing.type) && !INTERACTION_TYPES.includes(nextType) && (await tx.medicalDocument.count({ where: { healthEventId: eventId } })) > 0) {
        throw new BadRequestException('Unlink its documents before changing this to another kind of event');
      }

      const semanticChanges = [
        ...(dto.type !== undefined ? ['type'] : []),
        ...(dto.title !== undefined ? ['title'] : []),
        ...(dto.description !== undefined ? ['description'] : []),
        ...(occurred !== undefined ? ['occurredAt'] : []),
        ...(ended !== undefined ? ['endedAt'] : []),
        ...(dto.category !== undefined ? ['category'] : []),
        ...(dto.clinicianName !== undefined ? ['clinicianName'] : []),
        ...(dto.facilityName !== undefined ? ['facilityName'] : []),
        ...(dto.conditionId !== undefined ? ['conditionId'] : []),
        ...(metadata !== undefined ? ['metadata'] : []),
      ];

      const data: Prisma.HealthEventUpdateInput = {
        ...(dto.type !== undefined ? { type: dto.type } : {}),
        ...(dto.category !== undefined ? { category: dto.category } : {}),
        ...(dto.clinicianName !== undefined ? { clinicianName: dto.clinicianName } : {}),
        ...(dto.facilityName !== undefined ? { facilityName: dto.facilityName } : {}),
        ...(occurred !== undefined ? recordDateColumns('occurred', occurred) : {}),
        ...(ended !== undefined ? recordDateColumns('ended', ended) : {}),
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description?.trim() || null }
          : {}),
        ...(dto.conditionId !== undefined
          ? { conditionId: dto.conditionId }
          : {}),
        ...(metadata !== undefined ? { metadata } : {}),
      };

      // Revision context for the database trigger (ADR-043).
      await preparePatientRevision(tx, {
        actorId,
        existing,
        request: dto,
        changedFields: semanticChanges,
      });

      const updated = await tx.healthEvent.update({
        where: { id: eventId },
        data,
      });

      await this.auditService.record(
        {
          subjectId: existing.userId,
          actorId,
          action: AuditAction.UPDATE,
          resourceType: 'HEALTH_EVENT',
          resourceId: eventId,
          metadata: {
            operation: 'health_event_updated',
            changedFields: [...semanticChanges].sort(),
          },
        },
        tx,
      );

      return healthEventResponse(
        INTERACTION_TYPES.includes(updated.type) ? withDocuments(updated, await this.linkedDocuments(tx, actorId, updated.id)) : updated,
      );
    });
  }

  async deleteEvent(actorId: string, eventId: string) {
    return this.prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "HealthEvent"
        WHERE "id" = ${eventId}
        FOR UPDATE
      `;

      if (lockedRows.length === 0) {
        throw new NotFoundException('Health event not found');
      }

      const existing = await tx.healthEvent.findUnique({
        where: { id: eventId },
      });

      if (!existing) {
        throw new NotFoundException('Health event not found');
      }

      await this.authorizeEvent(tx, actorId, existing, 'DELETE');

      await tx.healthEvent.delete({
        where: { id: eventId },
      });

      await this.auditService.record(
        {
          subjectId: existing.userId,
          actorId,
          action: AuditAction.DELETE,
          resourceType: 'HEALTH_EVENT',
          resourceId: eventId,
          metadata: {
            operation: 'health_event_deleted',
          },
        },
        tx,
      );

      return {
        id: eventId,
        deleted: true,
      };
    });
  }
}
