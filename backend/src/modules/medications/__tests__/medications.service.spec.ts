
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';

import {
  DocumentType,
  MedicationStatus,
  RecordSource,
  VerificationStatus,
} from '../../../generated/prisma/client.js';

import { MedicationsService } from '../medications.service.js';

describe('MedicationsService', () => {
  const ownerId = 'medication-owner-1';
  const recipientId = 'medication-recipient-1';
  const medicationId = 'medication-test-1';
  const conditionId = 'condition-test-1';
  const documentId = 'prescription-document-1';

  const medication = {
    id: medicationId,
    userId: ownerId,
    conditionId,
    prescriptionDocumentId: documentId,
    name: 'Metformin',
    brandName: 'Example Brand',
    activeIngredient: 'Metformin hydrochloride',
    formulation: 'Tablet',
    strength: '500 mg',
    dosage: '1',
    dosageUnit: 'tablet',
    frequency: 'Twice daily',
    route: 'Oral',
    instructions: 'Take with meals',
    prescribedBy: 'Dr Example',
    prescribedAt: new Date('2026-01-01T00:00:00.000Z'),
    startedAt: new Date('2026-01-02T00:00:00.000Z'),
    endedAt: null,
    status: MedicationStatus.ACTIVE,
    source: RecordSource.USER_ENTERED,
    verification: VerificationStatus.UNVERIFIED,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  const tx = {
    medication: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    medicalCondition: {
      findFirst: vi.fn(),
    },
    // M7.5: the partner-document check the prescription link now makes
    fertilityDocument: { count: vi.fn().mockResolvedValue(0) },
    medicalDocument: {
      findFirst: vi.fn(),
    },
    medicationSchedule: {
      findMany: vi.fn(),
    },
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

  /** Every owner read now carries the frequency derived from the active schedules (M2.3); none here. */
  // Each stored instant is also given as its partial date (M2.8): the same instant, no zone captured; an unset end is "not ended".
  const instant = (value: Date) => ({ value: value.toISOString(), precision: 'DATETIME', timeZone: null, timeZoneSource: 'NOT_CAPTURED' });
  const withNoSchedules = {
    ...medication,
    prescribedOn: instant(medication.prescribedAt),
    startedOn: instant(medication.startedAt),
    endedOn: null,
    derivedFrequency: { text: null, schedules: [] },
  };

  let service: MedicationsService;

  beforeEach(() => {
    vi.clearAllMocks();

    tx.medication.findMany.mockResolvedValue([medication]);
    tx.medication.findUnique.mockResolvedValue(medication);
    tx.medication.create.mockResolvedValue(medication);
    tx.medication.update.mockResolvedValue(medication);
    tx.medication.delete.mockResolvedValue(medication);

    tx.medicalCondition.findFirst.mockResolvedValue({
      id: conditionId,
    });

    tx.medicalDocument.findFirst.mockResolvedValue({
      id: documentId,
    });

    tx.medicationSchedule.findMany.mockResolvedValue([]);
    tx.userPreferences.findUnique.mockResolvedValue(null);

    tx.$queryRaw.mockResolvedValue([{ id: medicationId }]);

    accessControl.authorize.mockResolvedValue({
      authorized: true,
      reason: 'RESOURCE_OWNER',
    });

    auditService.record.mockResolvedValue({
      id: 'audit-test-1',
    });

    service = new MedicationsService(
      prisma as never,
      accessControl as never,
      auditService as never,
    );
  });

  describe('listMyMedications', () => {
    it('authorizes and returns only the authenticated owner medications', async () => {
      const result = await service.listMyMedications(ownerId);

      expect(result).toEqual([withNoSchedules]);

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          resourceType: 'MEDICATION_COLLECTION',
          resourceId: ownerId,
          action: 'READ',
          requiredScope: 'MEDICATIONS',
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );

      expect(tx.medication.findMany).toHaveBeenCalledWith({
        where: { userId: ownerId },
        orderBy: [
          { updatedAt: 'desc' },
          { id: 'desc' },
        ],
      });
    });

    it('does not return medications when collection authorization fails', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'INVALID_REQUEST',
      });

      await expect(
        service.listMyMedications(ownerId),
      ).rejects.toThrow(ForbiddenException);

      expect(tx.medication.findMany).not.toHaveBeenCalled();
    });
  });

  describe('getMedication', () => {
    it('allows the owner to retrieve their medication', async () => {
      const result = await service.getMedication(
        ownerId,
        medicationId,
      );

      expect(result).toEqual(withNoSchedules);

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          resourceType: 'MEDICATION',
          resourceId: medicationId,
          action: 'READ',
          requiredScope: 'MEDICATIONS',
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );
    });

    it('uses clinical-care authorization for another user', async () => {
      await service.getMedication(
        recipientId,
        medicationId,
      );

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: recipientId,
          ownerId,
          action: 'READ',
          requiredScope: 'MEDICATIONS',
          purpose: 'CLINICAL_CARE',
        }),
      );
    });

    it('does not expose a medication when authorization fails', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'PERMISSION_NOT_FOUND',
      });

      await expect(
        service.getMedication(recipientId, medicationId),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws when the medication does not exist', async () => {
      tx.medication.findUnique.mockResolvedValue(null);

      await expect(
        service.getMedication(ownerId, medicationId),
      ).rejects.toThrow(NotFoundException);

      expect(accessControl.authorize).not.toHaveBeenCalled();
    });
  });

  describe('createMedication', () => {
    it('creates a user-entered unverified medication', async () => {
      const result = await service.createMedication(ownerId, {
        name: 'Metformin',
        dosage: '1',
        dosageUnit: 'tablet',
        route: 'Oral',
        startedAt: '2026-01-02T00:00:00.000Z',
      });

      expect(result).toEqual(withNoSchedules);

      expect(tx.medication.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: ownerId,
          name: 'Metformin',
          // Read exactly into the structured dose (D7); the legacy text columns are derived from it.
          dosage: '1',
          dosageUnit: 'tablet',
          doseUnitCode: '{tablet}',
          doseMapping: 'STRUCTURED',
          route: 'By mouth',
          routeCode: 'ORAL',
          routeVersion: 1,
          status: MedicationStatus.ACTIVE,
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
          requiredScope: 'MEDICATIONS',
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );

      expect(auditService.record).toHaveBeenCalledOnce();
    });

    it('assigns the authenticated identity as owner', async () => {
      await service.createMedication(ownerId, {
        name: 'Vitamin D',
      });

      const createCall = tx.medication.create.mock.calls[0][0];

      expect(createCall.data.userId).toBe(ownerId);
      expect(createCall.data.source).toBe(RecordSource.USER_ENTERED);
      expect(createCall.data.verification).toBe(
        VerificationStatus.UNVERIFIED,
      );
    });

    it('checks condition ownership before creation', async () => {
      await service.createMedication(ownerId, {
        name: 'Metformin',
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
        service.createMedication(ownerId, {
          name: 'Metformin',
          conditionId,
        }),
      ).rejects.toThrow(BadRequestException);

      expect(tx.medication.create).not.toHaveBeenCalled();
    });

    it('checks prescription document ownership and type', async () => {
      await service.createMedication(ownerId, {
        name: 'Metformin',
        prescriptionDocumentId: documentId,
      });

      expect(tx.medicalDocument.findFirst).toHaveBeenCalledWith({
        where: {
          id: documentId,
          userId: ownerId,
          type: DocumentType.PRESCRIPTION,
        },
        select: { id: true },
      });
    });

    it('rejects a document that is not an owned prescription', async () => {
      tx.medicalDocument.findFirst.mockResolvedValue(null);

      await expect(
        service.createMedication(ownerId, {
          name: 'Metformin',
          prescriptionDocumentId: documentId,
        }),
      ).rejects.toThrow(BadRequestException);

      expect(tx.medication.create).not.toHaveBeenCalled();
    });

    it('rejects an end date earlier than the start date', async () => {
      await expect(
        service.createMedication(ownerId, {
          name: 'Metformin',
          startedAt: '2026-02-10T00:00:00.000Z',
          endedAt: '2026-02-01T00:00:00.000Z',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(tx.medication.create).not.toHaveBeenCalled();
    });

    it('normalizes optional empty strings to null', async () => {
      await service.createMedication(ownerId, {
        name: 'Metformin',
        brandName: '   ',
        instructions: '   ',
      });

      expect(tx.medication.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          name: 'Metformin',
          brandName: null,
          instructions: null,
        }),
      });
    });

    it('records creation audit metadata without medication values', async () => {
      await service.createMedication(ownerId, {
        name: 'Confidential Medication',
        doseAmount: '2',
        doseUnit: 'tablets',
      });

      const auditCall = auditService.record.mock.calls[0][0];

      expect(auditCall).toEqual(
        expect.objectContaining({
          actorId: ownerId,
          action: expect.anything(),
          resourceType: 'MEDICATION',
          resourceId: medicationId,
          metadata: expect.objectContaining({
            operation: 'medication_created',
          }),
        }),
      );

      expect(JSON.stringify(auditCall.metadata)).not.toContain(
        'Confidential Medication',
      );

      expect(JSON.stringify(auditCall.metadata)).not.toContain(
        '2 tablets',
      );
      // She edited doseAmount and doseUnit; the derived legacy columns are not listed as hers.
      expect(auditCall.metadata.changedFields).toEqual(expect.arrayContaining(['doseAmount', 'doseUnit']));
      expect(auditCall.metadata.changedFields).not.toContain('dosage');
    });
  });

  describe('updateMedication', () => {
    it('rejects an empty update', async () => {
      await expect(
        service.updateMedication(ownerId, medicationId, {}),
      ).rejects.toThrow(BadRequestException);

      expect(tx.medication.update).not.toHaveBeenCalled();
    });

    it('locks the medication row and updates permitted fields', async () => {
      const result = await service.updateMedication(
        ownerId,
        medicationId,
        {
          dosage: '2',
          dosageUnit: 'tablets',
          status: MedicationStatus.PAUSED,
        },
      );

      expect(result).toEqual(withNoSchedules);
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

      expect(tx.medication.update).toHaveBeenCalledWith({
        where: { id: medicationId },
        data: expect.objectContaining({
          // The legacy text is written from the structured dose: "tablets" is read as the registry unit "tablet".
          dosage: '2',
          dosageUnit: 'tablet',
          doseUnitCode: '{tablet}',
          doseMapping: 'STRUCTURED',
          status: MedicationStatus.PAUSED,
        }),
      });

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          action: 'UPDATE',
          requiredScope: 'MEDICATIONS',
        }),
      );

      expect(auditService.record).toHaveBeenCalledOnce();
    });

    it('rejects updating a missing medication', async () => {
      tx.$queryRaw.mockResolvedValue([]);

      await expect(
        service.updateMedication(ownerId, medicationId, {
          dosage: '2',
        }),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medication.update).not.toHaveBeenCalled();
    });

    it('denies an unauthorized update', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'PERMISSION_NOT_FOUND',
      });

      await expect(
        service.updateMedication(recipientId, medicationId, {
          dosage: '2',
        }),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medication.update).not.toHaveBeenCalled();
    });

    it('rejects an update linked to another user condition', async () => {
      tx.medicalCondition.findFirst.mockResolvedValue(null);

      await expect(
        service.updateMedication(ownerId, medicationId, {
          conditionId: 'foreign-condition',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(tx.medication.update).not.toHaveBeenCalled();
    });

    it('rejects an update linked to a non-prescription document', async () => {
      tx.medicalDocument.findFirst.mockResolvedValue(null);

      await expect(
        service.updateMedication(ownerId, medicationId, {
          prescriptionDocumentId: 'foreign-document',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(tx.medication.update).not.toHaveBeenCalled();
    });

    it('preserves existing dates when validating a partial update', async () => {
      await service.updateMedication(ownerId, medicationId, {
        name: 'Updated Medication',
      });

      expect(tx.medication.update).toHaveBeenCalledWith({
        where: { id: medicationId },
        data: expect.objectContaining({
          name: 'Updated Medication',
        }),
      });
    });
  });

  describe('deleteMedication', () => {
    it('locks, authorizes and deletes the medication', async () => {
      const result = await service.deleteMedication(
        ownerId,
        medicationId,
      );

      expect(result).toEqual({
        id: medicationId,
        deleted: true,
      });

      expect(tx.$queryRaw).toHaveBeenCalledOnce();

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          action: 'DELETE',
          requiredScope: 'MEDICATIONS',
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );

      expect(tx.medication.delete).toHaveBeenCalledWith({
        where: { id: medicationId },
      });

      expect(auditService.record).toHaveBeenCalledOnce();
    });

    it('rejects deleting a missing medication', async () => {
      tx.$queryRaw.mockResolvedValue([]);

      await expect(
        service.deleteMedication(ownerId, medicationId),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medication.delete).not.toHaveBeenCalled();
    });

    it('denies unauthorized medication deletion', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'PERMISSION_NOT_FOUND',
      });

      await expect(
        service.deleteMedication(recipientId, medicationId),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medication.delete).not.toHaveBeenCalled();
    });
  });
});
