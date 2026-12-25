import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ConditionStatus,
  RecordSource,
  VerificationStatus,
} from '../../../generated/prisma/client.js';

import { NotFoundException } from '@nestjs/common';
import { MedicalConditionsService, medicalConditionResponse } from '../medical-conditions.service.js';

describe('MedicalConditionsService', () => {
  const ownerId = 'owner-test-1';
  const recipientId = 'recipient-test-1';
  const conditionId = 'condition-test-1';

  const condition = {
    id: conditionId,
    userId: ownerId,
    name: 'PCOS',
    code: null,
    description: null,
    status: ConditionStatus.UNDER_INVESTIGATION,
    // Stored partial dates (M1.5 stage C): not provided.
    diagnosedAt: null,
    diagnosedOn: null,
    diagnosedPrecision: null,
    diagnosedTimeZone: null,
    diagnosedTimeZoneSource: null,
    resolvedAt: null,
    resolvedOn: null,
    resolvedPrecision: null,
    resolvedTimeZone: null,
    resolvedTimeZoneSource: null,
    source: RecordSource.USER_ENTERED,
    verification: VerificationStatus.UNVERIFIED,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const tx = {
    medicalCondition: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    // No preference zone: instants are captured as NOT_CAPTURED unless the request names a zone.
    userPreferences: {
      findUnique: vi.fn(),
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

  let service: MedicalConditionsService;

  beforeEach(() => {
    vi.clearAllMocks();
    tx.userPreferences.findUnique.mockResolvedValue(null);

    tx.medicalCondition.findMany.mockResolvedValue([condition]);
    tx.medicalCondition.findUnique.mockResolvedValue(condition);
    tx.medicalCondition.create.mockResolvedValue(condition);
    tx.medicalCondition.update.mockResolvedValue(condition);
    tx.medicalCondition.delete.mockResolvedValue(condition);
    tx.$queryRaw.mockResolvedValue([{ id: conditionId }]);

    accessControl.authorize.mockResolvedValue({
      authorized: true,
      reason: 'RESOURCE_OWNER',
    });

    auditService.record.mockResolvedValue({ id: 'audit-test-1' });

    service = new MedicalConditionsService(
      prisma as never,
      accessControl as never,
      auditService as never,
    );
  });

  describe('listMyConditions', () => {
    it('authorizes and lists only the authenticated owner’s conditions', async () => {
      const result = await service.listMyConditions(ownerId);

      expect(result).toEqual([medicalConditionResponse(condition)]);

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          resourceType: 'MEDICAL_CONDITION_COLLECTION',
          action: 'READ',
          requiredScope: 'CONDITIONS',
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );

      expect(tx.medicalCondition.findMany).toHaveBeenCalledWith({
        where: { userId: ownerId },
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      });
    });

    it('does not query records if collection authorization fails', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'INVALID_REQUEST',
      });

      await expect(
        service.listMyConditions(ownerId),
      ).rejects.toThrow();

      expect(tx.medicalCondition.findMany).not.toHaveBeenCalled();
    });
  });

  describe('getCondition', () => {
    it('allows the owner to read their condition', async () => {
      const result = await service.getCondition(ownerId, conditionId);

      expect(result).toEqual(medicalConditionResponse(condition));

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          resourceType: 'MEDICAL_CONDITION',
          resourceId: conditionId,
          action: 'READ',
          requiredScope: 'CONDITIONS',
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );
    });

    it('uses clinical-care authorization for a different recipient', async () => {
      await service.getCondition(recipientId, conditionId);

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: recipientId,
          ownerId,
          action: 'READ',
          requiredScope: 'CONDITIONS',
          purpose: 'CLINICAL_CARE',
        }),
      );
    });

    it('does not return a record when authorization is denied', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'PERMISSION_NOT_FOUND',
      });

      await expect(
        service.getCondition(recipientId, conditionId),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws when the condition does not exist', async () => {
      tx.medicalCondition.findUnique.mockResolvedValue(null);

      await expect(
        service.getCondition(ownerId, conditionId),
      ).rejects.toThrow(NotFoundException);

      expect(accessControl.authorize).not.toHaveBeenCalled();
    });
  });

  describe('createCondition', () => {
    it('creates an owner-controlled, unverified user-entered record', async () => {
      const result = await service.createCondition(ownerId, {
        name: 'PCOS',
        description: 'User-provided history',
      });

      expect(result).toEqual(medicalConditionResponse(condition));

      expect(tx.medicalCondition.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: ownerId,
          name: 'PCOS',
          status: ConditionStatus.UNDER_INVESTIGATION,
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
          requiredScope: 'CONDITIONS',
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );

      expect(auditService.record).toHaveBeenCalledOnce();
    });

    it('does not accept a client-supplied owner or provenance', async () => {
      await service.createCondition(ownerId, {
        name: 'PCOS',
      });

      const createCall = tx.medicalCondition.create.mock.calls[0][0];

      expect(createCall.data.userId).toBe(ownerId);
      expect(createCall.data.source).toBe(RecordSource.USER_ENTERED);
      expect(createCall.data.verification).toBe(
        VerificationStatus.UNVERIFIED,
      );

      expect(createCall.data).not.toHaveProperty('verificationStatus');
    });

    it('rejects a resolved date earlier than the diagnosed date', async () => {
      await expect(
        service.createCondition(ownerId, {
          name: 'PCOS',
          diagnosedAt: '2025-01-01T00:00:00.000Z',
          resolvedAt: '2024-01-01T00:00:00.000Z',
        }),
      ).rejects.toThrow('resolvedAt cannot be earlier than diagnosedAt');

      expect(tx.medicalCondition.create).not.toHaveBeenCalled();
    });
  });

  describe('updateCondition', () => {
    it('locks the record and authorizes before updating it', async () => {
      await service.updateCondition(ownerId, conditionId, {
        name: 'Updated condition name',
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
          resourceId: conditionId,
          action: 'UPDATE',
        }),
      );

      expect(tx.medicalCondition.update).toHaveBeenCalledWith({
        where: { id: conditionId },
        // The vocabulary reading of the new name is derived and written with it (M2.3): no term matches, so it is flagged.
        data: {
          name: 'Updated condition name',
          termVocabulary: null,
          termCode: null,
          termDisplay: null,
          termVersion: null,
          termMapping: 'UNMAPPED',
        },
      });
    });

    it('does not allow a recipient to update another user’s condition', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'INSUFFICIENT_ACTION_PERMISSION',
      });

      await expect(
        service.updateCondition(recipientId, conditionId, {
          name: 'Unauthorized update',
        }),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medicalCondition.update).not.toHaveBeenCalled();
    });

    it('rejects empty updates', async () => {
      await expect(
        service.updateCondition(ownerId, conditionId, {}),
      ).rejects.toThrow('At least one field must be supplied');

      expect(tx.medicalCondition.update).not.toHaveBeenCalled();
    });

    it('does not allow a change to the record owner or provenance', async () => {
      await service.updateCondition(ownerId, conditionId, {
        name: 'Updated name',
      });

      const updateCall = tx.medicalCondition.update.mock.calls[0][0];

      expect(updateCall.data).not.toHaveProperty('userId');
      expect(updateCall.data).not.toHaveProperty('source');
      expect(updateCall.data).not.toHaveProperty('verification');
    });
  });

  describe('deleteCondition', () => {
    it('locks, authorizes and deletes the owner’s condition', async () => {
      const result = await service.deleteCondition(ownerId, conditionId);

      expect(result).toEqual({
        id: conditionId,
        deleted: true,
      });

      expect(tx.$queryRaw).toHaveBeenCalledOnce();

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          resourceId: conditionId,
          action: 'DELETE',
        }),
      );

      expect(tx.medicalCondition.delete).toHaveBeenCalledWith({
        where: { id: conditionId },
      });

      expect(auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: ownerId,
          action: 'DELETE',
          resourceType: 'MEDICAL_CONDITION',
          resourceId: conditionId,
        }),
        tx,
      );
    });

    it('does not allow a recipient to delete another user’s condition', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'INSUFFICIENT_ACTION_PERMISSION',
      });

      await expect(
        service.deleteCondition(recipientId, conditionId),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medicalCondition.delete).not.toHaveBeenCalled();
    });
  });

  describe('audit privacy', () => {
    it('does not put condition names or descriptions in audit metadata', async () => {
      await service.createCondition(ownerId, {
        name: 'Sensitive condition name',
        description: 'Sensitive health description',
      });

      const auditCall = auditService.record.mock.calls[0][0];
      const metadata = JSON.stringify(auditCall.metadata);

      expect(metadata).not.toContain('Sensitive condition name');
      expect(metadata).not.toContain('Sensitive health description');
    });
  });
});