import { findTerm, getVocabulary } from '../vocabularies/vocabulary-registry.js';
import { buildUnitDisplay, type UnitPreferences } from '../units/unit-display.js';
import { loadUnitPreferences } from '../units/unit-preferences.js';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import { withRevisionMarker, type RevisionColumns, type StoredProvenance } from '../health-records/record-markers.js';

import { ConfigService } from '@nestjs/config';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import {
  AuditAction,
  Prisma,
  RecordSource,
  VerificationStatus,
} from '../../generated/prisma/client.js';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { AuditService } from '../audit/audit.service.js';

import type { AccessPurpose } from '../access-control/constants/access-purposes.js';
import type { AuthorizationAction } from '../access-control/types/authorization.types.js';

import { parseCalendarDate, serializeCalendarDate } from '../../common/utils/calendar-date.js';

import { CreateReproductiveObservationDto } from './dto/create-reproductive-observation.dto.js';
import { UpdateReproductiveObservationDto } from './dto/update-reproductive-observation.dto.js';
import { ListReproductiveObservationsDto } from './dto/list-reproductive-observations.dto.js';

import { ReproductiveObservationValidator } from './reproductive-observation.validator.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { recordOfflineChange } from '../idempotency/offline-change.js';

interface ObservationCursor {
  version: 1;
  ownerId: string;
  filterKey: string;
  observedOn: string;
  id: string;
}

/** The stored indicator columns: the term and the vocabulary version it was recorded under (M2.3). The code was validated first. */
function indicatorColumns(code: string | null | undefined) {
  const vocabulary = getVocabulary('fertility-indicator');
  return code ? { indicatorCode: code, indicatorVersion: vocabulary?.version ?? null } : { indicatorCode: null, indicatorVersion: null };
}

/** Display text for a recorded indicator; a retired term still resolves, so an old entry keeps its meaning. */
function indicatorDisplayOf(code: string | null) {
  return code ? findTerm('fertility-indicator', code)?.display ?? null : null;
}

@Injectable()
export class ReproductiveObservationsService {
  private static readonly MAX_DETAILS_LENGTH = 16_384;

  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly auditService: AuditService,
    private readonly configService: ConfigService,
  ) {}

  private purposeFor(actorId: string, ownerId: string): AccessPurpose {
    return actorId === ownerId
      ? 'PERSONAL_HEALTH_MANAGEMENT'
      : 'CLINICAL_CARE';
  }

  private async authorizeObservation(
    tx: Prisma.TransactionClient,
    actorId: string,
    ownerId: string,
    observationId: string,
    action: AuthorizationAction,
  ): Promise<void> {
    const decision = await this.accessControl.authorize(tx, {
      actorId,
      ownerId,
      resourceType: 'REPRODUCTIVE_OBSERVATION',
      resourceId: observationId,
      action,
      requiredScope: 'REPRODUCTIVE_HEALTH',
      purpose: this.purposeFor(actorId, ownerId),
    });

    if (!decision.authorized) {
      throw new NotFoundException('Reproductive observation not found');
    }
  }

  private async authorizeCollection(
    tx: Prisma.TransactionClient,
    ownerId: string,
  ): Promise<void> {
    const decision = await this.accessControl.authorize(tx, {
      actorId: ownerId,
      ownerId,
      resourceType: 'REPRODUCTIVE_OBSERVATION_COLLECTION',
      resourceId: ownerId,
      action: 'READ',
      requiredScope: 'REPRODUCTIVE_HEALTH',
      purpose: 'PERSONAL_HEALTH_MANAGEMENT',
    });

    if (!decision.authorized) {
      throw new ForbiddenException(
        'Unable to access reproductive observations',
      );
    }
  }

  private assertDateRange(from?: string, to?: string): void {
    if (!from || !to) return;

    if (from > to) {
      throw new BadRequestException(
        'The from date cannot be later than the to date',
      );
    }
  }

  private normalizeDetails(
    value: Record<string, unknown> | null | undefined,
  ): Prisma.InputJsonValue | undefined {
    if (value === undefined || value === null) {
      return undefined;
    }

    let serialized: string;

    try {
      serialized = JSON.stringify(value);
    } catch {
      throw new BadRequestException('Invalid observation details');
    }

    if (
      !serialized ||
      serialized.length > ReproductiveObservationsService.MAX_DETAILS_LENGTH
    ) {
      throw new BadRequestException(
        'Observation details exceed the permitted size',
      );
    }

    try {
      return JSON.parse(serialized) as Prisma.InputJsonValue;
    } catch {
      throw new BadRequestException('Invalid observation details');
    }
  }

  private async assertCycleOwnership(
    tx: Prisma.TransactionClient,
    ownerId: string,
    cycleRecordId: string,
  ): Promise<void> {
    const cycle = await tx.cycleRecord.findFirst({
      where: {
        id: cycleRecordId,
        userId: ownerId,
      },
      select: { id: true },
    });

    if (!cycle) {
      throw new NotFoundException('Cycle record not found');
    }
  }

  private buildFilterKey(
    filters: ListReproductiveObservationsDto,
  ): string {
    return createHash('sha256')
      .update(
        JSON.stringify({
          type: filters.type ?? null,
          from: filters.from ?? null,
          to: filters.to ?? null,
          cycleRecordId: filters.cycleRecordId ?? null,
        }),
      )
      .digest('hex');
  }

  private getCursorSigningKey(): Buffer {
    const secret =
      this.configService.getOrThrow<string>('JWT_ACCESS_SECRET');

    return createHmac('sha256', secret)
      .update('FEMME:reproductive-observations:cursor-signing-key:v1')
      .digest();
  }

  private encodeCursor(
    record: { id: string; observedOn: Date },
    ownerId: string,
    filterKey: string,
  ): string {
    const cursor: ObservationCursor = {
      version: 1,
      ownerId,
      filterKey,
      observedOn: serializeCalendarDate(record.observedOn)!,
      id: record.id,
    };

    const payload = Buffer.from(JSON.stringify(cursor)).toString('base64url');

    const signature = createHmac('sha256', this.getCursorSigningKey())
      .update(payload)
      .digest('base64url');

    return `${payload}.${signature}`;
  }

  private decodeCursor(
    rawCursor: string,
    ownerId: string,
    filterKey: string,
  ): ObservationCursor {
    try {
      if (rawCursor.length > 1024) {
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

      const expectedSignature = createHmac(
        'sha256',
        this.getCursorSigningKey(),
      )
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

      if (
        candidate.version !== 1 ||
        candidate.ownerId !== ownerId ||
        candidate.filterKey !== filterKey ||
        typeof candidate.observedOn !== 'string' ||
        typeof candidate.id !== 'string' ||
        candidate.id.length === 0 ||
        candidate.id.length > 128
      ) {
        throw new Error('Invalid cursor fields');
      }

      const parsedDate = parseCalendarDate(candidate.observedOn);

      if (serializeCalendarDate(parsedDate) !== candidate.observedOn) {
        throw new Error('Invalid cursor date');
      }

      return {
        version: 1,
        ownerId,
        filterKey,
        observedOn: candidate.observedOn,
        id: candidate.id,
      };
    } catch {
      throw new BadRequestException(
        'The observation cursor is invalid, modified, or does not match this account and its filters',
      );
    }
  }

  private serializeObservation<
    T extends {
      id: string;
      userId: string;
      cycleRecordId: string | null;
      type: string;
      observedOn: Date;
      observedAt: Date | null;
      valueCode: string | null;
      numericValue: Prisma.Decimal | null;
      temperatureUnit: string | null;
      measurementMethod: string | null;
      indicatorCode: string | null;
      details: Prisma.JsonValue | null;
      notes: string | null;
      source: string;
      verification: string;
      createdAt: Date;
      updatedAt: Date;
    } & StoredProvenance & RevisionColumns,
  >(record: T, preferences?: UnitPreferences) {
    const serialized = withRevisionMarker({
      ...record,
      observedOn: serializeCalendarDate(record.observedOn),
      observedAt: record.observedAt?.toISOString() ?? null,
      numericValue: record.numericValue?.toString() ?? null,
      indicatorDisplay: indicatorDisplayOf(record.indicatorCode),
    });

    // Her own reads only (M2.3): the temperature in her preferred unit; the raw value and unit stay beside it.
    return preferences === undefined
      ? serialized
      : {
          ...serialized,
          display:
            record.numericValue && record.temperatureUnit
              ? buildUnitDisplay(
                  record.numericValue.toFixed(),
                  record.temperatureUnit === 'FAHRENHEIT' ? '[degF]' : record.temperatureUnit === 'CELSIUS' ? 'Cel' : null,
                  preferences,
                )
              : null,
        };
  }

  async listMyObservations(
    ownerId: string,
    filters: ListReproductiveObservationsDto,
  ) {
    this.assertDateRange(filters.from, filters.to);

    const limit = filters.limit ?? 30;
    const filterKey = this.buildFilterKey(filters);

    const cursor = filters.cursor
      ? this.decodeCursor(filters.cursor, ownerId, filterKey)
      : null;

    const observedOn: Prisma.DateTimeFilter = {};

    if (filters.from) {
      observedOn.gte = parseCalendarDate(filters.from);
    }

    if (filters.to) {
      observedOn.lte = parseCalendarDate(filters.to);
    }

    const where: Prisma.ReproductiveObservationWhereInput = {
      userId: ownerId,
      ...(filters.type ? { type: filters.type } : {}),
      ...(filters.cycleRecordId
        ? { cycleRecordId: filters.cycleRecordId }
        : {}),
      ...(filters.from || filters.to ? { observedOn } : {}),
      ...(cursor
        ? {
            OR: [
              {
                observedOn: {
                  lt: parseCalendarDate(cursor.observedOn),
                },
              },
              {
                observedOn: parseCalendarDate(cursor.observedOn),
                id: { lt: cursor.id },
              },
            ],
          }
        : {}),
    };

    return this.prisma.$transaction(async (tx) => {
      await this.authorizeCollection(tx, ownerId);

      const records = await tx.reproductiveObservation.findMany({
        where,
        orderBy: [{ observedOn: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      });
      const preferences = await loadUnitPreferences(tx, ownerId);

      const hasMore = records.length > limit;
      const page = hasMore ? records.slice(0, limit) : records;
      const last = page[page.length - 1];

      return {
        data: page.map((record) => this.serializeObservation(record, preferences)),
        pageInfo: {
          limit,
          hasMore,
          nextCursor:
            hasMore && last
              ? this.encodeCursor(last, ownerId, filterKey)
              : null,
        },
        appliedFilters: {
          type: filters.type ?? null,
          from: filters.from ?? null,
          to: filters.to ?? null,
          cycleRecordId: filters.cycleRecordId ?? null,
        },
      };
    });
  }

  async getObservation(actorId: string, observationId: string) {
    return this.prisma.$transaction(async (tx) => {
      const observation = await tx.reproductiveObservation.findUnique({
        where: { id: observationId },
      });

      if (!observation) {
        throw new NotFoundException('Reproductive observation not found');
      }

      await this.authorizeObservation(
        tx,
        actorId,
        observation.userId,
        observation.id,
        'READ',
      );

      return this.serializeObservation(
        observation,
        actorId === observation.userId ? await loadUnitPreferences(tx, actorId) : undefined,
      );
    });
  }

  async createObservation(
    ownerId: string,
    dto: CreateReproductiveObservationDto,
    claim?: IdempotencyClaim,
    channel: 'FORM' | 'TEXT' = 'FORM',
  ) {
    ReproductiveObservationValidator.assertCreatePayload({
      type: dto.type,
      valueCode: dto.valueCode,
      numericValue: dto.numericValue,
      temperatureUnit: dto.temperatureUnit,
      measurementMethod: dto.measurementMethod,
      details: dto.details,
      notes: dto.notes,
      indicatorCode: dto.indicatorCode,
    });

    const observedOn = parseCalendarDate(dto.observedOn);
    const observedAt = dto.observedAt
      ? new Date(dto.observedAt)
      : null;

    if (observedAt && !Number.isFinite(observedAt.getTime())) {
      throw new BadRequestException('Invalid observedAt timestamp');
    }

    const details = this.normalizeDetails(dto.details);

    return this.prisma.$transaction(async (tx) => {
      if (dto.cycleRecordId) {
        await this.assertCycleOwnership(tx, ownerId, dto.cycleRecordId);
      }

      const observation = await tx.reproductiveObservation.create({
        data: {
          userId: ownerId,
          cycleRecordId: dto.cycleRecordId ?? null,
          type: dto.type,
          observedOn,
          observedAt,
          valueCode: dto.valueCode ?? null,
          ...indicatorColumns(dto.indicatorCode),
          numericValue:
            dto.numericValue !== undefined && dto.numericValue !== null
              ? new Prisma.Decimal(dto.numericValue)
              : null,
          temperatureUnit: dto.temperatureUnit ?? null,
          measurementMethod: dto.measurementMethod ?? null,
          ...(dto.details === null
            ? { details: Prisma.DbNull }
            : details !== undefined
              ? { details }
              : {}),
          notes: dto.notes?.trim() || null,
          ...(channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry),
        },
      });

      await this.authorizeObservation(
        tx,
        ownerId,
        ownerId,
        observation.id,
        'CREATE',
      );

      await this.auditService.record(
        {
          subjectId: ownerId,
          actorId: ownerId,
          action: AuditAction.CREATE,
          resourceType: 'REPRODUCTIVE_OBSERVATION',
          resourceId: observation.id,
          metadata: {
            operation: 'reproductive_observation_created',
            changedFields: [
              'type',
              'observedOn',
              ...(dto.observedAt !== undefined ? ['observedAt'] : []),
              ...(dto.cycleRecordId !== undefined ? ['cycleRecordId'] : []),
              ...(dto.valueCode !== undefined ? ['valueCode'] : []),
              ...(dto.indicatorCode !== undefined ? ['indicatorCode'] : []),
              ...(dto.numericValue !== undefined ? ['numericValue'] : []),
              ...(dto.temperatureUnit !== undefined
                ? ['temperatureUnit']
                : []),
              ...(dto.measurementMethod !== undefined
                ? ['measurementMethod']
                : []),
              ...(dto.details !== undefined ? ['details'] : []),
              ...(dto.notes !== undefined ? ['notes'] : []),
            ].sort(),
            source: RecordSource.USER_ENTERED,
            verification: VerificationStatus.UNVERIFIED,
          },
        },
        tx,
      );

      await recordIdempotency(tx, claim, observation.id);

      return this.serializeObservation(observation, await loadUnitPreferences(tx, ownerId));
    });
  }

  async updateObservation(
    actorId: string,
    observationId: string,
    dto: UpdateReproductiveObservationDto,
  ) {
    const hasChanges = Object.values(dto).some(
      (value) => value !== undefined,
    );

    if (!hasChanges) {
      throw new BadRequestException(
        'At least one field must be supplied',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "ReproductiveObservation"
        WHERE "id" = ${observationId}
        FOR UPDATE
      `;

      if (lockedRows.length === 0) {
        throw new NotFoundException('Reproductive observation not found');
      }

      const existing = await tx.reproductiveObservation.findUnique({
        where: { id: observationId },
      });

      if (!existing) {
        throw new NotFoundException('Reproductive observation not found');
      }

      await this.authorizeObservation(
        tx,
        actorId,
        existing.userId,
        existing.id,
        'UPDATE',
      );

      const nextCycleRecordId =
        dto.cycleRecordId !== undefined
          ? dto.cycleRecordId
          : existing.cycleRecordId;

      if (nextCycleRecordId) {
        await this.assertCycleOwnership(
          tx,
          existing.userId,
          nextCycleRecordId,
        );
      }

      const nextObservedOn =
        dto.observedOn !== undefined
          ? parseCalendarDate(dto.observedOn)
          : existing.observedOn;

      const nextObservedAt =
        dto.observedAt !== undefined
          ? dto.observedAt
            ? new Date(dto.observedAt)
            : null
          : existing.observedAt;

      if (
        nextObservedAt &&
        !Number.isFinite(nextObservedAt.getTime())
      ) {
        throw new BadRequestException('Invalid observedAt timestamp');
      }

      const nextValueCode =
        dto.valueCode !== undefined
          ? dto.valueCode
          : existing.valueCode;

      const nextIndicatorCode =
        dto.indicatorCode !== undefined
          ? dto.indicatorCode
          : existing.indicatorCode;

      const nextNumericValue =
        dto.numericValue !== undefined
          ? dto.numericValue === null
            ? null
            : new Prisma.Decimal(dto.numericValue)
          : existing.numericValue;

      const nextTemperatureUnit =
        dto.temperatureUnit !== undefined
          ? dto.temperatureUnit
          : existing.temperatureUnit;

      const nextMeasurementMethod =
        dto.measurementMethod !== undefined
          ? dto.measurementMethod
          : existing.measurementMethod;

      const nextDetails =
        dto.details !== undefined
          ? dto.details
          : existing.details;

      const nextNotes =
        dto.notes !== undefined
          ? dto.notes?.trim() || null
          : existing.notes;

      ReproductiveObservationValidator.assertCompleteObservation({
        type: existing.type,
        valueCode: nextValueCode,
        indicatorCode: nextIndicatorCode,
        numericValue: nextNumericValue,
        temperatureUnit: nextTemperatureUnit,
        measurementMethod: nextMeasurementMethod,
        details: nextDetails,
        notes: nextNotes,
      });

      const normalizedDetails = this.normalizeDetails(
        dto.details === undefined || dto.details === null
          ? undefined
          : dto.details,
      );

      const data: Prisma.ReproductiveObservationUncheckedUpdateInput = {
        ...(dto.observedOn !== undefined
          ? { observedOn: nextObservedOn }
          : {}),
        ...(dto.observedAt !== undefined
          ? { observedAt: nextObservedAt }
          : {}),
        ...(dto.cycleRecordId !== undefined
          ? { cycleRecordId: nextCycleRecordId }
          : {}),
        ...(dto.valueCode !== undefined
          ? { valueCode: nextValueCode }
          : {}),
        ...(dto.indicatorCode !== undefined
          ? indicatorColumns(dto.indicatorCode)
          : {}),
        ...(dto.numericValue !== undefined
          ? { numericValue: nextNumericValue }
          : {}),
        ...(dto.temperatureUnit !== undefined
          ? { temperatureUnit: nextTemperatureUnit }
          : {}),
        ...(dto.measurementMethod !== undefined
          ? { measurementMethod: nextMeasurementMethod }
          : {}),
        ...(dto.details === null
          ? { details: Prisma.DbNull }
          : normalizedDetails !== undefined
            ? { details: normalizedDetails }
            : {}),
        ...(dto.notes !== undefined
          ? { notes: nextNotes }
          : {}),
      };

      // Revision context for the database trigger (ADR-043).
      await preparePatientRevision(tx, {
        actorId,
        existing,
        request: dto,
        changedFields: Object.keys(data).filter((field) => field !== 'indicatorVersion'),
      });

      const updated = await tx.reproductiveObservation.update({
        where: { id: observationId },
        data,
      });

      await this.auditService.record(
        {
          subjectId: existing.userId,
          actorId,
          action: AuditAction.UPDATE,
          resourceType: 'REPRODUCTIVE_OBSERVATION',
          resourceId: observationId,
          metadata: {
            operation: 'reproductive_observation_updated',
            changedFields: Object.keys(data).filter((field) => field !== 'indicatorVersion').sort(),
          },
        },
        tx,
      );

      return this.serializeObservation(updated, await loadUnitPreferences(tx, actorId));
    });
  }

  async deleteObservation(actorId: string, observationId: string) {
    return this.prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "ReproductiveObservation"
        WHERE "id" = ${observationId}
        FOR UPDATE
      `;

      if (lockedRows.length === 0) {
        throw new NotFoundException('Reproductive observation not found');
      }

      const existing = await tx.reproductiveObservation.findUnique({
        where: { id: observationId },
      });

      if (!existing) {
        throw new NotFoundException('Reproductive observation not found');
      }

      await this.authorizeObservation(
        tx,
        actorId,
        existing.userId,
        existing.id,
        'DELETE',
      );

      await recordOfflineChange(tx, 'DELETE', existing);
      await tx.reproductiveObservation.delete({
        where: { id: observationId },
      });

      await this.auditService.record(
        {
          subjectId: existing.userId,
          actorId,
          action: AuditAction.DELETE,
          resourceType: 'REPRODUCTIVE_OBSERVATION',
          resourceId: observationId,
          metadata: {
            operation: 'reproductive_observation_deleted',
          },
        },
        tx,
      );

      return {
        id: observationId,
        deleted: true,
      };
    });
  }
}