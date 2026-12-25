
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BleedingIntensity,
  RecordSource,
  VerificationStatus,
} from '../../../generated/prisma/client.js';

import { NotFoundException } from '@nestjs/common';
import { CycleRecordsService } from '../cycle-records.service.js';

describe('CycleRecordsService', () => {
  const ownerId = 'owner-test-1';
  const recipientId = 'recipient-test-1';
  const cycleRecordId = 'cycle-record-test-1';

  const cycleRecord = {
    id: cycleRecordId,
    userId: ownerId,
    periodStart: new Date('2026-01-01T00:00:00.000Z'),
    periodEnd: new Date('2026-01-05T00:00:00.000Z'),
    bleedingIntensity: BleedingIntensity.MEDIUM,
    cycleNotes: 'Patient-entered cycle notes',
    source: RecordSource.USER_ENTERED,
    verification: VerificationStatus.UNVERIFIED,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  // API contract (migration 20261124093131_reproductive_calendar_dates):
  // reproductive dates are returned as YYYY-MM-DD calendar dates.
  const cycleRecordResponse = {
    ...cycleRecord,
    periodStart: '2026-01-01',
    periodEnd: '2026-01-05',
  };

  const tx = {
    cycleRecord: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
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

  let service: CycleRecordsService;

  beforeEach(() => {
    vi.clearAllMocks();

    tx.cycleRecord.findMany.mockResolvedValue([cycleRecord]);
    tx.cycleRecord.findUnique.mockResolvedValue(cycleRecord);
    tx.cycleRecord.create.mockResolvedValue(cycleRecord);
    tx.cycleRecord.update.mockResolvedValue(cycleRecord);
    tx.cycleRecord.delete.mockResolvedValue(cycleRecord);

    tx.$queryRaw.mockResolvedValue([{ id: cycleRecordId }]);

    accessControl.authorize.mockResolvedValue({
      authorized: true,
      reason: 'RESOURCE_OWNER',
    });

    auditService.record.mockResolvedValue({ id: 'audit-test-1' });

    service = new CycleRecordsService(
      prisma as never,
      accessControl as never,
      auditService as never,
    );
  });

  describe('listMyCycleRecords', () => {
    it('authorizes and returns only the authenticated owner’s cycle records', async () => {
      const result = await service.listMyCycleRecords(ownerId);

      expect(result).toEqual([cycleRecordResponse]);

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          resourceType: 'CYCLE_RECORD_COLLECTION',
          action: 'READ',
          requiredScope: 'REPRODUCTIVE_HEALTH',
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );

      expect(tx.cycleRecord.findMany).toHaveBeenCalledWith({
        where: { userId: ownerId },
        orderBy: [
          { periodStart: 'desc' },
          { id: 'desc' },
        ],
      });
    });

    it('does not query records when collection authorization fails', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'INVALID_REQUEST',
      });

      await expect(
        service.listMyCycleRecords(ownerId),
      ).rejects.toThrow();

      expect(tx.cycleRecord.findMany).not.toHaveBeenCalled();
    });
  });

  describe('getCycleRecord', () => {
    it('allows the owner to read their cycle record', async () => {
      const result = await service.getCycleRecord(
        ownerId,
        cycleRecordId,
      );

      expect(result).toEqual(cycleRecordResponse);

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          resourceType: 'CYCLE_RECORD',
          resourceId: cycleRecordId,
          action: 'READ',
          requiredScope: 'REPRODUCTIVE_HEALTH',
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );
    });

    it('uses clinical-care authorization for another user', async () => {
      await service.getCycleRecord(recipientId, cycleRecordId);

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: recipientId,
          ownerId,
          action: 'READ',
          requiredScope: 'REPRODUCTIVE_HEALTH',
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
        service.getCycleRecord(recipientId, cycleRecordId),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws when the cycle record does not exist', async () => {
      tx.cycleRecord.findUnique.mockResolvedValue(null);

      await expect(
        service.getCycleRecord(ownerId, cycleRecordId),
      ).rejects.toThrow(NotFoundException);

      expect(accessControl.authorize).not.toHaveBeenCalled();
    });
  });

  describe('createCycleRecord', () => {
    it('creates a user-entered unverified cycle record', async () => {
      const result = await service.createCycleRecord(ownerId, {
        periodStart: '2026-01-01',
        periodEnd: '2026-01-05',
        bleedingIntensity: BleedingIntensity.MEDIUM,
        cycleNotes: 'Patient-entered cycle notes',
      });

      expect(result).toEqual(cycleRecordResponse);

      expect(tx.cycleRecord.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: ownerId,
          periodStart: new Date('2026-01-01T00:00:00.000Z'),
          periodEnd: new Date('2026-01-05T00:00:00.000Z'),
          bleedingIntensity: BleedingIntensity.MEDIUM,
          cycleNotes: 'Patient-entered cycle notes',
          source: RecordSource.USER_ENTERED,
          verification: VerificationStatus.UNVERIFIED,
        }),
      });

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          action: 'CREATE',
          requiredScope: 'REPRODUCTIVE_HEALTH',
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );

      expect(auditService.record).toHaveBeenCalledOnce();
    });

    it('allows an ongoing period without an end date', async () => {
      await service.createCycleRecord(ownerId, {
        periodStart: '2026-01-01',
      });

      expect(tx.cycleRecord.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          periodEnd: null,
        }),
      });
    });

    it('allows omitted optional cycle details', async () => {
      await service.createCycleRecord(ownerId, {
        periodStart: '2026-01-01',
      });

      expect(tx.cycleRecord.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          bleedingIntensity: null,
          cycleNotes: null,
        }),
      });
    });

    it('rejects periodEnd earlier than periodStart', async () => {
      await expect(
        service.createCycleRecord(ownerId, {
          periodStart: '2026-01-05',
          periodEnd: '2026-01-01',
        }),
      ).rejects.toThrow(
        'periodEnd cannot be earlier than periodStart',
      );

      expect(tx.cycleRecord.create).not.toHaveBeenCalled();
    });

    it('rejects timestamps instead of calendar dates', async () => {
      await expect(
        service.createCycleRecord(ownerId, {
          periodStart: '2026-01-01T00:00:00.000Z',
        }),
      ).rejects.toThrow(
        'periodStart must use the YYYY-MM-DD calendar date format',
      );

      expect(tx.cycleRecord.create).not.toHaveBeenCalled();
    });

    it('does not accept client-controlled ownership or provenance', async () => {
      await service.createCycleRecord(ownerId, {
        periodStart: '2026-01-01',
      });

      const createCall = tx.cycleRecord.create.mock.calls[0][0];

      expect(createCall.data.userId).toBe(ownerId);
      expect(createCall.data.source).toBe(RecordSource.USER_ENTERED);
      expect(createCall.data.verification).toBe(
        VerificationStatus.UNVERIFIED,
      );

      expect(createCall.data).not.toHaveProperty('recipientId');
    });
  });

  describe('updateCycleRecord', () => {
    it('locks and authorizes before updating the cycle record', async () => {
      await service.updateCycleRecord(ownerId, cycleRecordId, {
        bleedingIntensity: BleedingIntensity.HEAVY,
      });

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
          resourceId: cycleRecordId,
          action: 'UPDATE',
        }),
      );

      expect(tx.cycleRecord.update).toHaveBeenCalledOnce();
    });

    it('returns calendar dates after an update', async () => {
      const result = await service.updateCycleRecord(
        ownerId,
        cycleRecordId,
        { bleedingIntensity: BleedingIntensity.HEAVY },
      );

      expect(result.periodStart).toBe('2026-01-01');
      expect(result.periodEnd).toBe('2026-01-05');
    });

    it('does not allow another user to update a cycle record', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'INSUFFICIENT_ACTION_PERMISSION',
      });

      await expect(
        service.updateCycleRecord(recipientId, cycleRecordId, {
          cycleNotes: 'Unauthorized update',
        }),
      ).rejects.toThrow(NotFoundException);

      expect(tx.cycleRecord.update).not.toHaveBeenCalled();
    });

    it('rejects empty updates', async () => {
      await expect(
        service.updateCycleRecord(ownerId, cycleRecordId, {}),
      ).rejects.toThrow('At least one field must be supplied');

      expect(tx.cycleRecord.update).not.toHaveBeenCalled();
    });

    it('validates an updated start date against the existing end date', async () => {
      tx.cycleRecord.findUnique.mockResolvedValueOnce({
        ...cycleRecord,
        periodStart: new Date('2026-01-01T00:00:00.000Z'),
        periodEnd: new Date('2026-01-05T00:00:00.000Z'),
      });

      await expect(
        service.updateCycleRecord(ownerId, cycleRecordId, {
          periodStart: '2026-01-06',
        }),
      ).rejects.toThrow(
        'periodEnd cannot be earlier than periodStart',
      );

      expect(tx.cycleRecord.update).not.toHaveBeenCalled();
    });

    it('allows clearing the end date of an ongoing period', async () => {
      await service.updateCycleRecord(ownerId, cycleRecordId, {
        periodEnd: null,
      });

      expect(tx.cycleRecord.update).toHaveBeenCalledWith({
        where: { id: cycleRecordId },
        data: expect.objectContaining({
          periodEnd: null,
        }),
      });
    });

    it('does not allow changing ownership or provenance', async () => {
      await service.updateCycleRecord(ownerId, cycleRecordId, {
        cycleNotes: 'Updated notes',
      });

      const updateCall = tx.cycleRecord.update.mock.calls[0][0];

      expect(updateCall.data).not.toHaveProperty('userId');
      expect(updateCall.data).not.toHaveProperty('source');
      expect(updateCall.data).not.toHaveProperty('verification');
    });
  });

  describe('deleteCycleRecord', () => {
    it('locks, authorizes and deletes the owner’s cycle record', async () => {
      const result = await service.deleteCycleRecord(
        ownerId,
        cycleRecordId,
      );

      expect(result).toEqual({
        id: cycleRecordId,
        deleted: true,
      });

      expect(tx.$queryRaw).toHaveBeenCalledOnce();

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          resourceId: cycleRecordId,
          action: 'DELETE',
        }),
      );

      expect(tx.cycleRecord.delete).toHaveBeenCalledWith({
        where: { id: cycleRecordId },
      });

      expect(auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: ownerId,
          action: 'DELETE',
          resourceType: 'CYCLE_RECORD',
          resourceId: cycleRecordId,
        }),
        tx,
      );
    });

    it('does not allow another user to delete a cycle record', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'INSUFFICIENT_ACTION_PERMISSION',
      });

      await expect(
        service.deleteCycleRecord(recipientId, cycleRecordId),
      ).rejects.toThrow(NotFoundException);

      expect(tx.cycleRecord.delete).not.toHaveBeenCalled();
    });
  });

  describe('audit privacy', () => {
    it('does not store cycle notes or personal details in audit metadata', async () => {
      await service.createCycleRecord(ownerId, {
        periodStart: '2026-01-01',
        periodEnd: '2026-01-05',
        cycleNotes: 'Sensitive menstrual health notes',
      });

      const auditCall = auditService.record.mock.calls[0][0];
      const serialized = JSON.stringify(auditCall.metadata);

      expect(serialized).not.toContain(
        'Sensitive menstrual health notes',
      );
    });
  });
});
