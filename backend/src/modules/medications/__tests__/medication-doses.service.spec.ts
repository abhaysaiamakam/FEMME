
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';

import {
  MedicationDoseStatus,
  MedicationFrequencyType,
} from '../../../generated/prisma/client.js';

import { MedicationDosesService } from '../medication-doses.service.js';

describe('MedicationDosesService', () => {
  const ownerId = 'dose-owner-1';
  const doctorId = 'dose-doctor-1';
  const medicationId = 'dose-medication-1';
  const scheduleId = 'dose-schedule-1';
  const doseLogId = 'dose-log-1';

  const medication = {
    id: medicationId,
    userId: ownerId,
    startedAt: new Date('2026-01-01T00:00:00.000Z'),
    endedAt: null,
  };

  const schedule = {
    id: scheduleId,
    userId: ownerId,
    medicationId,
    frequencyType: MedicationFrequencyType.DAILY,
    timesOfDay: ['08:00'],
    daysOfWeek: [],
    intervalDays: null,
    startsAt: new Date('2026-01-01T00:00:00.000Z'),
    endsAt: null,
    timezone: 'Asia/Kolkata',
    isActive: true,
  };

  const doseLog = {
    id: doseLogId,
    userId: ownerId,
    medicationId,
    scheduleId,
    status: MedicationDoseStatus.TAKEN,
    scheduledFor: new Date('2026-02-10T08:00:00.000Z'),
    takenAt: new Date('2026-02-10T08:05:00.000Z'),
    notes: 'Taken after breakfast',
    recordedAt: new Date('2026-02-10T08:05:00.000Z'),
    source: 'USER_ENTERED',
    verification: 'UNVERIFIED',
  };

  const tx = {
    medication: {
      findUnique: vi.fn(),
    },
    medicationSchedule: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
    },
    medicationDoseLog: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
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

  let service: MedicationDosesService;

  const scheduledDoseInput = {
    status: MedicationDoseStatus.TAKEN,
    scheduleId,
    scheduledFor: '2026-02-10T08:00:00.000Z',
    takenAt: '2026-02-10T08:05:00.000Z',
    notes: 'Taken after breakfast',
  };

  beforeEach(() => {
    vi.clearAllMocks();

    tx.medication.findUnique.mockResolvedValue(medication);

    tx.medicationSchedule.findFirst.mockResolvedValue(schedule);
    tx.medicationSchedule.findUnique.mockResolvedValue(schedule);

    tx.medicationDoseLog.findMany.mockResolvedValue([doseLog]);
    tx.medicationDoseLog.findFirst.mockResolvedValue(doseLog);
    tx.medicationDoseLog.create.mockResolvedValue(doseLog);
    tx.medicationDoseLog.update.mockResolvedValue(doseLog);

    tx.$queryRaw.mockResolvedValue([{ id: medicationId }]);

    accessControl.authorize.mockResolvedValue({
      authorized: true,
      reason: 'RESOURCE_OWNER',
    });

    auditService.record.mockResolvedValue({
      id: 'dose-audit-1',
    });

    service = new MedicationDosesService(
      prisma as never,
      accessControl as never,
      auditService as never,
    );
  });

  describe('recordDose', () => {
    it('records a taken dose linked to an owned schedule', async () => {
      const result = await service.recordDose(
        ownerId,
        medicationId,
        scheduledDoseInput,
      );

      expect(result).toEqual(doseLog);

      expect(tx.medicationDoseLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: ownerId,
          medicationId,
          scheduleId,
          status: MedicationDoseStatus.TAKEN,
          notes: 'Taken after breakfast',
        }),
      });

      expect(auditService.record).toHaveBeenCalledOnce();
    });

    it('locks the parent medication before recording a dose', async () => {
      await service.recordDose(
        ownerId,
        medicationId,
        scheduledDoseInput,
      );

      expect(tx.$queryRaw).toHaveBeenCalledOnce();
    });

    it('authorizes dose creation through the MEDICATIONS scope', async () => {
      await service.recordDose(
        ownerId,
        medicationId,
        scheduledDoseInput,
      );

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          resourceType: 'MEDICATION',
          resourceId: medicationId,
          action: 'CREATE',
          requiredScope: 'MEDICATIONS',
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );
    });

    it('rejects recording a dose for a nonexistent medication', async () => {
      tx.$queryRaw.mockResolvedValue([]);

      await expect(
        service.recordDose(
          ownerId,
          medicationId,
          scheduledDoseInput,
        ),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medicationDoseLog.create).not.toHaveBeenCalled();
    });

    it('rejects unauthorized dose creation', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'PERMISSION_NOT_FOUND',
      });

      await expect(
        service.recordDose(
          doctorId,
          medicationId,
          scheduledDoseInput,
        ),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medicationDoseLog.create).not.toHaveBeenCalled();
    });

    it('rejects a schedule belonging to another medication or user', async () => {
      tx.medicationSchedule.findFirst.mockResolvedValue(null);

      await expect(
        service.recordDose(
          ownerId,
          medicationId,
          scheduledDoseInput,
        ),
      ).rejects.toThrow(BadRequestException);

      expect(tx.medicationDoseLog.create).not.toHaveBeenCalled();
    });

    it('requires takenAt when status is TAKEN', async () => {
      await expect(
        service.recordDose(ownerId, medicationId, {
          status: MedicationDoseStatus.TAKEN,
          scheduleId,
          scheduledFor: '2026-02-10T08:00:00.000Z',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects takenAt for a skipped dose', async () => {
      await expect(
        service.recordDose(ownerId, medicationId, {
          status: MedicationDoseStatus.SKIPPED,
          scheduleId,
          scheduledFor: '2026-02-10T08:00:00.000Z',
          takenAt: '2026-02-10T08:05:00.000Z',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects takenAt for a missed dose', async () => {
      await expect(
        service.recordDose(ownerId, medicationId, {
          status: MedicationDoseStatus.MISSED,
          scheduleId,
          scheduledFor: '2026-02-10T08:00:00.000Z',
          takenAt: '2026-02-10T08:05:00.000Z',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('records a skipped scheduled dose without takenAt', async () => {
      const result = await service.recordDose(
        ownerId,
        medicationId,
        {
          status: MedicationDoseStatus.SKIPPED,
          scheduleId,
          scheduledFor: '2026-02-10T08:00:00.000Z',
        },
      );

      expect(result).toEqual(doseLog);

      expect(tx.medicationDoseLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          status: MedicationDoseStatus.SKIPPED,
          takenAt: null,
        }),
      });
    });

    it('records a missed scheduled dose without takenAt', async () => {
      await service.recordDose(ownerId, medicationId, {
        status: MedicationDoseStatus.MISSED,
        scheduleId,
        scheduledFor: '2026-02-10T08:00:00.000Z',
      });

      expect(tx.medicationDoseLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          status: MedicationDoseStatus.MISSED,
          takenAt: null,
        }),
      });
    });

    it('requires scheduledFor for a regular scheduled dose', async () => {
      await expect(
        service.recordDose(ownerId, medicationId, {
          status: MedicationDoseStatus.SKIPPED,
          scheduleId,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects a scheduledFor timestamp earlier than the schedule start', async () => {
      await expect(
        service.recordDose(ownerId, medicationId, {
          ...scheduledDoseInput,
          scheduledFor: '2025-12-01T08:00:00.000Z',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects a scheduledFor timestamp later than the schedule end', async () => {
      tx.medicationSchedule.findFirst.mockResolvedValue({
        ...schedule,
        endsAt: new Date('2026-02-01T00:00:00.000Z'),
      });

      await expect(
        service.recordDose(ownerId, medicationId, {
          ...scheduledDoseInput,
          scheduledFor: '2026-02-10T08:00:00.000Z',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects a scheduled occurrence earlier than the medication start', async () => {
      tx.medication.findUnique.mockResolvedValue({
        ...medication,
        startedAt: new Date('2026-02-15T00:00:00.000Z'),
      });

      await expect(
        service.recordDose(ownerId, medicationId, {
          ...scheduledDoseInput,
          scheduledFor: '2026-02-10T08:00:00.000Z',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects a scheduled occurrence later than medication end', async () => {
      tx.medication.findUnique.mockResolvedValue({
        ...medication,
        endedAt: new Date('2026-02-01T00:00:00.000Z'),
      });

      await expect(
        service.recordDose(ownerId, medicationId, {
          ...scheduledDoseInput,
          scheduledFor: '2026-02-10T08:00:00.000Z',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects future takenAt timestamps', async () => {
      await expect(
        service.recordDose(ownerId, medicationId, {
          ...scheduledDoseInput,
          takenAt: new Date(
            Date.now() + 60 * 60 * 1000,
          ).toISOString(),
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects future scheduledFor timestamps', async () => {
      await expect(
        service.recordDose(ownerId, medicationId, {
          ...scheduledDoseInput,
          scheduledFor: new Date(
            Date.now() + 60 * 60 * 1000,
          ).toISOString(),
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('allows an unscheduled dose that was actually taken', async () => {
      const result = await service.recordDose(
        ownerId,
        medicationId,
        {
          status: MedicationDoseStatus.TAKEN,
          takenAt: '2026-02-10T08:05:00.000Z',
          notes: 'Additional as-needed dose',
        },
      );

      expect(result).toEqual(doseLog);

      expect(tx.medicationDoseLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          scheduleId: null,
          scheduledFor: null,
          status: MedicationDoseStatus.TAKEN,
        }),
      });
    });

    it('rejects an unscheduled skipped dose', async () => {
      await expect(
        service.recordDose(ownerId, medicationId, {
          status: MedicationDoseStatus.SKIPPED,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects an unscheduled missed dose', async () => {
      await expect(
        service.recordDose(ownerId, medicationId, {
          status: MedicationDoseStatus.MISSED,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('records an as-needed taken dose without a scheduled occurrence', async () => {
      tx.medicationSchedule.findFirst.mockResolvedValue({
        ...schedule,
        frequencyType: MedicationFrequencyType.AS_NEEDED,
      });

      const result = await service.recordDose(
        ownerId,
        medicationId,
        {
          status: MedicationDoseStatus.TAKEN,
          scheduleId,
          takenAt: '2026-02-10T08:05:00.000Z',
        },
      );

      expect(result).toEqual(doseLog);

      expect(tx.medicationDoseLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          scheduleId,
          scheduledFor: null,
          status: MedicationDoseStatus.TAKEN,
        }),
      });
    });

    it('rejects skipped entries for an as-needed schedule', async () => {
      tx.medicationSchedule.findFirst.mockResolvedValue({
        ...schedule,
        frequencyType: MedicationFrequencyType.AS_NEEDED,
      });

      await expect(
        service.recordDose(ownerId, medicationId, {
          status: MedicationDoseStatus.SKIPPED,
          scheduleId,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects scheduledFor for an as-needed schedule', async () => {
      tx.medicationSchedule.findFirst.mockResolvedValue({
        ...schedule,
        frequencyType: MedicationFrequencyType.AS_NEEDED,
      });

      await expect(
        service.recordDose(ownerId, medicationId, {
          status: MedicationDoseStatus.TAKEN,
          scheduleId,
          takenAt: '2026-02-10T08:05:00.000Z',
          scheduledFor: '2026-02-10T08:00:00.000Z',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('records only changed field names in audit metadata', async () => {
      await service.recordDose(ownerId, medicationId, {
        ...scheduledDoseInput,
        notes: 'Highly private dose note',
      });

      const auditCall = auditService.record.mock.calls[0][0];

      expect(auditCall).toEqual(
        expect.objectContaining({
          resourceType: 'MEDICATION_DOSE_LOG',
          metadata: expect.objectContaining({
            operation: 'medication_dose_recorded',
          }),
        }),
      );

      expect(JSON.stringify(auditCall.metadata)).not.toContain(
        'Highly private dose note',
      );
    });
  });

  describe('listDoseLogs', () => {
    it('returns dose history belonging to the medication owner', async () => {
      const result = await service.listDoseLogs(
        ownerId,
        medicationId,
      );

      expect(result).toEqual([doseLog]);

      expect(tx.medicationDoseLog.findMany).toHaveBeenCalledWith({
        where: {
          medicationId,
          userId: ownerId,
        },
        orderBy: [
          { recordedAt: 'desc' },
          { id: 'desc' },
        ],
      });
    });

    it('authorizes dose history reads through MEDICATIONS', async () => {
      await service.listDoseLogs(ownerId, medicationId);

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          action: 'READ',
          requiredScope: 'MEDICATIONS',
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );
    });

    it('uses clinical-care authorization for clinician reads', async () => {
      await service.listDoseLogs(doctorId, medicationId);

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: doctorId,
          ownerId,
          action: 'READ',
          requiredScope: 'MEDICATIONS',
          purpose: 'CLINICAL_CARE',
        }),
      );
    });

    it('denies dose history when authorization fails', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'PERMISSION_NOT_FOUND',
      });

      await expect(
        service.listDoseLogs(doctorId, medicationId),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medicationDoseLog.findMany).not.toHaveBeenCalled();
    });
  });

  describe('getDoseLog', () => {
    it('retrieves an individual dose log', async () => {
      const result = await service.getDoseLog(
        ownerId,
        medicationId,
        doseLogId,
      );

      expect(result).toEqual(doseLog);

      expect(tx.medicationDoseLog.findFirst).toHaveBeenCalledWith({
        where: {
          id: doseLogId,
          medicationId,
          userId: ownerId,
        },
      });
    });

    it('does not expose a dose log belonging to another medication', async () => {
      tx.medicationDoseLog.findFirst.mockResolvedValue(null);

      await expect(
        service.getDoseLog(ownerId, medicationId, doseLogId),
      ).rejects.toThrow(NotFoundException);
    });

    it('does not expose a dose log when authorization fails', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'PERMISSION_NOT_FOUND',
      });

      await expect(
        service.getDoseLog(doctorId, medicationId, doseLogId),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medicationDoseLog.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('correctDoseLog', () => {
    it('corrects a dose record and writes an audit event', async () => {
      const result = await service.correctDoseLog(
        ownerId,
        medicationId,
        doseLogId,
        {
          notes: 'Corrected note',
        },
      );

      expect(result).toEqual(doseLog);

      expect(tx.medicationDoseLog.update).toHaveBeenCalledWith({
        where: { id: doseLogId },
        data: {
          notes: 'Corrected note',
        },
      });

      expect(auditService.record).toHaveBeenCalledOnce();
    });

    it('locks the parent medication and dose log before correction', async () => {
      await service.correctDoseLog(
        ownerId,
        medicationId,
        doseLogId,
        {
          notes: 'Corrected note',
        },
      );

      // Row lock(s), then the transaction-local revision context (ADR-043).
      expect(tx.$queryRaw).toHaveBeenCalledTimes(3);
      const [contextSql, contextJson] = tx.$queryRaw.mock.calls[2] as [string[], string];
      expect(contextSql.join('?')).toContain("set_config('femme.revision_context', ?, true)");
      expect(JSON.parse(contextJson)).toEqual({
        actorKind: 'PATIENT',
        actorId: ownerId,
        workflow: 'PATIENT_API',
        reasonCode: 'USER_EDIT',
        note: null,
      });
    });

    it('authorizes corrections through MEDICATIONS UPDATE permission', async () => {
      await service.correctDoseLog(
        ownerId,
        medicationId,
        doseLogId,
        {
          notes: 'Corrected note',
        },
      );

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          action: 'UPDATE',
          requiredScope: 'MEDICATIONS',
        }),
      );
    });

    it('rejects an empty correction', async () => {
      await expect(
        service.correctDoseLog(
          ownerId,
          medicationId,
          doseLogId,
          {},
        ),
      ).rejects.toThrow(BadRequestException);

      expect(tx.medicationDoseLog.update).not.toHaveBeenCalled();
    });

    it('requires takenAt when correcting status to TAKEN', async () => {
      tx.medicationDoseLog.findFirst.mockResolvedValue({
        ...doseLog,
        status: MedicationDoseStatus.SKIPPED,
        takenAt: null,
      });

      await expect(
        service.correctDoseLog(
          ownerId,
          medicationId,
          doseLogId,
          {
            status: MedicationDoseStatus.TAKEN,
          },
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('requires takenAt to be cleared when correcting a taken dose to skipped', async () => {
      await service.correctDoseLog(
        ownerId,
        medicationId,
        doseLogId,
        {
          status: MedicationDoseStatus.SKIPPED,
          takenAt: null,
        },
      );

      expect(tx.medicationDoseLog.update).toHaveBeenCalledWith({
        where: { id: doseLogId },
        data: {
          status: MedicationDoseStatus.SKIPPED,
          takenAt: null,
        },
      });
    });

    it('rejects future correction timestamps', async () => {
      await expect(
        service.correctDoseLog(
          ownerId,
          medicationId,
          doseLogId,
          {
            takenAt: new Date(
              Date.now() + 60 * 60 * 1000,
            ).toISOString(),
          },
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('denies clinician corrections', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'PERMISSION_NOT_FOUND',
      });

      await expect(
        service.correctDoseLog(
          doctorId,
          medicationId,
          doseLogId,
          {
            notes: 'Unauthorized correction',
          },
        ),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medicationDoseLog.update).not.toHaveBeenCalled();
    });

    it('rejects a correction for a nonexistent dose record', async () => {
      tx.$queryRaw
        .mockResolvedValueOnce([{ id: medicationId }])
        .mockResolvedValueOnce([]);

      await expect(
        service.correctDoseLog(
          ownerId,
          medicationId,
          doseLogId,
          {
            notes: 'Correction',
          },
        ),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medicationDoseLog.update).not.toHaveBeenCalled();
    });

    it('does not copy private correction notes into audit metadata', async () => {
      await service.correctDoseLog(
        ownerId,
        medicationId,
        doseLogId,
        {
          notes: 'Confidential correction note',
        },
      );

      const auditCall = auditService.record.mock.calls[0][0];

      expect(auditCall).toEqual(
        expect.objectContaining({
          resourceType: 'MEDICATION_DOSE_LOG',
          metadata: expect.objectContaining({
            operation: 'medication_dose_corrected',
          }),
        }),
      );

      expect(JSON.stringify(auditCall.metadata)).not.toContain(
        'Confidential correction note',
      );
    });
  });
});
