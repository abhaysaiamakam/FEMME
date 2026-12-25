
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';

import {
  MedicationFrequencyType,
  MedicationStatus,
} from '../../../generated/prisma/client.js';

import { MedicationSchedulesService } from '../medication-schedules.service.js';

describe('MedicationSchedulesService', () => {
  const ownerId = 'schedule-owner-1';
  const doctorId = 'schedule-doctor-1';
  const medicationId = 'schedule-medication-1';
  const scheduleId = 'schedule-test-1';

  const medication = {
    id: medicationId,
    userId: ownerId,
    status: MedicationStatus.ACTIVE,
  };

  const schedule = {
    id: scheduleId,
    userId: ownerId,
    medicationId,
    frequencyType: MedicationFrequencyType.DAILY,
    timesOfDay: ['08:00', '20:00'],
    daysOfWeek: [],
    intervalDays: null,
    startsAt: new Date('2026-01-01T08:00:00.000Z'),
    endsAt: null,
    timezone: 'Asia/Kolkata',
    instructions: 'Take with meals',
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  const tx = {
    medication: {
      findUnique: vi.fn(),
    },
    medicationSchedule: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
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

  let service: MedicationSchedulesService;

  const dailyInput = {
    frequencyType: MedicationFrequencyType.DAILY,
    timesOfDay: ['08:00', '20:00'],
    startsAt: '2026-01-01T08:00:00.000Z',
    timezone: 'Asia/Kolkata',
    instructions: 'Take with meals',
  };

  beforeEach(() => {
    vi.clearAllMocks();

    tx.medication.findUnique.mockResolvedValue(medication);

    tx.medicationSchedule.findMany.mockResolvedValue([schedule]);
    tx.medicationSchedule.findFirst.mockResolvedValue(schedule);
    tx.medicationSchedule.create.mockResolvedValue(schedule);
    tx.medicationSchedule.update.mockResolvedValue(schedule);
    tx.medicationSchedule.delete.mockResolvedValue(schedule);

    tx.$queryRaw.mockResolvedValue([{ id: medicationId }]);

    accessControl.authorize.mockResolvedValue({
      authorized: true,
      reason: 'RESOURCE_OWNER',
    });

    auditService.record.mockResolvedValue({
      id: 'schedule-audit-1',
    });

    service = new MedicationSchedulesService(
      prisma as never,
      accessControl as never,
      auditService as never,
    );
  });

  describe('createSchedule', () => {
    it('creates a valid daily schedule', async () => {
      const result = await service.createSchedule(
        ownerId,
        medicationId,
        dailyInput,
      );

      expect(result).toEqual(schedule);

      expect(tx.medicationSchedule.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: ownerId,
          medicationId,
          frequencyType: MedicationFrequencyType.DAILY,
          timesOfDay: ['08:00', '20:00'],
          daysOfWeek: [],
          intervalDays: null,
          timezone: 'Asia/Kolkata',
          isActive: true,
        }),
      });

      expect(auditService.record).toHaveBeenCalledOnce();
    });

    it('locks the parent medication before creating a schedule', async () => {
      await service.createSchedule(
        ownerId,
        medicationId,
        dailyInput,
      );

      expect(tx.$queryRaw).toHaveBeenCalledOnce();
      expect(tx.medication.findUnique).toHaveBeenCalledWith({
        where: { id: medicationId },
      });
    });

    it('authorizes schedule creation using the MEDICATIONS scope', async () => {
      await service.createSchedule(
        ownerId,
        medicationId,
        dailyInput,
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

    it('rejects schedules for a nonexistent medication', async () => {
      tx.$queryRaw.mockResolvedValue([]);

      await expect(
        service.createSchedule(
          ownerId,
          medicationId,
          dailyInput,
        ),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medicationSchedule.create).not.toHaveBeenCalled();
    });

    it('rejects unauthorized schedule creation', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'PERMISSION_NOT_FOUND',
      });

      await expect(
        service.createSchedule(
          doctorId,
          medicationId,
          dailyInput,
        ),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medicationSchedule.create).not.toHaveBeenCalled();
    });

    it('rejects schedules for paused medications', async () => {
      tx.medication.findUnique.mockResolvedValue({
        ...medication,
        status: MedicationStatus.PAUSED,
      });

      await expect(
        service.createSchedule(
          ownerId,
          medicationId,
          dailyInput,
        ),
      ).rejects.toThrow(BadRequestException);

      expect(tx.medicationSchedule.create).not.toHaveBeenCalled();
    });

    it('rejects daily schedules without times', async () => {
      await expect(
        service.createSchedule(ownerId, medicationId, {
          ...dailyInput,
          timesOfDay: [],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('accepts a one-time schedule without recurring times', async () => {
      await service.createSchedule(ownerId, medicationId, {
        frequencyType: MedicationFrequencyType.ONCE,
        startsAt: '2026-01-01T08:00:00.000Z',
        timezone: 'UTC',
      });

      expect(tx.medicationSchedule.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          frequencyType: MedicationFrequencyType.ONCE,
          timesOfDay: [],
          daysOfWeek: [],
          intervalDays: null,
        }),
      });
    });

    it('rejects recurring times for a one-time schedule', async () => {
      await expect(
        service.createSchedule(ownerId, medicationId, {
          frequencyType: MedicationFrequencyType.ONCE,
          timesOfDay: ['08:00'],
          startsAt: '2026-01-01T08:00:00.000Z',
          timezone: 'UTC',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('accepts a weekly schedule with exactly one weekday', async () => {
      await service.createSchedule(ownerId, medicationId, {
        frequencyType: MedicationFrequencyType.WEEKLY,
        timesOfDay: ['09:00'],
        daysOfWeek: [1],
        startsAt: '2026-01-01T08:00:00.000Z',
        timezone: 'UTC',
      });

      expect(tx.medicationSchedule.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          frequencyType: MedicationFrequencyType.WEEKLY,
          daysOfWeek: [1],
        }),
      });
    });

    it('rejects a weekly schedule with no weekday', async () => {
      await expect(
        service.createSchedule(ownerId, medicationId, {
          frequencyType: MedicationFrequencyType.WEEKLY,
          timesOfDay: ['09:00'],
          startsAt: '2026-01-01T08:00:00.000Z',
          timezone: 'UTC',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects a weekly schedule with multiple weekdays', async () => {
      await expect(
        service.createSchedule(ownerId, medicationId, {
          frequencyType: MedicationFrequencyType.WEEKLY,
          timesOfDay: ['09:00'],
          daysOfWeek: [1, 3],
          startsAt: '2026-01-01T08:00:00.000Z',
          timezone: 'UTC',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('accepts selected weekdays', async () => {
      await service.createSchedule(ownerId, medicationId, {
        frequencyType: MedicationFrequencyType.SELECTED_DAYS,
        timesOfDay: ['08:00'],
        daysOfWeek: [1, 3, 5],
        startsAt: '2026-01-01T08:00:00.000Z',
        timezone: 'UTC',
      });

      expect(tx.medicationSchedule.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          frequencyType: MedicationFrequencyType.SELECTED_DAYS,
          daysOfWeek: [1, 3, 5],
        }),
      });
    });

    it('rejects selected weekdays without days', async () => {
      await expect(
        service.createSchedule(ownerId, medicationId, {
          frequencyType: MedicationFrequencyType.SELECTED_DAYS,
          timesOfDay: ['08:00'],
          startsAt: '2026-01-01T08:00:00.000Z',
          timezone: 'UTC',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('accepts every-N-days schedules with valid intervals', async () => {
      await service.createSchedule(ownerId, medicationId, {
        frequencyType: MedicationFrequencyType.EVERY_N_DAYS,
        timesOfDay: ['08:00'],
        intervalDays: 3,
        startsAt: '2026-01-01T08:00:00.000Z',
        timezone: 'UTC',
      });

      expect(tx.medicationSchedule.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          frequencyType: MedicationFrequencyType.EVERY_N_DAYS,
          intervalDays: 3,
        }),
      });
    });

    it('rejects every-N-days schedules without an interval', async () => {
      await expect(
        service.createSchedule(ownerId, medicationId, {
          frequencyType: MedicationFrequencyType.EVERY_N_DAYS,
          timesOfDay: ['08:00'],
          startsAt: '2026-01-01T08:00:00.000Z',
          timezone: 'UTC',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects intervals outside the supported range', async () => {
      await expect(
        service.createSchedule(ownerId, medicationId, {
          frequencyType: MedicationFrequencyType.EVERY_N_DAYS,
          timesOfDay: ['08:00'],
          intervalDays: 500,
          startsAt: '2026-01-01T08:00:00.000Z',
          timezone: 'UTC',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('accepts as-needed schedules without fixed times', async () => {
      await service.createSchedule(ownerId, medicationId, {
        frequencyType: MedicationFrequencyType.AS_NEEDED,
        startsAt: '2026-01-01T08:00:00.000Z',
        timezone: 'UTC',
      });

      expect(tx.medicationSchedule.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          frequencyType: MedicationFrequencyType.AS_NEEDED,
          timesOfDay: [],
          daysOfWeek: [],
          intervalDays: null,
        }),
      });
    });

    it('rejects fixed times for as-needed schedules', async () => {
      await expect(
        service.createSchedule(ownerId, medicationId, {
          frequencyType: MedicationFrequencyType.AS_NEEDED,
          timesOfDay: ['08:00'],
          startsAt: '2026-01-01T08:00:00.000Z',
          timezone: 'UTC',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects invalid IANA timezones', async () => {
      await expect(
        service.createSchedule(ownerId, medicationId, {
          ...dailyInput,
          timezone: 'Mars/Olympus_Mons',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('accepts valid regional timezones', async () => {
      await service.createSchedule(ownerId, medicationId, {
        ...dailyInput,
        timezone: 'Asia/Kolkata',
      });

      expect(tx.medicationSchedule.create).toHaveBeenCalledOnce();
    });

    it('rejects an end date earlier than the start date', async () => {
      await expect(
        service.createSchedule(ownerId, medicationId, {
          ...dailyInput,
          startsAt: '2026-02-10T00:00:00.000Z',
          endsAt: '2026-02-01T00:00:00.000Z',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('normalizes schedule times and weekdays for consistent storage', async () => {
      await service.createSchedule(ownerId, medicationId, {
        frequencyType: MedicationFrequencyType.SELECTED_DAYS,
        timesOfDay: ['20:00', '08:00'],
        daysOfWeek: [5, 1, 3],
        startsAt: '2026-01-01T08:00:00.000Z',
        timezone: 'UTC',
      });

      expect(tx.medicationSchedule.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          timesOfDay: ['08:00', '20:00'],
          daysOfWeek: [1, 3, 5],
        }),
      });
    });

    it('records a schedule audit without copying private instructions', async () => {
      await service.createSchedule(ownerId, medicationId, {
        ...dailyInput,
        instructions: 'Private medication scheduling instructions',
      });

      const auditCall = auditService.record.mock.calls[0][0];

      expect(auditCall).toEqual(
        expect.objectContaining({
          actorId: ownerId,
          action: expect.anything(),
          resourceType: 'MEDICATION_SCHEDULE',
          metadata: expect.objectContaining({
            operation: 'medication_schedule_created',
          }),
        }),
      );

      expect(JSON.stringify(auditCall.metadata)).not.toContain(
        'Private medication scheduling instructions',
      );
    });
  });

  describe('listSchedules', () => {
    it('returns schedules belonging to the requested medication', async () => {
      const result = await service.listSchedules(
        ownerId,
        medicationId,
      );

      expect(result).toEqual([schedule]);

      expect(tx.medicationSchedule.findMany).toHaveBeenCalledWith({
        where: {
          medicationId,
          userId: ownerId,
        },
        orderBy: [
          { startsAt: 'desc' },
          { id: 'desc' },
        ],
      });
    });

    it('authorizes collection reads through the MEDICATIONS scope', async () => {
      await service.listSchedules(ownerId, medicationId);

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
      await service.listSchedules(doctorId, medicationId);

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

    it('does not query schedules when authorization fails', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'PERMISSION_NOT_FOUND',
      });

      await expect(
        service.listSchedules(doctorId, medicationId),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medicationSchedule.findMany).not.toHaveBeenCalled();
    });
  });

  describe('getSchedule', () => {
    it('retrieves a schedule belonging to the requested medication', async () => {
      const result = await service.getSchedule(
        ownerId,
        medicationId,
        scheduleId,
      );

      expect(result).toEqual(schedule);

      expect(tx.medicationSchedule.findFirst).toHaveBeenCalledWith({
        where: {
          id: scheduleId,
          medicationId,
          userId: ownerId,
        },
      });
    });

    it('does not disclose a schedule belonging to another medication', async () => {
      tx.medicationSchedule.findFirst.mockResolvedValue(null);

      await expect(
        service.getSchedule(ownerId, medicationId, scheduleId),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('updateSchedule', () => {
    it('updates an existing schedule', async () => {
      await service.updateSchedule(
        ownerId,
        medicationId,
        scheduleId,
        {
          timesOfDay: ['09:00'],
          instructions: 'Updated instructions',
        },
      );

      expect(tx.medicationSchedule.update).toHaveBeenCalledWith({
        where: { id: scheduleId },
        data: expect.objectContaining({
          timesOfDay: ['09:00'],
          instructions: 'Updated instructions',
        }),
      });

      expect(auditService.record).toHaveBeenCalledOnce();
    });

    it('revalidates the complete effective configuration after a partial update', async () => {
      await expect(
        service.updateSchedule(
          ownerId,
          medicationId,
          scheduleId,
          {
            frequencyType: MedicationFrequencyType.EVERY_N_DAYS,
          },
        ),
      ).rejects.toThrow(BadRequestException);

      expect(tx.medicationSchedule.update).not.toHaveBeenCalled();
    });

    it('rejects an empty update', async () => {
      await expect(
        service.updateSchedule(
          ownerId,
          medicationId,
          scheduleId,
          {},
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects an invalid update timezone', async () => {
      await expect(
        service.updateSchedule(
          ownerId,
          medicationId,
          scheduleId,
          {
            timezone: 'Invalid/Timezone',
          },
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects an updated end date earlier than the start date', async () => {
      await expect(
        service.updateSchedule(
          ownerId,
          medicationId,
          scheduleId,
          {
            endsAt: '2025-12-01T00:00:00.000Z',
          },
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects activation when the parent medication is paused', async () => {
      tx.medication.findUnique.mockResolvedValue({
        ...medication,
        status: MedicationStatus.PAUSED,
      });

      await expect(
        service.updateSchedule(
          ownerId,
          medicationId,
          scheduleId,
          {
            isActive: true,
          },
        ),
      ).rejects.toThrow(BadRequestException);

      expect(tx.medicationSchedule.update).not.toHaveBeenCalled();
    });

    it('can deactivate a schedule when the parent medication is paused', async () => {
      tx.medication.findUnique.mockResolvedValue({
        ...medication,
        status: MedicationStatus.PAUSED,
      });

      await service.updateSchedule(
        ownerId,
        medicationId,
        scheduleId,
        {
          isActive: false,
        },
      );

      expect(tx.medicationSchedule.update).toHaveBeenCalledWith({
        where: { id: scheduleId },
        data: {
          isActive: false,
        },
      });
    });

    it('denies unauthorized schedule updates', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'PERMISSION_NOT_FOUND',
      });

      await expect(
        service.updateSchedule(
          doctorId,
          medicationId,
          scheduleId,
          {
            timesOfDay: ['09:00'],
          },
        ),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medicationSchedule.update).not.toHaveBeenCalled();
    });

    it('rejects updates for a nonexistent schedule', async () => {
      tx.$queryRaw
        .mockResolvedValueOnce([{ id: medicationId }])
        .mockResolvedValueOnce([]);

      await expect(
        service.updateSchedule(
          ownerId,
          medicationId,
          scheduleId,
          {
            timesOfDay: ['09:00'],
          },
        ),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medicationSchedule.update).not.toHaveBeenCalled();
    });

    it('preserves unspecified fields during partial updates', async () => {
      await service.updateSchedule(
        ownerId,
        medicationId,
        scheduleId,
        {
          instructions: 'Changed instructions',
        },
      );

      expect(tx.medicationSchedule.update).toHaveBeenCalledWith({
        where: { id: scheduleId },
        data: {
          instructions: 'Changed instructions',
        },
      });
    });
  });

  describe('deleteSchedule', () => {
    it('locks and deletes the schedule and records an audit event', async () => {
      const result = await service.deleteSchedule(
        ownerId,
        medicationId,
        scheduleId,
      );

      expect(result).toEqual({
        id: scheduleId,
        deleted: true,
      });

      expect(tx.medicationSchedule.delete).toHaveBeenCalledWith({
        where: { id: scheduleId },
      });

      expect(auditService.record).toHaveBeenCalledOnce();
    });

    it('rejects deleting a schedule that does not exist', async () => {
      tx.$queryRaw
        .mockResolvedValueOnce([{ id: medicationId }])
        .mockResolvedValueOnce([]);

      await expect(
        service.deleteSchedule(
          ownerId,
          medicationId,
          scheduleId,
        ),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medicationSchedule.delete).not.toHaveBeenCalled();
    });

    it('denies unauthorized schedule deletion', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'PERMISSION_NOT_FOUND',
      });

      await expect(
        service.deleteSchedule(
          doctorId,
          medicationId,
          scheduleId,
        ),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medicationSchedule.delete).not.toHaveBeenCalled();
    });
  });
});
