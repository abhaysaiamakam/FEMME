
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AuditAction,
  MeasurementType,
  Prisma,
  RecordSource,
  VerificationStatus,
} from '../../../generated/prisma/client.js';

import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';

import { MeasurementsService } from '../measurements.service.js';

describe('MeasurementsService', () => {
  const ownerId = 'measurement-owner-1';
  const recipientId = 'measurement-recipient-1';
  const measurementId = 'measurement-test-1';

  const measuredAt = new Date('2026-01-10T10:00:00.000Z');

  const measurement = {
    id: measurementId,
    userId: ownerId,
    type: MeasurementType.WEIGHT,
    value: new Prisma.Decimal('64.2500'),
    unit: 'kg',
    unitCode: 'kg',
    unitMapping: 'EXACT',
    measuredAt,
    source: RecordSource.USER_ENTERED,
    verification: VerificationStatus.UNVERIFIED,
    metadata: null,
    pairingId: null,
    pairingReviewRequired: false,
    revision: 1,
    lastCorrectedAt: null,
    createdAt: new Date('2026-01-10T10:01:00.000Z'),
  };

  const secondMeasurement = {
    ...measurement,
    id: 'measurement-test-2',
    value: new Prisma.Decimal('65.0000'),
    measuredAt: new Date('2026-01-11T10:00:00.000Z'),
  };

  // The stored instant is also given as its partial date (M2.8): the same instant, no zone captured.
  const view = (row: typeof measurement) => ({
    ...row,
    measuredOn: { value: row.measuredAt.toISOString(), precision: 'DATETIME', timeZone: null, timeZoneSource: 'NOT_CAPTURED' },
    display: null,
  });

  /** The list is one SQL query (periods have no single column to order or filter by): its text and bound values. */
  const queries = () =>
    (tx.$queryRaw.mock.calls as unknown as Array<[TemplateStringsArray, ...unknown[]]>).map(([strings, ...values]) => Prisma.sql(strings, ...values));
  const pageQuery = () => queries().at(-1)!;

  const tx = {
    measurement: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    userPreferences: { findUnique: vi.fn() },
    $queryRaw: vi.fn(),
  };

  const prisma = {
    $transaction: vi.fn(
      async (callback: (transaction: typeof tx) => unknown) =>
        callback(tx),
    ),
  };

  const accessControl = {
    authorize: vi.fn(),
  };

  const auditService = {
    record: vi.fn(),
  };

  let service: MeasurementsService;

  beforeEach(() => {
    vi.clearAllMocks();

    tx.measurement.findMany.mockResolvedValue([measurement]);
    tx.measurement.findFirst.mockResolvedValue({
      id: measurementId,
    });
    tx.measurement.findUnique.mockResolvedValue(measurement);
    tx.measurement.create.mockResolvedValue(measurement);
    tx.measurement.update.mockResolvedValue(measurement);
    tx.measurement.delete.mockResolvedValue(measurement);

    tx.userPreferences.findUnique.mockResolvedValue(null);
    tx.$queryRaw.mockResolvedValue([{ id: measurementId }]);

    accessControl.authorize.mockResolvedValue({
      authorized: true,
      reason: 'RESOURCE_OWNER',
    });

    auditService.record.mockResolvedValue({
      id: 'measurement-audit-1',
    });

    service = new MeasurementsService(
      prisma as never,
      accessControl as never,
      auditService as never,
    );
  });

  describe('listMyMeasurements', () => {
    it('authorizes the owner and returns paginated measurement history', async () => {
      const result = await service.listMyMeasurements(ownerId, {
        limit: 50,
      });

      expect(result).toEqual({
        data: [view(measurement)],
        nextCursor: null,
      });

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          resourceType: 'MEASUREMENT_COLLECTION',
          resourceId: ownerId,
          action: 'READ',
          requiredScope: 'MEASUREMENTS',
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );

      expect(pageQuery().sql).toContain('ORDER BY COALESCE("measuredAt", "measuredOn"::timestamp, "createdAt") DESC, "id" DESC');
      expect(pageQuery().values).toEqual([ownerId, 51]);
      expect(tx.measurement.findMany).toHaveBeenCalledWith({
        where: { id: { in: [measurementId] }, userId: ownerId },
      });
    });

    it('filters measurement history by type', async () => {
      await service.listMyMeasurements(ownerId, {
        type: MeasurementType.WEIGHT,
        limit: 50,
      });

      expect(pageQuery().sql).toContain('"type" = ?::"MeasurementType"');
      expect(pageQuery().values).toEqual([ownerId, MeasurementType.WEIGHT, 51]);
    });

    it('filters measurement history by date range', async () => {
      const from = '2026-01-01T00:00:00.000Z';
      const to = '2026-01-31T23:59:59.999Z';

      await service.listMyMeasurements(ownerId, {
        from,
        to,
        limit: 50,
      });

      expect(pageQuery().sql).toContain('"measuredAt" >= ?');
      expect(pageQuery().sql).toContain('"measuredAt" <= ?');
      expect(pageQuery().values).toEqual([ownerId, new Date(from), new Date(from), new Date(to), new Date(to), 51]);
    });

    it('rejects a date range where from is later than to', async () => {
      await expect(
        service.listMyMeasurements(ownerId, {
          from: '2026-02-01T00:00:00.000Z',
          to: '2026-01-01T00:00:00.000Z',
          limit: 50,
        }),
      ).rejects.toThrow(BadRequestException);

      expect(tx.measurement.findMany).not.toHaveBeenCalled();
      expect(tx.$queryRaw).not.toHaveBeenCalled();
    });

    it('returns a next cursor when another page exists', async () => {
      tx.$queryRaw.mockResolvedValue([{ id: measurement.id }, { id: secondMeasurement.id }]);
      tx.measurement.findMany.mockResolvedValue([
        measurement,
        secondMeasurement,
      ]);

      const result = await service.listMyMeasurements(ownerId, {
        limit: 1,
      });

      expect(result.data).toEqual([view(measurement)]);
      expect(result.nextCursor).toBe(measurement.id);
    });

    it('validates the cursor against the active filters', async () => {
      await service.listMyMeasurements(ownerId, {
        type: MeasurementType.WEIGHT,
        cursor: measurementId,
        limit: 20,
      });

      const [known, page] = queries();
      expect(known.values).toEqual([measurementId, ownerId, MeasurementType.WEIGHT]);
      expect(page.sql).toContain('< (SELECT COALESCE("measuredAt", "measuredOn"::timestamp, "createdAt"), "id" FROM "Measurement" WHERE "id" = ?)');
      expect(page.values).toEqual([ownerId, MeasurementType.WEIGHT, measurementId, 21]);
    });

    it('rejects a cursor that does not match the active filters', async () => {
      tx.$queryRaw.mockResolvedValue([]);

      await expect(
        service.listMyMeasurements(ownerId, {
          type: MeasurementType.HEIGHT,
          cursor: measurementId,
          limit: 20,
        }),
      ).rejects.toThrow(
        'The pagination cursor is invalid for these filters',
      );

      expect(tx.measurement.findMany).not.toHaveBeenCalled();
    });

    it('does not query measurements when collection authorization fails', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'INVALID_REQUEST',
      });

      await expect(
        service.listMyMeasurements(ownerId, {
          limit: 50,
        }),
      ).rejects.toThrow(ForbiddenException);

      expect(tx.measurement.findMany).not.toHaveBeenCalled();
    });
  });

  describe('listSharedMeasurements', () => {
    it('authorizes clinician access using the MEASUREMENTS scope', async () => {
      await service.listSharedMeasurements(
        recipientId,
        ownerId,
        { limit: 50 },
      );

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: recipientId,
          ownerId,
          resourceType: 'MEASUREMENT_COLLECTION',
          action: 'READ',
          requiredScope: 'MEASUREMENTS',
          purpose: 'CLINICAL_CARE',
        }),
      );

      expect(pageQuery().values).toEqual([ownerId, 51]);
      expect(tx.measurement.findMany).toHaveBeenCalledWith({
        where: { id: { in: [measurementId] }, userId: ownerId },
      });
    });

    it('does not retrieve shared records when authorization fails', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'PERMISSION_NOT_FOUND',
      });

      await expect(
        service.listSharedMeasurements(
          recipientId,
          ownerId,
          { limit: 50 },
        ),
      ).rejects.toThrow(ForbiddenException);

      expect(tx.measurement.findMany).not.toHaveBeenCalled();
    });

    it('also authorizes the collection when actor and owner are identical', async () => {
      await service.listSharedMeasurements(
        ownerId,
        ownerId,
        { limit: 50 },
      );

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          requiredScope: 'MEASUREMENTS',
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );
    });
  });

  describe('getMeasurement', () => {
    it('allows the owner to read their measurement', async () => {
      const result = await service.getMeasurement(
        ownerId,
        measurementId,
      );

      expect(result).toEqual(view(measurement));

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          resourceType: 'MEASUREMENT',
          resourceId: measurementId,
          action: 'READ',
          requiredScope: 'MEASUREMENTS',
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );
    });

    it('uses clinical-care authorization for another user', async () => {
      await service.getMeasurement(
        recipientId,
        measurementId,
      );

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: recipientId,
          ownerId,
          resourceType: 'MEASUREMENT',
          resourceId: measurementId,
          action: 'READ',
          requiredScope: 'MEASUREMENTS',
          purpose: 'CLINICAL_CARE',
        }),
      );
    });

    it('denies access when authorization fails', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'PERMISSION_NOT_FOUND',
      });

      await expect(
        service.getMeasurement(
          recipientId,
          measurementId,
        ),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws when the measurement does not exist', async () => {
      tx.measurement.findUnique.mockResolvedValue(null);

      await expect(
        service.getMeasurement(ownerId, measurementId),
      ).rejects.toThrow(NotFoundException);

      expect(accessControl.authorize).not.toHaveBeenCalled();
    });
  });

  describe('createMeasurement', () => {
    it('creates an unverified user-entered measurement', async () => {
      const result = await service.createMeasurement(ownerId, {
        type: MeasurementType.WEIGHT,
        value: 64.25,
        unit: 'kg',
        measuredAt: '2026-01-10T10:00:00.000Z',
      });

      expect(result).toEqual(view(measurement));

      const createCall = tx.measurement.create.mock.calls[0][0];

      expect(createCall.data).toEqual(
        expect.objectContaining({
          userId: ownerId,
          type: MeasurementType.WEIGHT,
          unit: 'kg',
          source: RecordSource.USER_ENTERED,
          verification: VerificationStatus.UNVERIFIED,
        }),
      );

      expect(createCall.data.value.toString()).toBe('64.25');

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          resourceType: 'MEASUREMENT',
          action: 'CREATE',
          requiredScope: 'MEASUREMENTS',
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );

      expect(auditService.record).toHaveBeenCalledOnce();
    });

    it('accepts valid units for each single-component measurement type', async () => {
      const supported: Array<{
        type: MeasurementType;
        unit: string;
      }> = [
        { type: MeasurementType.WEIGHT, unit: 'kg' },
        { type: MeasurementType.HEIGHT, unit: 'cm' },
        {
          type: MeasurementType.BODY_TEMPERATURE,
          unit: '°C',
        },
        {
          type: MeasurementType.BLOOD_GLUCOSE,
          unit: 'mg/dL',
        },
        { type: MeasurementType.HEART_RATE, unit: 'bpm' },
        { type: MeasurementType.OTHER, unit: 'custom-unit' },
      ];

      for (const entry of supported) {
        await service.createMeasurement(ownerId, {
          ...entry,
          value: 10,
          measuredAt: '2026-01-10T10:00:00.000Z',
        });
      }

      expect(tx.measurement.create).toHaveBeenCalledTimes(
        supported.length,
      );
    });

    it('refuses standalone blood-pressure components before any write (ADR-044)', async () => {
      for (const type of [
        MeasurementType.BLOOD_PRESSURE_SYSTOLIC,
        MeasurementType.BLOOD_PRESSURE_DIASTOLIC,
      ]) {
        await expect(
          service.createMeasurement(ownerId, {
            type,
            value: 120,
            unit: 'mmHg',
            measuredAt: '2026-01-10T10:00:00.000Z',
          }),
        ).rejects.toThrow(BadRequestException);
      }

      expect(tx.measurement.create).not.toHaveBeenCalled();
    });

    it('normalizes case-insensitive standard unit values', async () => {
      await service.createMeasurement(ownerId, {
        type: MeasurementType.WEIGHT,
        value: 64,
        unit: 'KG',
        measuredAt: '2026-01-10T10:00:00.000Z',
      });

      const createCall = tx.measurement.create.mock.calls[0][0];

      expect(createCall.data.unit).toBe('kg');
    });

    it('rejects a unit that does not match the measurement type', async () => {
      await expect(
        service.createMeasurement(ownerId, {
          type: MeasurementType.WEIGHT,
          value: 64,
          unit: 'cm',
          measuredAt: '2026-01-10T10:00:00.000Z',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(tx.measurement.create).not.toHaveBeenCalled();
    });

    it('rejects unsupported standard units', async () => {
      await expect(
        service.createMeasurement(ownerId, {
          type: MeasurementType.HEART_RATE,
          value: 70,
          unit: 'kg',
          measuredAt: '2026-01-10T10:00:00.000Z',
        }),
      ).rejects.toThrow('is not supported');
    });

    it('stores optional structured metadata', async () => {
      await service.createMeasurement(ownerId, {
        type: MeasurementType.WEIGHT,
        value: 64,
        unit: 'kg',
        measuredAt: '2026-01-10T10:00:00.000Z',
        metadata: {
          context: 'morning',
          device: 'digital-scale',
        },
      });

      const createCall = tx.measurement.create.mock.calls[0][0];

      expect(createCall.data.metadata).toEqual({
        context: 'morning',
        device: 'digital-scale',
      });
    });

    it('rejects oversized metadata', async () => {
      await expect(
        service.createMeasurement(ownerId, {
          type: MeasurementType.WEIGHT,
          value: 64,
          unit: 'kg',
          measuredAt: '2026-01-10T10:00:00.000Z',
          metadata: {
            content: 'x'.repeat(17_000),
          },
        }),
      ).rejects.toThrow(
        'Measurement metadata exceeds the permitted size',
      );

      expect(tx.measurement.create).not.toHaveBeenCalled();
    });

    it('assigns ownership and provenance from the backend', async () => {
      await service.createMeasurement(ownerId, {
        type: MeasurementType.HEIGHT,
        value: 165,
        unit: 'cm',
        measuredAt: '2026-01-10T10:00:00.000Z',
      });

      const createCall = tx.measurement.create.mock.calls[0][0];

      expect(createCall.data.userId).toBe(ownerId);
      expect(createCall.data.source).toBe(
        RecordSource.USER_ENTERED,
      );
      expect(createCall.data.verification).toBe(
        VerificationStatus.UNVERIFIED,
      );

      expect(createCall.data).not.toHaveProperty('verificationStatus');
    });

    it('does not leak measurement values or metadata into audit events', async () => {
      await service.createMeasurement(ownerId, {
        type: MeasurementType.WEIGHT,
        value: 64.25,
        unit: 'kg',
        measuredAt: '2026-01-10T10:00:00.000Z',
        metadata: {
          privateDetail: 'Sensitive measurement context',
        },
      });

      const auditCall = auditService.record.mock.calls[0][0];
      const serialized = JSON.stringify(auditCall.metadata);

      expect(serialized).not.toContain('64.25');
      expect(serialized).not.toContain('kg');
      expect(serialized).not.toContain('Sensitive measurement context');
      expect(auditCall.metadata).not.toHaveProperty('measurementType');
    });
  });

  describe('updateMeasurement', () => {
    it('locks and authorizes before updating a measurement', async () => {
      await service.updateMeasurement(
        ownerId,
        measurementId,
        { value: 65 },
      );

      // Row lock(s), then the transaction-local revision context (ADR-043).
      expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
      const [contextSql, contextJson] = tx.$queryRaw.mock.calls[1] as [string[], string];
      expect(contextSql.join('?')).toContain("set_config('femme.revision_context', ?, true)");
      expect(JSON.parse(contextJson)).toEqual({
        actorKind: 'PATIENT',
        actorId: ownerId,
        workflow: 'PATIENT_API',
        reasonCode: 'USER_EDIT',
        note: null,
      });

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          resourceId: measurementId,
          action: 'UPDATE',
          requiredScope: 'MEASUREMENTS',
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );

      expect(tx.measurement.update).toHaveBeenCalledOnce();
    });

    it('stores updated decimal values accurately', async () => {
      await service.updateMeasurement(
        ownerId,
        measurementId,
        { value: 65.125 },
      );

      const updateCall = tx.measurement.update.mock.calls[0][0];

      expect(updateCall.data.value.toString()).toBe('65.125');
    });

    it('validates the unit against the updated measurement type', async () => {
      await expect(
        service.updateMeasurement(
          ownerId,
          measurementId,
          {
            type: MeasurementType.HEIGHT,
            unit: 'kg',
          },
        ),
      ).rejects.toThrow(BadRequestException);

      expect(tx.measurement.update).not.toHaveBeenCalled();
    });

    it('allows a compatible type and unit correction', async () => {
      await service.updateMeasurement(
        ownerId,
        measurementId,
        {
          type: MeasurementType.HEIGHT,
          unit: 'cm',
        },
      );

      expect(tx.measurement.update).toHaveBeenCalledWith({
        where: { id: measurementId },
        data: {
          type: MeasurementType.HEIGHT,
          unit: 'cm',
          unitCode: 'cm',
          unitMapping: 'EXACT',
        },
      });
    });

    it('rejects an empty update', async () => {
      await expect(
        service.updateMeasurement(
          ownerId,
          measurementId,
          {},
        ),
      ).rejects.toThrow(
        'At least one field must be supplied',
      );

      expect(tx.measurement.update).not.toHaveBeenCalled();
    });

    it('allows metadata to be cleared', async () => {
      await service.updateMeasurement(
        ownerId,
        measurementId,
        { metadata: null },
      );

      const updateCall = tx.measurement.update.mock.calls[0][0];

      expect(updateCall.data.metadata).toBe(Prisma.DbNull);
    });

    it('does not allow another user to update the measurement', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'INSUFFICIENT_ACTION_PERMISSION',
      });

      await expect(
        service.updateMeasurement(
          recipientId,
          measurementId,
          { value: 90 },
        ),
      ).rejects.toThrow(NotFoundException);

      expect(tx.measurement.update).not.toHaveBeenCalled();
    });

    it('does not update ownership or provenance fields', async () => {
      await service.updateMeasurement(
        ownerId,
        measurementId,
        { value: 65 },
      );

      const updateCall = tx.measurement.update.mock.calls[0][0];

      expect(updateCall.data).not.toHaveProperty('userId');
      expect(updateCall.data).not.toHaveProperty('source');
      expect(updateCall.data).not.toHaveProperty('verification');
    });

    it('records an audit event after updating', async () => {
      await service.updateMeasurement(
        ownerId,
        measurementId,
        { value: 65 },
      );

      expect(auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: ownerId,
          action: AuditAction.UPDATE,
          resourceType: 'MEASUREMENT',
          resourceId: measurementId,
        }),
        tx,
      );
    });
  });

  describe('deleteMeasurement', () => {
    it('locks, authorizes and deletes the measurement', async () => {
      const result = await service.deleteMeasurement(
        ownerId,
        measurementId,
      );

      expect(result).toEqual({
        id: measurementId,
        deleted: true,
      });

      expect(tx.$queryRaw).toHaveBeenCalledOnce();

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          resourceId: measurementId,
          action: 'DELETE',
          requiredScope: 'MEASUREMENTS',
        }),
      );

      expect(tx.measurement.delete).toHaveBeenCalledWith({
        where: { id: measurementId },
      });
    });

    it('does not allow another user to delete the measurement', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'INSUFFICIENT_ACTION_PERMISSION',
      });

      await expect(
        service.deleteMeasurement(
          recipientId,
          measurementId,
        ),
      ).rejects.toThrow(NotFoundException);

      expect(tx.measurement.delete).not.toHaveBeenCalled();
    });

    it('throws when the measurement does not exist', async () => {
      tx.$queryRaw.mockResolvedValue([]);

      await expect(
        service.deleteMeasurement(ownerId, measurementId),
      ).rejects.toThrow(NotFoundException);

      expect(accessControl.authorize).not.toHaveBeenCalled();
      expect(tx.measurement.delete).not.toHaveBeenCalled();
    });

    it('does not leak measurement values or types into deletion audit events', async () => {
      await service.deleteMeasurement(ownerId, measurementId);

      const auditCall = auditService.record.mock.calls[0][0];

      expect(auditCall.metadata).toEqual({
        operation: 'measurement_deleted',
      });

      expect(JSON.stringify(auditCall.metadata)).not.toContain(
        MeasurementType.WEIGHT,
      );
    });

    it('records the delete audit event in the same transaction', async () => {
      await service.deleteMeasurement(ownerId, measurementId);

      expect(auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: ownerId,
          action: AuditAction.DELETE,
          resourceType: 'MEASUREMENT',
          resourceId: measurementId,
        }),
        tx,
      );
    });
  });
});
