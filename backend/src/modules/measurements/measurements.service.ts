
import { randomUUID } from 'node:crypto';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import { withRevisionMarker, type RevisionColumns, type StoredProvenance } from '../health-records/record-markers.js';

import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import {
  AuditAction,
  type Measurement,
  MeasurementType,
  Prisma,
  RecordSource,
  VerificationStatus,
} from '../../generated/prisma/client.js';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { AuditService } from '../audit/audit.service.js';

import type { AccessPurpose } from '../access-control/constants/access-purposes.js';
import type { AuthorizationAction } from '../access-control/types/authorization.types.js';

import { CreateMeasurementDto } from './dto/create-measurement.dto.js';
import { UpdateMeasurementDto } from './dto/update-measurement.dto.js';
import { ListMeasurementsDto } from './dto/list-measurements.dto.js';
import {
  CreateBloodPressureDto,
  UpdateBloodPressureDto,
} from './dto/blood-pressure.dto.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { recordOfflineChange } from '../idempotency/offline-change.js';
import { dateEditFields, preferenceTimeZone, recordDateColumns, requestDate, storedDate, withDeclaredDates } from '../health-records/record-dates.js';
import { codeUnit } from '../units/unit-coding.js';
import { MEASUREMENT_UNIT_RULES } from '../units/measurement-units.js';
import { buildUnitDisplay, type UnitPreferences } from '../units/unit-display.js';
import { loadUnitPreferences } from '../units/unit-preferences.js';
import { UNIT_BY_CODE } from '../units/unit-registry.js';
import { assertNotSetAside, auditRestoredByDeletion, setAsideFor } from '../duplicates/set-aside.js';

/**
 * Typed response mapper for a measurement (M2.6, TD-39, ADR-055): the row with its provenance and revision markers.
 * For her own reads the additive `display` block (M2.3) shows the value in her preferred unit (null when she has none
 * for this kind); the raw value and unit are always present and unchanged. A shared read passes no preferences and
 * carries no block (her preferences are not shared).
 */
export function measurementResponse<R extends StoredProvenance & RevisionColumns & { value: Prisma.Decimal; unitCode: string | null }>(
  row: R,
  preferences?: UnitPreferences,
) {
  const base = withRevisionMarker(withDeclaredDates(row, 'Measurement', MEASUREMENT_DATES));
  return preferences === undefined
    ? base
    : { ...base, display: buildUnitDisplay(row.value.toFixed(), row.unitCode, preferences) };
}

/** The partial date of a reading (M2.8 stage D). A time is always stated, possibly as UNKNOWN. */
const MEASUREMENT_DATES = ['measured'] as const;

/**
 * List order: newest first, a period by its start, an UNKNOWN time by when the reading was saved (ordering only, never
 * shown as the time). The same expression is indexed by the migration.
 */
const LIST_ORDER = Prisma.sql`COALESCE("measuredAt", "measuredOn"::timestamp, "createdAt")`;

/** Columns the server derives from the unit; they are not fields she changes and are not listed as changed. */
const DERIVED_UNIT_FIELDS: readonly string[] = ['unitCode', 'unitMapping'];

@Injectable()
export class MeasurementsService {
  private static readonly MAX_METADATA_LENGTH = 16_384;

  /** Components of one blood-pressure reading, recorded only as a pair (ADR-044). */
  private static readonly BLOOD_PRESSURE_TYPES: ReadonlySet<MeasurementType> =
    new Set([
      MeasurementType.BLOOD_PRESSURE_SYSTOLIC,
      MeasurementType.BLOOD_PRESSURE_DIASTOLIC,
    ]);

  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly auditService: AuditService,
  ) {}

  private purposeFor(
    actorId: string,
    ownerId: string,
  ): AccessPurpose {
    return actorId === ownerId
      ? 'PERSONAL_HEALTH_MANAGEMENT'
      : 'CLINICAL_CARE';
  }

  private async authorizeMeasurement(
    tx: Prisma.TransactionClient,
    actorId: string,
    ownerId: string,
    measurementId: string,
    action: AuthorizationAction,
  ): Promise<void> {
    const decision = await this.accessControl.authorize(tx, {
      actorId,
      ownerId,
      resourceType: 'MEASUREMENT',
      resourceId: measurementId,
      action,
      requiredScope: 'MEASUREMENTS',
      purpose: this.purposeFor(actorId, ownerId),
    });

    if (!decision.authorized) {
      throw new NotFoundException('Measurement not found');
    }
  }

  private async authorizeCollection(
    tx: Prisma.TransactionClient,
    actorId: string,
    ownerId: string,
  ): Promise<void> {
    const decision = await this.accessControl.authorize(tx, {
      actorId,
      ownerId,
      resourceType: 'MEASUREMENT_COLLECTION',
      resourceId: ownerId,
      action: 'READ',
      requiredScope: 'MEASUREMENTS',
      purpose: this.purposeFor(actorId, ownerId),
    });

    if (!decision.authorized) {
      throw new ForbiddenException(
        'Unable to access measurement records',
      );
    }
  }

  /**
   * The unit as stored (the registry's display text, as the canonical spelling always was) with its registry code and
   * mapping (M2.3). A typed measurement must be a unit of its kind that it accepted before; `OTHER` takes any text and
   * is flagged when the registry does not know it.
   */
  private normalizeUnit(
    type: MeasurementType,
    value: string,
  ) {
    const unit = value.trim().replace(/\s+/g, ' ');
    const rule = MEASUREMENT_UNIT_RULES[type];

    if (rule === null) {
      if (!unit || unit.length > 32) {
        throw new BadRequestException(
          'A valid unit is required for OTHER measurements',
        );
      }

      return { unit, ...codeUnit(unit) };
    }

    if (!rule) {
      throw new BadRequestException(
        'Unsupported measurement type',
      );
    }

    const coding = codeUnit(unit, rule.kind);
    const registered = coding.unitCode === null ? undefined : UNIT_BY_CODE.get(coding.unitCode);

    if (!registered || !rule.codes.includes(registered.code)) {
      throw new BadRequestException(
        `Unit "${unit}" is not supported for measurement type "${type}"`,
      );
    }

    return { unit: registered.display, ...coding };
  }

  private assertDateRange(
    from?: string,
    to?: string,
  ): void {
    if (!from || !to) {
      return;
    }

    if (new Date(from).getTime() > new Date(to).getTime()) {
      throw new BadRequestException(
        'The from date cannot be later than the to date',
      );
    }
  }

  private normalizeMetadata(
    metadata: Record<string, unknown> | null | undefined,
  ): Prisma.InputJsonValue | undefined {
    if (metadata === undefined || metadata === null) {
      return undefined;
    }

    let serialized: string;

    try {
      serialized = JSON.stringify(metadata);
    } catch {
      throw new BadRequestException(
        'Invalid measurement metadata',
      );
    }

    if (
      !serialized ||
      serialized.length > MeasurementsService.MAX_METADATA_LENGTH
    ) {
      throw new BadRequestException(
        'Measurement metadata exceeds the permitted size',
      );
    }

    try {
      return JSON.parse(serialized) as Prisma.InputJsonValue;
    } catch {
      throw new BadRequestException(
        'Invalid measurement metadata',
      );
    }
  }

  /**
   * The rows a list covers. With `from` or `to`, an exact instant matches inside the range (as before) and a period when
   * its widest range (every time zone on Earth) overlaps it, as on the timeline; a reading with an UNKNOWN time has no
   * date to match, so a dated filter leaves it out.
   */
  private listConditions(ownerId: string, filters: ListMeasurementsDto): Prisma.Sql {
    const conditions: Prisma.Sql[] = [Prisma.sql`"userId" = ${ownerId}`];

    if (filters.type) {
      conditions.push(Prisma.sql`"type" = ${filters.type}::"MeasurementType"`);
    }

    if (filters.from) {
      const from = new Date(filters.from);
      conditions.push(Prisma.sql`(
        ("measuredPrecision" = 'DATETIME' AND "measuredAt" >= ${from})
        OR ("measuredPrecision" IN ('DAY', 'MONTH', 'YEAR') AND "femme_partial_date_latest"("measuredAt", "measuredOn", "measuredPrecision") > ${from})
      )`);
    }

    if (filters.to) {
      const to = new Date(filters.to);
      conditions.push(Prisma.sql`(
        ("measuredPrecision" = 'DATETIME' AND "measuredAt" <= ${to})
        OR ("measuredPrecision" IN ('DAY', 'MONTH', 'YEAR') AND "femme_partial_date_earliest"("measuredAt", "measuredOn", "measuredPrecision") <= ${to})
      )`);
    }

    return Prisma.join(conditions, ' AND ');
  }

  private async listForOwner(
    tx: Prisma.TransactionClient,
    ownerId: string,
    filters: ListMeasurementsDto,
    preferences?: UnitPreferences,
  ) {
    this.assertDateRange(filters.from, filters.to);

    const where = this.listConditions(ownerId, filters);
    const limit = filters.limit ?? 50;

    if (filters.cursor) {
      const known = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Measurement" WHERE "id" = ${filters.cursor} AND ${where}
      `;

      if (known.length === 0) {
        throw new BadRequestException(
          'The pagination cursor is invalid for these filters',
        );
      }
    }

    // The cursor's own position is read inside the query, so its time never travels through the application.
    const after = filters.cursor
      ? Prisma.sql`AND (${LIST_ORDER}, "id") < (SELECT ${LIST_ORDER}, "id" FROM "Measurement" WHERE "id" = ${filters.cursor})`
      : Prisma.empty;

    const page = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "Measurement"
      WHERE ${where} ${after}
      ORDER BY ${LIST_ORDER} DESC, "id" DESC
      LIMIT ${limit + 1}
    `;

    const found = page.length
      ? await tx.measurement.findMany({ where: { id: { in: page.map((row) => row.id) }, userId: ownerId } })
      : [];
    const byId = new Map(found.map((row) => [row.id, row]));
    const records = page.flatMap((row) => byId.get(row.id) ?? []);

    const hasMore = records.length > limit;
    const data = hasMore ? records.slice(0, limit) : records;

    return {
      data: data.map((record) => measurementResponse(record, preferences)),
      nextCursor: hasMore
        ? data[data.length - 1]?.id ?? null
        : null,
    };
  }

  async listMyMeasurements(
    userId: string,
    filters: ListMeasurementsDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.authorizeCollection(
        tx,
        userId,
        userId,
      );

      return this.listForOwner(tx, userId, filters, await loadUnitPreferences(tx, userId));
    });
  }

  async listSharedMeasurements(
    actorId: string,
    ownerId: string,
    filters: ListMeasurementsDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.authorizeCollection(
        tx,
        actorId,
        ownerId,
      );

      return this.listForOwner(tx, ownerId, filters);
    });
  }

  async getMeasurement(
    actorId: string,
    measurementId: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const measurement = await tx.measurement.findUnique({
        where: { id: measurementId },
      });

      if (!measurement) {
        throw new NotFoundException('Measurement not found');
      }

      await this.authorizeMeasurement(
        tx,
        actorId,
        measurement.userId,
        measurement.id,
        'READ',
      );

      return measurementResponse(
        measurement,
        actorId === measurement.userId ? await loadUnitPreferences(tx, actorId) : undefined,
      );
    });
  }


async createMeasurement(
  userId: string,
  dto: CreateMeasurementDto,
  claim?: IdempotencyClaim,
  channel: 'FORM' | 'TEXT' = 'FORM',
) {
  if (MeasurementsService.BLOOD_PRESSURE_TYPES.has(dto.type)) {
    throw new BadRequestException(
      'Blood pressure is recorded as a systolic/diastolic pair: use POST /health/measurements/blood-pressure',
    );
  }

  return this.prisma.$transaction(async (tx) => {
    const { unit, unitCode, unitMapping } = this.normalizeUnit(dto.type, dto.unit);
    const metadata = this.normalizeMetadata(dto.metadata);
    const measured = requestDate('measured', dto, await preferenceTimeZone(tx, userId));

    if (!measured) {
      throw new BadRequestException('A time is required: send measuredAt, or measuredOn with precision UNKNOWN if she does not know it');
    }

    const measurement = await tx.measurement.create({
      data: {
        userId,
        type: dto.type,
        value: new Prisma.Decimal(dto.value),
        unit,
        unitCode,
        unitMapping,
        ...recordDateColumns('measured', measured),
        ...(metadata !== undefined ? { metadata } : {}),
        ...(channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry),
      },
    });

    await this.authorizeMeasurement(
      tx,
      userId,
      measurement.userId,
      measurement.id,
      'CREATE',
    );

    await this.auditService.record(
      {
        subjectId: measurement.userId,
        actorId: userId,
        action: AuditAction.CREATE,
        resourceType: 'MEASUREMENT',
        resourceId: measurement.id,
        metadata: {
          operation: 'measurement_created',
          changedFields: [
            'type',
            'value',
            'unit',
            'measuredAt',
            ...dateEditFields(dto, MEASUREMENT_DATES).sent.filter((field) => field.endsWith('On')),
            ...(dto.metadata !== undefined ? ['metadata'] : []),
          ].sort(),
          source: RecordSource.USER_ENTERED,
          verification: VerificationStatus.UNVERIFIED,
        },
      },
      tx,
    );

    await recordIdempotency(tx, claim, measurement.id);

    return measurementResponse(measurement, await loadUnitPreferences(tx, userId));
  });
}


  async updateMeasurement(
    actorId: string,
    measurementId: string,
    dto: UpdateMeasurementDto,
  ) {
    const hasChanges =
      dto.type !== undefined ||
      dto.value !== undefined ||
      dto.unit !== undefined ||
      dto.measuredAt !== undefined ||
      dto.measuredOn !== undefined ||
      dto.metadata !== undefined;

    if (!hasChanges) {
      throw new BadRequestException(
        'At least one field must be supplied',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "Measurement"
        WHERE "id" = ${measurementId}
        FOR UPDATE
      `;

      if (lockedRows.length === 0) {
        throw new NotFoundException('Measurement not found');
      }

      const existing = await tx.measurement.findUnique({
        where: { id: measurementId },
      });

      if (!existing) {
        throw new NotFoundException('Measurement not found');
      }

      await this.authorizeMeasurement(
        tx,
        actorId,
        existing.userId,
        existing.id,
        'UPDATE',
      );

      this.assertNotPaired(existing.pairingId);
      assertNotSetAside(existing);

      if (
        dto.type !== undefined &&
        dto.type !== existing.type &&
        (MeasurementsService.BLOOD_PRESSURE_TYPES.has(dto.type) ||
          MeasurementsService.BLOOD_PRESSURE_TYPES.has(existing.type))
      ) {
        // A reading cannot become, or stop being, a blood-pressure component.
        throw new BadRequestException(
          'The type of a blood-pressure reading cannot be changed',
        );
      }

      const nextType = dto.type ?? existing.type;
      const nextUnit = dto.unit ?? existing.unit;

      const { unit, unitCode, unitMapping } = this.normalizeUnit(nextType, nextUnit);
      const metadata = this.normalizeMetadata(dto.metadata);
      // The registry reading follows the unit and the type it is read in; it is derived, never supplied.
      const reread = dto.unit !== undefined || dto.type !== undefined;
      const measured = requestDate('measured', dto, await preferenceTimeZone(tx, existing.userId), storedDate(existing, 'measured'));

      if (measured === null) {
        throw new BadRequestException('A time is required: send measuredAt, or measuredOn with precision UNKNOWN if she does not know it');
      }

      const data: Prisma.MeasurementUpdateInput = {
        ...(dto.type !== undefined ? { type: dto.type } : {}),
        ...(dto.value !== undefined
          ? { value: new Prisma.Decimal(dto.value) }
          : {}),
        ...(dto.unit !== undefined ? { unit } : {}),
        ...(reread ? { unitCode, unitMapping } : {}),
        ...(measured !== undefined ? recordDateColumns('measured', measured) : {}),
        ...(dto.metadata === null
          ? { metadata: Prisma.DbNull }
          : metadata !== undefined
            ? { metadata }
            : {}),
      };

      // The edit lists name what she sent: not the derived unit columns, and the date rather than the columns behind it.
      const dates = dateEditFields(dto, MEASUREMENT_DATES);
      const editedFields = [
        ...Object.keys(data).filter((field) => !DERIVED_UNIT_FIELDS.includes(field) && !dates.columns.includes(field)),
        ...dates.sent,
      ];

      // Revision context for the database trigger (ADR-043).
      await preparePatientRevision(tx, {
        actorId,
        existing,
        request: dto,
        changedFields: editedFields,
      });

      const updated = await tx.measurement.update({
        where: { id: measurementId },
        data,
      });

      await this.auditService.record(
        {
          subjectId: existing.userId,
          actorId,
          action: AuditAction.UPDATE,
          resourceType: 'MEASUREMENT',
          resourceId: measurementId,
          metadata: {
            operation: 'measurement_updated',
            changedFields: [...editedFields].sort(),
          },
        },
        tx,
      );

      return measurementResponse(updated, await loadUnitPreferences(tx, actorId));
    });
  }

  
async deleteMeasurement(
  actorId: string,
  measurementId: string,
) {
  return this.prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "Measurement"
      WHERE "id" = ${measurementId}
      FOR UPDATE
    `;

    if (lockedRows.length === 0) {
      throw new NotFoundException('Measurement not found');
    }

    const existing = await tx.measurement.findUnique({
      where: { id: measurementId },
    });

    if (!existing) {
      throw new NotFoundException('Measurement not found');
    }

    await this.authorizeMeasurement(
      tx,
      actorId,
      existing.userId,
      existing.id,
      'DELETE',
    );

    this.assertNotPaired(existing.pairingId);

    await recordOfflineChange(tx, 'DELETE', existing);
    const restored = await setAsideFor(tx, 'MEASUREMENT', [measurementId]);
    await tx.measurement.delete({
      where: { id: measurementId },
    });

    await this.auditService.record(
      {
        subjectId: existing.userId,
        actorId,
        action: AuditAction.DELETE,
        resourceType: 'MEASUREMENT',
        resourceId: measurementId,
        metadata: {
          operation: 'measurement_deleted',
        },
      },
      tx,
    );

    await auditRestoredByDeletion(tx, this.auditService, 'MEASUREMENT', actorId, restored);


    return {
      id: measurementId,
      deleted: true,
    };
  });
}

  // --- Blood pressure: one reading, two components (ADR-044) ---------------

  private assertNotPaired(pairingId: string | null): void {
    if (pairingId !== null) {
      throw new BadRequestException(
        'This reading is part of a blood-pressure pair: use /health/measurements/blood-pressure/:pairingId',
      );
    }
  }

  private assertPlausiblePair(
    systolic: Prisma.Decimal,
    diastolic: Prisma.Decimal,
  ): void {
    if (systolic.lte(diastolic)) {
      throw new BadRequestException(
        'Systolic pressure must be higher than diastolic pressure',
      );
    }
  }

  /**
   * Loads both components of a reading, optionally locking them, and checks
   * the actor may perform the action on each. Unknown and unauthorised
   * pairings look the same (404).
   */
  private async loadPair(
    tx: Prisma.TransactionClient,
    actorId: string,
    pairingId: string,
    action: AuthorizationAction,
    lock: boolean,
  ) {
    if (lock) {
      await tx.$queryRaw`
        SELECT "id"
        FROM "Measurement"
        WHERE "pairingId" = ${pairingId}
        ORDER BY "id"
        FOR UPDATE
      `;
    }

    const rows = await tx.measurement.findMany({
      where: { pairingId },
    });
    const systolic = rows.find(
      (row) => row.type === MeasurementType.BLOOD_PRESSURE_SYSTOLIC,
    );
    const diastolic = rows.find(
      (row) => row.type === MeasurementType.BLOOD_PRESSURE_DIASTOLIC,
    );

    if (rows.length !== 2 || !systolic || !diastolic) {
      throw new NotFoundException('Blood-pressure reading not found');
    }

    try {
      for (const row of [systolic, diastolic]) {
        await this.authorizeMeasurement(tx, actorId, row.userId, row.id, action);
      }
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw new NotFoundException('Blood-pressure reading not found');
      }
      throw error;
    }

    return { systolic, diastolic };
  }

  /**
   * API view of a reading. `revision` is the pair revision: it starts at 1
   * and grows with every correction of either component, so it serves as
   * `expectedRevision` for lost-update protection.
   */
  private toBloodPressure(pair: { systolic: Measurement; diastolic: Measurement }, preferences?: UnitPreferences, duplicateOfId: string | null = null) {
    const { systolic, diastolic } = pair;
    const when = withDeclaredDates(systolic, 'Measurement', MEASUREMENT_DATES) as unknown as { measuredAt: Date | null; measuredOn: unknown };

    return {
      pairingId: systolic.pairingId,
      /** The reading that counts instead (M2.4), by its pairing id; null unless this one is set aside. */
      duplicateOfId,
      measuredAt: when.measuredAt,
      measuredOn: when.measuredOn,
      unit: systolic.unit,
      revision: systolic.revision + diastolic.revision - 1,
      systolic: measurementResponse(systolic, preferences),
      diastolic: measurementResponse(diastolic, preferences),
    };
  }

  async createBloodPressure(
    userId: string,
    dto: CreateBloodPressureDto,
    claim?: IdempotencyClaim,
    channel: 'FORM' | 'TEXT' = 'FORM',
  ) {
    const systolicValue = new Prisma.Decimal(dto.systolic);
    const diastolicValue = new Prisma.Decimal(dto.diastolic);
    this.assertPlausiblePair(systolicValue, diastolicValue);

    return this.prisma.$transaction(async (tx) => {
      const { unit, unitCode, unitMapping } = this.normalizeUnit(
        MeasurementType.BLOOD_PRESSURE_SYSTOLIC,
        dto.unit,
      );
      const metadata = this.normalizeMetadata(dto.metadata);
      const pairingId = `bp_${randomUUID()}`;
      const measured = requestDate('measured', dto, await preferenceTimeZone(tx, userId));

      if (!measured) {
        throw new BadRequestException('A time is required: send measuredAt, or measuredOn with precision UNKNOWN if she does not know it');
      }

      const shared = {
        userId,
        unit,
        unitCode,
        unitMapping,
        // Both readings of a pair carry the same date in every column (the database checks it).
        ...recordDateColumns('measured', measured),
        pairingId,
        ...(metadata !== undefined ? { metadata } : {}),
        ...(channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry),
      };

      const systolic = await tx.measurement.create({
        data: {
          ...shared,
          type: MeasurementType.BLOOD_PRESSURE_SYSTOLIC,
          value: systolicValue,
        },
      });
      const diastolic = await tx.measurement.create({
        data: {
          ...shared,
          type: MeasurementType.BLOOD_PRESSURE_DIASTOLIC,
          value: diastolicValue,
        },
      });

      for (const row of [systolic, diastolic]) {
        await this.authorizeMeasurement(tx, userId, row.userId, row.id, 'CREATE');

        await this.auditService.record(
          {
            subjectId: row.userId,
            actorId: userId,
            action: AuditAction.CREATE,
            resourceType: 'MEASUREMENT',
            resourceId: row.id,
            metadata: {
              operation: 'blood_pressure_recorded',
              changedFields: [
                'type',
                'value',
                'unit',
                'measuredAt',
                ...dateEditFields(dto, MEASUREMENT_DATES).sent.filter((field) => field.endsWith('On')),
                ...(dto.metadata !== undefined && dto.metadata !== null
                  ? ['metadata']
                  : []),
              ].sort(),
              source: RecordSource.USER_ENTERED,
              verification: VerificationStatus.UNVERIFIED,
            },
          },
          tx,
        );
      }

      await recordIdempotency(tx, claim, pairingId);

      return this.toBloodPressure({ systolic, diastolic }, await loadUnitPreferences(tx, userId));
    });
  }

  async getBloodPressure(
    actorId: string,
    pairingId: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const pair = await this.loadPair(tx, actorId, pairingId, 'READ', false);
      const keptRowId = pair.systolic.duplicateOfId;
      const kept = keptRowId
        ? await tx.measurement.findFirst({ where: { id: keptRowId, userId: pair.systolic.userId }, select: { pairingId: true } })
        : null;

      return this.toBloodPressure(
        pair,
        actorId === pair.systolic.userId ? await loadUnitPreferences(tx, actorId) : undefined,
        kept?.pairingId ?? null,
      );
    });
  }

  async updateBloodPressure(
    actorId: string,
    pairingId: string,
    dto: UpdateBloodPressureDto,
  ) {
    const hasChanges =
      dto.systolic !== undefined ||
      dto.diastolic !== undefined ||
      dto.measuredAt !== undefined ||
      dto.measuredOn !== undefined ||
      dto.metadata !== undefined;

    if (!hasChanges) {
      throw new BadRequestException(
        'At least one field must be supplied',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await this.loadPair(tx, actorId, pairingId, 'UPDATE', true);
      assertNotSetAside(existing.systolic);

      const nextSystolic =
        dto.systolic !== undefined
          ? new Prisma.Decimal(dto.systolic)
          : existing.systolic.value;
      const nextDiastolic =
        dto.diastolic !== undefined
          ? new Prisma.Decimal(dto.diastolic)
          : existing.diastolic.value;
      this.assertPlausiblePair(nextSystolic, nextDiastolic);

      const metadata = this.normalizeMetadata(dto.metadata);

      const measured = requestDate('measured', dto, await preferenceTimeZone(tx, existing.systolic.userId), storedDate(existing.systolic, 'measured'));

      if (measured === null) {
        throw new BadRequestException('A time is required: send measuredAt, or measuredOn with precision UNKNOWN if she does not know it');
      }

      // Time and metadata describe the whole reading: always both rows.
      const shared: Prisma.MeasurementUpdateInput = {
        ...(measured !== undefined ? recordDateColumns('measured', measured) : {}),
        ...(dto.metadata === null
          ? { metadata: Prisma.DbNull }
          : metadata !== undefined
            ? { metadata }
            : {}),
      };

      const updates = [
        {
          row: existing.systolic,
          data: {
            ...shared,
            ...(dto.systolic !== undefined ? { value: nextSystolic } : {}),
          },
        },
        {
          row: existing.diastolic,
          data: {
            ...shared,
            ...(dto.diastolic !== undefined ? { value: nextDiastolic } : {}),
          },
        },
      ];

      const dates = dateEditFields(dto, MEASUREMENT_DATES);
      const changedFields = [
        ...(dto.systolic !== undefined ? ['systolic'] : []),
        ...(dto.diastolic !== undefined ? ['diastolic'] : []),
        ...Object.keys(shared).filter((field) => !dates.columns.includes(field)),
        ...dates.sent,
      ].sort();

      // One revision context for the reading; the database trigger records a
      // revision for each component that actually changes (ADR-043/044).
      await preparePatientRevision(tx, {
        actorId,
        existing: {
          id: pairingId,
          userId: existing.systolic.userId,
          revision: existing.systolic.revision + existing.diastolic.revision - 1,
        },
        request: dto,
        changedFields,
      });

      const result = { ...existing };

      for (const { row, data } of updates) {
        if (Object.keys(data).length === 0) {
          continue;
        }

        const updated = await tx.measurement.update({
          where: { id: row.id },
          data,
        });
        result[updated.type === MeasurementType.BLOOD_PRESSURE_SYSTOLIC ? 'systolic' : 'diastolic'] = updated;

        await this.auditService.record(
          {
            subjectId: existing.systolic.userId,
            actorId,
            action: AuditAction.UPDATE,
            resourceType: 'MEASUREMENT',
            resourceId: row.id,
            metadata: {
              operation: 'blood_pressure_updated',
              changedFields: [...Object.keys(data).filter((field) => !dates.columns.includes(field)), ...dates.sent].sort(),
            },
          },
          tx,
        );
      }

      return this.toBloodPressure(result, await loadUnitPreferences(tx, actorId));
    });
  }

  async deleteBloodPressure(
    actorId: string,
    pairingId: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await this.loadPair(tx, actorId, pairingId, 'DELETE', true);
      const ids = [existing.systolic.id, existing.diastolic.id];

      // Both components go together; their revisions are removed by the
      // database (ADR-043) and only content-free audit events remain.
      // the pair has one revision, as the API shows it
      await recordOfflineChange(tx, 'DELETE', { id: pairingId, revision: existing.systolic.revision + existing.diastolic.revision - 1 });
      const restored = await setAsideFor(tx, 'MEASUREMENT', ids);
      await tx.measurement.deleteMany({
        where: { id: { in: ids }, pairingId },
      });

      for (const id of ids) {
        await this.auditService.record(
          {
            subjectId: existing.systolic.userId,
            actorId,
            action: AuditAction.DELETE,
            resourceType: 'MEASUREMENT',
            resourceId: id,
            metadata: {
              operation: 'blood_pressure_deleted',
            },
          },
          tx,
        );
      }

      await auditRestoredByDeletion(tx, this.auditService, 'MEASUREMENT', actorId, restored);


      return {
        pairingId,
        deleted: true,
      };
    });
  }
}
