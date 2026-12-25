
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  RecordSource,
  SymptomSeverity,
  VerificationStatus,
} from '../../../generated/prisma/client.js';

import { NotFoundException } from '@nestjs/common';
import { SymptomEntriesService } from '../symptom-entries.service.js';

describe('SymptomEntriesService', () => {
  const ownerId = 'owner-test-1';
  const recipientId = 'recipient-test-1';
  const symptomId = 'symptom-test-1';
  const conditionId = 'condition-test-1';

  const symptom = {
    id: symptomId,
    userId: ownerId,
    conditionId,
    name: 'Headache',
    description: 'Patient-entered symptom',
    severity: SymptomSeverity.MODERATE,
    bodyLocation: 'Head',
    startedAt: new Date('2026-01-10T10:00:00.000Z'),
    endedAt: null,
    associatedFactors: { sleep: 'poor' },
    impact: 'Affected daily activity',
    source: RecordSource.USER_ENTERED,
    verification: VerificationStatus.UNVERIFIED,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  // The stored instant is also given as its partial date (M2.8): the same instant, no zone captured; an unset end is "not ended".
  const withDates = () => ({
    ...symptom,
    startedOn: { value: symptom.startedAt.toISOString(), precision: 'DATETIME', timeZone: null, timeZoneSource: 'NOT_CAPTURED' },
    endedOn: null,
  });

  const tx = {
    userPreferences: {
      findUnique: vi.fn(),
    },
    symptomEntry: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    medicalCondition: {
      findFirst: vi.fn(),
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

  let service: SymptomEntriesService;

  beforeEach(() => {
    vi.clearAllMocks();

    tx.userPreferences.findUnique.mockResolvedValue(null);

    tx.symptomEntry.findMany.mockResolvedValue([symptom]);
    tx.symptomEntry.findUnique.mockResolvedValue(symptom);
    tx.symptomEntry.create.mockResolvedValue(symptom);
    tx.symptomEntry.update.mockResolvedValue(symptom);
    tx.symptomEntry.delete.mockResolvedValue(symptom);

    tx.medicalCondition.findFirst.mockResolvedValue({
      id: conditionId,
    });

    tx.$queryRaw.mockResolvedValue([{ id: symptomId }]);

    accessControl.authorize.mockResolvedValue({
      authorized: true,
      reason: 'RESOURCE_OWNER',
    });

    auditService.record.mockResolvedValue({ id: 'audit-test-1' });

    service = new SymptomEntriesService(
      prisma as never,
      accessControl as never,
      auditService as never,
    );
  });

  describe('listMySymptoms', () => {
    it('authorizes and returns only the authenticated owner’s symptoms', async () => {
      const result = await service.listMySymptoms(ownerId);

      expect(result).toEqual([withDates()]);

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          resourceType: 'SYMPTOM_COLLECTION',
          action: 'READ',
          requiredScope: 'SYMPTOMS',
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );

      expect(tx.symptomEntry.findMany).toHaveBeenCalledWith({
        where: { userId: ownerId },
      });
    });

    it('returns the newest start first, ties by id descending', async () => {
      const at = (id: string, startedAt: string) => ({ ...symptom, id, startedAt: new Date(startedAt) });
      tx.symptomEntry.findMany.mockResolvedValue([
        at('a', '2026-01-01T00:00:00.000Z'),
        at('c', '2026-01-03T00:00:00.000Z'),
        at('b', '2026-01-02T00:00:00.000Z'),
        at('d', '2026-01-02T00:00:00.000Z'),
      ]);

      const result = await service.listMySymptoms(ownerId);

      expect(result.map((row) => (row as { id: string }).id)).toEqual(['c', 'd', 'b', 'a']);
    });

    it('does not query symptoms when collection authorization fails', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'INVALID_REQUEST',
      });

      await expect(
        service.listMySymptoms(ownerId),
      ).rejects.toThrow();

      expect(tx.symptomEntry.findMany).not.toHaveBeenCalled();
    });
  });

  describe('getSymptom', () => {
    it('allows the owner to read their symptom', async () => {
      const result = await service.getSymptom(ownerId, symptomId);

      expect(result).toEqual(withDates());

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          resourceType: 'SYMPTOM_ENTRY',
          resourceId: symptomId,
          action: 'READ',
          requiredScope: 'SYMPTOMS',
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );
    });

    it('uses clinical-care authorization for another user', async () => {
      await service.getSymptom(recipientId, symptomId);

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: recipientId,
          ownerId,
          action: 'READ',
          requiredScope: 'SYMPTOMS',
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
        service.getSymptom(recipientId, symptomId),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws when the symptom does not exist', async () => {
      tx.symptomEntry.findUnique.mockResolvedValue(null);

      await expect(
        service.getSymptom(ownerId, symptomId),
      ).rejects.toThrow(NotFoundException);

      expect(accessControl.authorize).not.toHaveBeenCalled();
    });
  });

  describe('createSymptom', () => {
    it('creates a user-entered unverified symptom', async () => {
      const result = await service.createSymptom(ownerId, {
        name: 'Headache',
        severity: SymptomSeverity.MODERATE,
        startedAt: '2026-01-10T10:00:00.000Z',
      });

      expect(result).toEqual(withDates());

      expect(tx.symptomEntry.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: ownerId,
          name: 'Headache',
          severity: SymptomSeverity.MODERATE,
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
          requiredScope: 'SYMPTOMS',
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );

      expect(auditService.record).toHaveBeenCalledOnce();
    });

    it('checks ownership of an associated medical condition', async () => {
      await service.createSymptom(ownerId, {
        name: 'Headache',
        startedAt: '2026-01-10T10:00:00.000Z',
        conditionId,
      });

      expect(tx.medicalCondition.findFirst).toHaveBeenCalledWith({
        where: {
          id: conditionId,
          userId: ownerId,
        },
        select: { id: true },
      });
    });

    it('rejects a condition belonging to another user', async () => {
      tx.medicalCondition.findFirst.mockResolvedValue(null);

      await expect(
        service.createSymptom(ownerId, {
          name: 'Headache',
          startedAt: '2026-01-10T10:00:00.000Z',
          conditionId,
        }),
      ).rejects.toThrow('conditionId must reference a condition');

      expect(tx.symptomEntry.create).not.toHaveBeenCalled();
    });

    it('rejects endedAt earlier than startedAt', async () => {
      await expect(
        service.createSymptom(ownerId, {
          name: 'Headache',
          startedAt: '2026-01-10T10:00:00.000Z',
          endedAt: '2026-01-09T10:00:00.000Z',
        }),
      ).rejects.toThrow(
        'endedAt cannot be earlier than startedAt',
      );

      expect(tx.symptomEntry.create).not.toHaveBeenCalled();
    });

    it('stores associated factors as structured JSON', async () => {
      await service.createSymptom(ownerId, {
        name: 'Migraine',
        startedAt: '2026-01-10T10:00:00.000Z',
        associatedFactors: {
          sleepHours: 5,
          stress: 'high',
        },
      });

      const createCall = tx.symptomEntry.create.mock.calls[0][0];

      expect(createCall.data.associatedFactors).toEqual({
        sleepHours: 5,
        stress: 'high',
      });
    });

    it('rejects oversized associated factors', async () => {
      await expect(
        service.createSymptom(ownerId, {
          name: 'Headache',
          startedAt: '2026-01-10T10:00:00.000Z',
          associatedFactors: {
            details: 'x'.repeat(17_000),
          },
        }),
      ).rejects.toThrow(
        'associatedFactors exceeds the permitted size',
      );

      expect(tx.symptomEntry.create).not.toHaveBeenCalled();
    });
  });

  describe('updateSymptom', () => {
    it('locks and authorizes before updating the symptom', async () => {
      await service.updateSymptom(ownerId, symptomId, {
        name: 'Updated headache',
        severity: SymptomSeverity.SEVERE,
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
          resourceId: symptomId,
          action: 'UPDATE',
        }),
      );

      expect(tx.symptomEntry.update).toHaveBeenCalledOnce();
    });

    it('does not allow another user to update the symptom', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'INSUFFICIENT_ACTION_PERMISSION',
      });

      await expect(
        service.updateSymptom(recipientId, symptomId, {
          name: 'Unauthorized update',
        }),
      ).rejects.toThrow(NotFoundException);

      expect(tx.symptomEntry.update).not.toHaveBeenCalled();
    });

    it('rejects empty updates', async () => {
      await expect(
        service.updateSymptom(ownerId, symptomId, {}),
      ).rejects.toThrow('At least one field must be supplied');

      expect(tx.symptomEntry.update).not.toHaveBeenCalled();
    });

    it('checks date order using existing and updated values', async () => {
      // The existing symptom ends on January 10.
      // Moving its start date to January 11 must be rejected.
      tx.symptomEntry.findUnique.mockResolvedValueOnce({
        ...symptom,
        startedAt: new Date('2026-01-01T10:00:00.000Z'),
        endedAt: new Date('2026-01-10T10:00:00.000Z'),
      });

      await expect(
        service.updateSymptom(ownerId, symptomId, {
          startedAt: '2026-01-11T10:00:00.000Z',
        }),
      ).rejects.toThrow(
        'endedAt cannot be earlier than startedAt',
      );

      expect(tx.symptomEntry.update).not.toHaveBeenCalled();
    });

    it('rejects a condition belonging to another user during update', async () => {
      tx.medicalCondition.findFirst.mockResolvedValue(null);

      await expect(
        service.updateSymptom(ownerId, symptomId, {
          conditionId,
        }),
      ).rejects.toThrow('conditionId must reference a condition');

      expect(tx.symptomEntry.update).not.toHaveBeenCalled();
    });

    it('allows clearing the associated condition', async () => {
      await service.updateSymptom(ownerId, symptomId, {
        conditionId: null,
      });

      expect(tx.symptomEntry.update).toHaveBeenCalledWith({
        where: { id: symptomId },
        data: expect.objectContaining({
          conditionId: null,
        }),
      });
    });

    it('does not allow changing ownership or provenance', async () => {
      await service.updateSymptom(ownerId, symptomId, {
        name: 'Updated headache',
      });

      const updateCall = tx.symptomEntry.update.mock.calls[0][0];

      expect(updateCall.data).not.toHaveProperty('userId');
      expect(updateCall.data).not.toHaveProperty('source');
      expect(updateCall.data).not.toHaveProperty('verification');
    });
  });

  describe('deleteSymptom', () => {
    it('locks, authorizes and deletes the owner’s symptom', async () => {
      const result = await service.deleteSymptom(ownerId, symptomId);

      expect(result).toEqual({
        id: symptomId,
        deleted: true,
      });

      expect(tx.$queryRaw).toHaveBeenCalledOnce();

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          resourceId: symptomId,
          action: 'DELETE',
        }),
      );

      expect(tx.symptomEntry.delete).toHaveBeenCalledWith({
        where: { id: symptomId },
      });

      expect(auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: ownerId,
          action: 'DELETE',
          resourceType: 'SYMPTOM_ENTRY',
          resourceId: symptomId,
        }),
        tx,
      );
    });

    it('does not allow another user to delete the symptom', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'INSUFFICIENT_ACTION_PERMISSION',
      });

      await expect(
        service.deleteSymptom(recipientId, symptomId),
      ).rejects.toThrow(NotFoundException);

      expect(tx.symptomEntry.delete).not.toHaveBeenCalled();
    });
  });

  describe('audit privacy', () => {
    it('does not store symptom details or associated factors in audit events', async () => {
      await service.createSymptom(ownerId, {
        name: 'Sensitive symptom name',
        description: 'Sensitive symptom description',
        startedAt: '2026-01-10T10:00:00.000Z',
        associatedFactors: {
          privateDetail: 'Sensitive associated factor',
        },
        impact: 'Sensitive impact description',
      });

      const auditCall = auditService.record.mock.calls[0][0];
      const serialized = JSON.stringify(auditCall.metadata);

      expect(serialized).not.toContain('Sensitive symptom name');
      expect(serialized).not.toContain('Sensitive symptom description');
      expect(serialized).not.toContain('Sensitive associated factor');
      expect(serialized).not.toContain('Sensitive impact description');
    });
  });
});
