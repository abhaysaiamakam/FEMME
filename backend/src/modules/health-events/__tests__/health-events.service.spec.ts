
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HealthEventType,
  RecordSource,
  VerificationStatus,
} from '../../../generated/prisma/client.js';

import { NotFoundException } from '@nestjs/common';
import { HealthEventsService, healthEventResponse } from '../health-events.service.js';

describe('HealthEventsService', () => {
  const ownerId = 'owner-test-1';
  const recipientId = 'recipient-test-1';
  const eventId = 'event-test-1';
  const conditionId = 'condition-test-1';

  const event = {
    id: eventId,
    userId: ownerId,
    conditionId,
    type: HealthEventType.DIAGNOSIS,
    title: 'PCOS assessment',
    description: 'Patient-entered event',
    category: null,
    // Stored partial date (M1.5 stage C): an exact instant without a captured zone.
    occurredAt: new Date('2026-01-10T10:00:00.000Z'),
    occurredOn: null,
    occurredPrecision: 'DATETIME',
    occurredTimeZone: null,
    occurredTimeZoneSource: 'NOT_CAPTURED',
    endedAt: null,
    endedOn: null,
    endedPrecision: null,
    endedTimeZone: null,
    endedTimeZoneSource: null,
    source: RecordSource.USER_ENTERED,
    verification: VerificationStatus.UNVERIFIED,
    metadata: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const tx = {
    healthEvent: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    medicalCondition: {
      findFirst: vi.fn(),
    },
    // M2.5: her own reads list the documents of each interaction.
    medicalDocument: {
      findMany: vi.fn(),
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

  let service: HealthEventsService;

  beforeEach(() => {
    vi.clearAllMocks();

    tx.healthEvent.findMany.mockResolvedValue([event]);
    tx.healthEvent.findUnique.mockResolvedValue(event);
    tx.healthEvent.create.mockResolvedValue(event);
    tx.healthEvent.update.mockResolvedValue(event);
    tx.healthEvent.delete.mockResolvedValue(event);
    tx.medicalDocument.findMany.mockResolvedValue([]);

    tx.medicalCondition.findFirst.mockResolvedValue({
      id: conditionId,
    });

    tx.$queryRaw.mockResolvedValue([{ id: eventId }]);
    tx.userPreferences.findUnique.mockResolvedValue(null);

    accessControl.authorize.mockResolvedValue({
      authorized: true,
      reason: 'RESOURCE_OWNER',
    });

    auditService.record.mockResolvedValue({ id: 'audit-test-1' });

    service = new HealthEventsService(
      prisma as never,
      accessControl as never,
      auditService as never,
    );
  });

  describe('listMyEvents', () => {
    it('authorizes and returns only the authenticated owner’s events', async () => {
      const result = await service.listMyEvents(ownerId);

      expect(result).toEqual([healthEventResponse(event)]);

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          resourceType: 'HEALTH_EVENT_COLLECTION',
          action: 'READ',
          requiredScope: 'HEALTH_TIMELINE',
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );

      expect(tx.healthEvent.findMany).toHaveBeenCalledWith({
        where: { userId: ownerId },
      });
    });

    it('orders by the partial-date sort key, newest first, undated last, ties by id (M1.5 plan §4.4)', async () => {
      const row = (id: string, dates: Record<string, unknown>) => ({ ...event, id, occurredAt: null, occurredOn: null, occurredTimeZoneSource: null, ...dates });
      const year2019 = row('e-year', { occurredOn: new Date('2019-01-01T00:00:00Z'), occurredPrecision: 'YEAR' });
      const march2020 = row('e-month', { occurredOn: new Date('2020-03-01T00:00:00Z'), occurredPrecision: 'MONTH' });
      const instant = row('e-instant', { occurredAt: new Date('2020-02-01T10:00:00Z'), occurredPrecision: 'DATETIME', occurredTimeZoneSource: 'NOT_CAPTURED' });
      const undatedA = row('e-undated-a', { occurredPrecision: 'UNKNOWN' });
      const undatedB = row('e-undated-b', { occurredPrecision: 'UNKNOWN' });
      tx.healthEvent.findMany.mockResolvedValue([undatedA, year2019, instant, undatedB, march2020]);

      const result = (await service.listMyEvents(ownerId)) as Array<{ id: string }>;

      expect(result.map((item) => item.id)).toEqual(['e-month', 'e-instant', 'e-year', 'e-undated-b', 'e-undated-a']);
    });

    it('does not query events when collection authorization fails', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'INVALID_REQUEST',
      });

      await expect(
        service.listMyEvents(ownerId),
      ).rejects.toThrow();

      expect(tx.healthEvent.findMany).not.toHaveBeenCalled();
    });
  });

  describe('getEvent', () => {
    it('allows the owner to read their event', async () => {
      const result = await service.getEvent(ownerId, eventId);

      expect(result).toEqual(healthEventResponse(event));

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          resourceType: 'HEALTH_EVENT',
          resourceId: eventId,
          action: 'READ',
          requiredScopes: ['HEALTH_TIMELINE'],
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );
    });

    it('requires HEALTH_TIMELINE AND REPRODUCTIVE_HEALTH for a stored categorised event (M1.5 D4)', async () => {
      tx.healthEvent.findUnique.mockResolvedValue({ ...event, category: 'OBSTETRIC' });

      await service.getEvent(recipientId, eventId);

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: recipientId,
          ownerId,
          action: 'READ',
          requiredScopes: ['HEALTH_TIMELINE', 'REPRODUCTIVE_HEALTH'],
          purpose: 'CLINICAL_CARE',
        }),
      );
    });

    it('uses clinical-care authorization for another user', async () => {
      await service.getEvent(recipientId, eventId);

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: recipientId,
          ownerId,
          action: 'READ',
          requiredScopes: ['HEALTH_TIMELINE'],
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
        service.getEvent(recipientId, eventId),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws when the event does not exist', async () => {
      tx.healthEvent.findUnique.mockResolvedValue(null);

      await expect(
        service.getEvent(ownerId, eventId),
      ).rejects.toThrow(NotFoundException);

      expect(accessControl.authorize).not.toHaveBeenCalled();
    });
  });

  describe('createEvent', () => {
    it('creates an unverified user-entered health event', async () => {
      const result = await service.createEvent(ownerId, {
        type: HealthEventType.DIAGNOSIS,
        title: 'PCOS assessment',
        occurredAt: '2026-01-10T10:00:00.000Z',
        conditionId,
      });

      expect(result).toEqual(healthEventResponse(event));

      expect(tx.healthEvent.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: ownerId,
          type: HealthEventType.DIAGNOSIS,
          title: 'PCOS assessment',
          conditionId,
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
          requiredScopes: ['HEALTH_TIMELINE'],
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );

      expect(auditService.record).toHaveBeenCalledOnce();
    });

    it('checks that the related condition belongs to the authenticated user', async () => {
      await service.createEvent(ownerId, {
        type: HealthEventType.SYMPTOM,
        title: 'Headache',
        occurredAt: '2026-01-10T10:00:00.000Z',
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

    it('rejects a condition owned by another user', async () => {
      tx.medicalCondition.findFirst.mockResolvedValue(null);

      await expect(
        service.createEvent(ownerId, {
          type: HealthEventType.SYMPTOM,
          title: 'Headache',
          occurredAt: '2026-01-10T10:00:00.000Z',
          conditionId,
        }),
      ).rejects.toThrow('conditionId must reference a condition');

      expect(tx.healthEvent.create).not.toHaveBeenCalled();
    });

    it('assigns user ownership from the authenticated identity', async () => {
      await service.createEvent(ownerId, {
        type: HealthEventType.OTHER,
        title: 'Personal event',
        occurredAt: '2026-01-10T10:00:00.000Z',
      });

      const createCall = tx.healthEvent.create.mock.calls[0][0];

      expect(createCall.data.userId).toBe(ownerId);
      expect(createCall.data.source).toBe(RecordSource.USER_ENTERED);
      expect(createCall.data.verification).toBe(
        VerificationStatus.UNVERIFIED,
      );
    });

    it('stores structured JSON metadata', async () => {
      await service.createEvent(ownerId, {
        type: HealthEventType.LIFESTYLE,
        title: 'Lifestyle event',
        occurredAt: '2026-01-10T10:00:00.000Z',
        metadata: {
          activity: 'walking',
          durationMinutes: 30,
        },
      });

      const createCall = tx.healthEvent.create.mock.calls[0][0];

      expect(createCall.data.metadata).toEqual({
        activity: 'walking',
        durationMinutes: 30,
      });
    });

    it('rejects oversized metadata', async () => {
      await expect(
        service.createEvent(ownerId, {
          type: HealthEventType.OTHER,
          title: 'Large metadata',
          occurredAt: '2026-01-10T10:00:00.000Z',
          metadata: {
            content: 'x'.repeat(17_000),
          },
        }),
      ).rejects.toThrow('Event metadata exceeds the permitted size');

      expect(tx.healthEvent.create).not.toHaveBeenCalled();
    });
  });

  describe('updateEvent', () => {
    it('locks and authorizes before updating an event', async () => {
      await service.updateEvent(ownerId, eventId, {
        title: 'Updated event',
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
          resourceId: eventId,
          action: 'UPDATE',
        }),
      );

      expect(tx.healthEvent.update).toHaveBeenCalledOnce();
    });

    it('does not allow another user to update the event', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'INSUFFICIENT_ACTION_PERMISSION',
      });

      await expect(
        service.updateEvent(recipientId, eventId, {
          title: 'Unauthorized update',
        }),
      ).rejects.toThrow(NotFoundException);

      expect(tx.healthEvent.update).not.toHaveBeenCalled();
    });

    it('rejects empty updates', async () => {
      await expect(
        service.updateEvent(ownerId, eventId, {}),
      ).rejects.toThrow('At least one field must be supplied');

      expect(tx.healthEvent.update).not.toHaveBeenCalled();
    });

    it('verifies ownership when attaching a condition during update', async () => {
      await service.updateEvent(ownerId, eventId, {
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

    it('does not allow a condition belonging to another user', async () => {
      tx.medicalCondition.findFirst.mockResolvedValue(null);

      await expect(
        service.updateEvent(ownerId, eventId, {
          conditionId,
        }),
      ).rejects.toThrow('conditionId must reference a condition');

      expect(tx.healthEvent.update).not.toHaveBeenCalled();
    });

    it('does not update ownership or provenance fields', async () => {
      await service.updateEvent(ownerId, eventId, {
        title: 'Updated event',
      });

      const updateCall = tx.healthEvent.update.mock.calls[0][0];

      expect(updateCall.data).not.toHaveProperty('userId');
      expect(updateCall.data).not.toHaveProperty('source');
      expect(updateCall.data).not.toHaveProperty('verification');
    });
  });

  describe('deleteEvent', () => {
    it('locks, authorizes and deletes the event', async () => {
      const result = await service.deleteEvent(ownerId, eventId);

      expect(result).toEqual({
        id: eventId,
        deleted: true,
      });

      expect(tx.$queryRaw).toHaveBeenCalledOnce();

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          resourceId: eventId,
          action: 'DELETE',
        }),
      );

      expect(tx.healthEvent.delete).toHaveBeenCalledWith({
        where: { id: eventId },
      });

      expect(auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: ownerId,
          action: 'DELETE',
          resourceType: 'HEALTH_EVENT',
          resourceId: eventId,
        }),
        tx,
      );
    });

    it('does not allow another user to delete the event', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'INSUFFICIENT_ACTION_PERMISSION',
      });

      await expect(
        service.deleteEvent(recipientId, eventId),
      ).rejects.toThrow(NotFoundException);

      expect(tx.healthEvent.delete).not.toHaveBeenCalled();
    });
  });

  describe('audit privacy', () => {
    it('does not store event descriptions or metadata in audit events', async () => {
      await service.createEvent(ownerId, {
        type: HealthEventType.SYMPTOM,
        title: 'Sensitive event title',
        description: 'Sensitive health description',
        occurredAt: '2026-01-10T10:00:00.000Z',
        metadata: {
          privateDetail: 'Sensitive metadata value',
        },
      });

      const auditCall = auditService.record.mock.calls[0][0];
      const serialized = JSON.stringify(auditCall.metadata);

      expect(serialized).not.toContain('Sensitive event title');
      expect(serialized).not.toContain('Sensitive health description');
      expect(serialized).not.toContain('Sensitive metadata value');
    });
  });
});
