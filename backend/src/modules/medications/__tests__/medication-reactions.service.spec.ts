
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AuditAction,
  Prisma,
  RecordSource,
  SymptomSeverity,
  VerificationStatus,
} from '../../../generated/prisma/client.js';

import {
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';

import { MedicationReactionsService } from '../medication-reactions.service.js';

describe('MedicationReactionsService', () => {
  const ownerId = 'reaction-owner-1';
  const recipientId = 'reaction-doctor-1';
  const medicationId = 'reaction-medication-1';
  const reactionId = 'reaction-test-1';
  const symptomEntryId = 'reaction-symptom-1';

  const medication = {
    id: medicationId,
    userId: ownerId,
  };

  const reaction = {
    id: reactionId,
    userId: ownerId,
    medicationId,
    symptomEntryId,
    name: 'Nausea',
    description: 'Reported after medication intake',
    severity: SymptomSeverity.MODERATE,
    startedAt: new Date('2026-01-10T10:00:00.000Z'),
    endedAt: null,
    source: RecordSource.USER_ENTERED,
    verification: VerificationStatus.UNVERIFIED,
    reportedAt: new Date('2026-01-10T11:00:00.000Z'),
    createdAt: new Date('2026-01-10T11:00:00.000Z'),
    updatedAt: new Date('2026-01-10T11:00:00.000Z'),
  };

  // The stored instant is also given as its partial date (M2.8): the same instant, no zone captured; an unset end is "not ended".
  const withDates = () => ({
    ...reaction,
    startedOn: { value: reaction.startedAt.toISOString(), precision: 'DATETIME', timeZone: null, timeZoneSource: 'NOT_CAPTURED' },
    endedOn: null,
  });

  const tx = {
    userPreferences: {
      findUnique: vi.fn(),
    },
    medication: {
      findUnique: vi.fn(),
    },
    medicationReaction: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    symptomEntry: {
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

  let service: MedicationReactionsService;

  beforeEach(() => {
    vi.clearAllMocks();

    tx.userPreferences.findUnique.mockResolvedValue(null);

    tx.medication.findUnique.mockResolvedValue(medication);

    tx.medicationReaction.findMany.mockResolvedValue([reaction]);
    tx.medicationReaction.findFirst.mockResolvedValue(reaction);
    tx.medicationReaction.create.mockResolvedValue(reaction);
    tx.medicationReaction.update.mockResolvedValue(reaction);
    tx.medicationReaction.delete.mockResolvedValue(reaction);

    tx.symptomEntry.findFirst.mockResolvedValue({
      id: symptomEntryId,
    });

    tx.$queryRaw.mockResolvedValue([{ id: medicationId }]);

    accessControl.authorize.mockResolvedValue({
      authorized: true,
      reason: 'RESOURCE_OWNER',
    });

    auditService.record.mockResolvedValue({
      id: 'reaction-audit-1',
    });

    service = new MedicationReactionsService(
      prisma as never,
      accessControl as never,
      auditService as never,
    );
  });

  describe('createReaction', () => {
    const createDto = {
      name: 'Nausea',
      description: 'Reported after medication intake',
      severity: SymptomSeverity.MODERATE,
      symptomEntryId,
      startedAt: '2026-01-10T10:00:00.000Z',
    };

    it('creates a reaction for the medication owner', async () => {
      const result = await service.createReaction(
        ownerId,
        medicationId,
        createDto,
      );

      expect(result).toEqual(withDates());

      expect(tx.medicationReaction.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: ownerId,
          medicationId,
          symptomEntryId,
          name: 'Nausea',
          description: 'Reported after medication intake',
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
          resourceType: 'MEDICATION',
          resourceId: medicationId,
          action: 'CREATE',
          requiredScope: 'MEDICATIONS',
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );

      expect(auditService.record).toHaveBeenCalledOnce();
    });

    it('records an unlinked reaction when no symptom is supplied', async () => {
      await service.createReaction(
        ownerId,
        medicationId,
        {
          name: 'Dizziness',
          startedAt: '2026-01-10T10:00:00.000Z',
        },
      );

      const createCall =
        tx.medicationReaction.create.mock.calls[0][0];

      expect(createCall.data.symptomEntryId).toBeNull();
    });

    it('checks that the medication exists before creating a reaction', async () => {
      tx.medication.findUnique.mockResolvedValue(null);

      await expect(
        service.createReaction(
          ownerId,
          medicationId,
          createDto,
        ),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medicationReaction.create).not.toHaveBeenCalled();
    });

    it('rejects a reaction when the medication is not accessible', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'PERMISSION_NOT_FOUND',
      });

      await expect(
        service.createReaction(
          recipientId,
          medicationId,
          createDto,
        ),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medicationReaction.create).not.toHaveBeenCalled();
    });

    it('verifies that an associated symptom belongs to the medication owner', async () => {
      await service.createReaction(
        ownerId,
        medicationId,
        createDto,
      );

      expect(tx.symptomEntry.findFirst).toHaveBeenCalledWith({
        where: {
          id: symptomEntryId,
          userId: ownerId,
        },
        select: { id: true },
      });
    });

    it('rejects a symptom belonging to another user', async () => {
      tx.symptomEntry.findFirst.mockResolvedValue(null);

      await expect(
        service.createReaction(
          ownerId,
          medicationId,
          createDto,
        ),
      ).rejects.toThrow(
        'symptomEntryId must reference a symptom belonging to the authenticated user',
      );

      expect(tx.medicationReaction.create).not.toHaveBeenCalled();
    });

    it('rejects an end date earlier than the start date', async () => {
      await expect(
        service.createReaction(
          ownerId,
          medicationId,
          {
            ...createDto,
            endedAt: '2026-01-09T10:00:00.000Z',
          },
        ),
      ).rejects.toThrow(
        'endedAt cannot be earlier than startedAt',
      );

      expect(tx.medicationReaction.create).not.toHaveBeenCalled();
    });

    it('allows an end date equal to the start date', async () => {
      await service.createReaction(
        ownerId,
        medicationId,
        {
          ...createDto,
          endedAt: '2026-01-10T10:00:00.000Z',
        },
      );

      expect(tx.medicationReaction.create).toHaveBeenCalledOnce();
    });

    it('normalizes blank optional descriptions to null', async () => {
      await service.createReaction(
        ownerId,
        medicationId,
        {
          name: 'Nausea',
          description: '   ',
          startedAt: '2026-01-10T10:00:00.000Z',
        },
      );

      const createCall =
        tx.medicationReaction.create.mock.calls[0][0];

      expect(createCall.data.description).toBeNull();
    });

    it('assigns ownership and provenance through the backend', async () => {
      await service.createReaction(
        ownerId,
        medicationId,
        createDto,
      );

      const createCall =
        tx.medicationReaction.create.mock.calls[0][0];

      expect(createCall.data.userId).toBe(ownerId);
      expect(createCall.data.source).toBe(
        RecordSource.USER_ENTERED,
      );
      expect(createCall.data.verification).toBe(
        VerificationStatus.UNVERIFIED,
      );
    });

    it('records a transactionally audited creation', async () => {
      await service.createReaction(
        ownerId,
        medicationId,
        createDto,
      );

      expect(auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: ownerId,
          action: AuditAction.CREATE,
          resourceType: 'MEDICATION_REACTION',
          resourceId: reactionId,
        }),
        tx,
      );
    });

    it('does not store reaction names or descriptions in audit metadata', async () => {
      await service.createReaction(
        ownerId,
        medicationId,
        {
          name: 'Sensitive reaction name',
          description: 'Sensitive reaction description',
          startedAt: '2026-01-10T10:00:00.000Z',
        },
      );

      const auditCall = auditService.record.mock.calls[0][0];
      const serialized = JSON.stringify(auditCall.metadata);

      expect(serialized).not.toContain('Sensitive reaction name');
      expect(serialized).not.toContain('Sensitive reaction description');
    });
  });

  describe('listReactions', () => {
    it('lists reactions belonging to the medication owner', async () => {
      const result = await service.listReactions(
        ownerId,
        medicationId,
      );

      expect(result).toEqual([withDates()]);

      expect(tx.medicationReaction.findMany).toHaveBeenCalledWith({
        where: {
          medicationId,
          userId: ownerId,
        },
      });
    });

    it('returns the newest start first, ties by id descending', async () => {
      const at = (id: string, startedAt: string) => ({ ...reaction, id, startedAt: new Date(startedAt) });
      tx.medicationReaction.findMany.mockResolvedValue([
        at('a', '2026-01-01T00:00:00.000Z'),
        at('c', '2026-01-03T00:00:00.000Z'),
        at('b', '2026-01-02T00:00:00.000Z'),
        at('d', '2026-01-02T00:00:00.000Z'),
      ]);

      const result = await service.listReactions(
        ownerId,
        medicationId,
      );

      expect(result.map((row) => (row as { id: string }).id)).toEqual(['c', 'd', 'b', 'a']);
    });

    it('uses clinical-care authorization for a clinician', async () => {
      await service.listReactions(
        recipientId,
        medicationId,
      );

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: recipientId,
          ownerId,
          resourceType: 'MEDICATION',
          resourceId: medicationId,
          action: 'READ',
          requiredScope: 'MEDICATIONS',
          purpose: 'CLINICAL_CARE',
        }),
      );
    });

    it('does not retrieve reactions when authorization fails', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'PERMISSION_NOT_FOUND',
      });

      await expect(
        service.listReactions(
          recipientId,
          medicationId,
        ),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medicationReaction.findMany).not.toHaveBeenCalled();
    });
  });

  describe('getReaction', () => {
    it('retrieves a reaction belonging to the specified medication', async () => {
      const result = await service.getReaction(
        ownerId,
        medicationId,
        reactionId,
      );

      expect(result).toEqual(withDates());

      expect(tx.medicationReaction.findFirst).toHaveBeenCalledWith({
        where: {
          id: reactionId,
          medicationId,
          userId: ownerId,
        },
      });
    });

    it('allows a clinician with read permission to retrieve a reaction', async () => {
      await service.getReaction(
        recipientId,
        medicationId,
        reactionId,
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

    it('does not expose a reaction when its medication does not belong to the resource path', async () => {
      tx.medicationReaction.findFirst.mockResolvedValue(null);

      await expect(
        service.getReaction(
          ownerId,
          medicationId,
          'different-reaction',
        ),
      ).rejects.toThrow(NotFoundException);
    });

    it('denies access when medication authorization fails', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'PERMISSION_NOT_FOUND',
      });

      await expect(
        service.getReaction(
          recipientId,
          medicationId,
          reactionId,
        ),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medicationReaction.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('updateReaction', () => {
    it('locks the medication and reaction before updating', async () => {
      await service.updateReaction(
        ownerId,
        medicationId,
        reactionId,
        { name: 'Updated nausea' },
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
      expect(tx.medicationReaction.update).toHaveBeenCalledOnce();

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          resourceId: medicationId,
          action: 'UPDATE',
          requiredScope: 'MEDICATIONS',
        }),
      );
    });

    it('updates a reaction name', async () => {
      await service.updateReaction(
        ownerId,
        medicationId,
        reactionId,
        { name: 'Updated nausea' },
      );

      expect(tx.medicationReaction.update).toHaveBeenCalledWith({
        where: { id: reactionId },
        data: { name: 'Updated nausea' },
      });
    });

    it('allows the owner to end a reaction', async () => {
      await service.updateReaction(
        ownerId,
        medicationId,
        reactionId,
        { endedAt: '2026-01-12T10:00:00.000Z' },
      );

      const updateCall =
        tx.medicationReaction.update.mock.calls[0][0];

      expect(updateCall.data.endedAt).toEqual(
        new Date('2026-01-12T10:00:00.000Z'),
      );
    });

    it('allows the owner to clear the end date', async () => {
      await service.updateReaction(
        ownerId,
        medicationId,
        reactionId,
        { endedAt: null },
      );

      const updateCall =
        tx.medicationReaction.update.mock.calls[0][0];

      expect(updateCall.data.endedAt).toBeNull();
    });

    it('allows the owner to detach an associated symptom', async () => {
      await service.updateReaction(
        ownerId,
        medicationId,
        reactionId,
        { symptomEntryId: null },
      );

      const updateCall =
        tx.medicationReaction.update.mock.calls[0][0];

      expect(updateCall.data.symptomEntryId).toBeNull();
    });

    it('verifies ownership when linking a symptom during update', async () => {
      await service.updateReaction(
        ownerId,
        medicationId,
        reactionId,
        { symptomEntryId },
      );

      expect(tx.symptomEntry.findFirst).toHaveBeenCalledWith({
        where: {
          id: symptomEntryId,
          userId: ownerId,
        },
        select: { id: true },
      });
    });

    it('rejects a foreign symptom when updating a reaction', async () => {
      tx.symptomEntry.findFirst.mockResolvedValue(null);

      await expect(
        service.updateReaction(
          ownerId,
          medicationId,
          reactionId,
          { symptomEntryId },
        ),
      ).rejects.toThrow(
        'symptomEntryId must reference a symptom belonging to the authenticated user',
      );

      expect(tx.medicationReaction.update).not.toHaveBeenCalled();
    });

    it('rejects a date range where the end precedes the start', async () => {
      await expect(
        service.updateReaction(
          ownerId,
          medicationId,
          reactionId,
          {
            endedAt: '2026-01-09T10:00:00.000Z',
          },
        ),
      ).rejects.toThrow(
        'endedAt cannot be earlier than startedAt',
      );

      expect(tx.medicationReaction.update).not.toHaveBeenCalled();
    });

    
it('validates the resulting date range when the start date changes', async () => {
  tx.medicationReaction.findFirst.mockResolvedValueOnce({
    ...reaction,
    startedAt: new Date('2026-01-10T10:00:00.000Z'),
    endedAt: new Date('2026-01-11T10:00:00.000Z'),
  });

  await expect(
    service.updateReaction(
      ownerId,
      medicationId,
      reactionId,
      {
        startedAt: '2026-01-12T10:00:00.000Z',
      },
    ),
  ).rejects.toThrow(
    'endedAt cannot be earlier than startedAt',
  );

  expect(tx.medicationReaction.update).not.toHaveBeenCalled();
});


    it('rejects empty updates', async () => {
      await expect(
        service.updateReaction(
          ownerId,
          medicationId,
          reactionId,
          {},
        ),
      ).rejects.toThrow(
        'At least one field must be supplied',
      );

      expect(tx.medicationReaction.update).not.toHaveBeenCalled();
    });

    it('does not allow another user to update the reaction', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'INSUFFICIENT_ACTION_PERMISSION',
      });

      await expect(
        service.updateReaction(
          recipientId,
          medicationId,
          reactionId,
          { name: 'Unauthorized edit' },
        ),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medicationReaction.update).not.toHaveBeenCalled();
    });

    it('does not change ownership or provenance fields', async () => {
      await service.updateReaction(
        ownerId,
        medicationId,
        reactionId,
        { name: 'Updated reaction' },
      );

      const updateCall =
        tx.medicationReaction.update.mock.calls[0][0];

      expect(updateCall.data).not.toHaveProperty('userId');
      expect(updateCall.data).not.toHaveProperty('medicationId');
      expect(updateCall.data).not.toHaveProperty('source');
      expect(updateCall.data).not.toHaveProperty('verification');
    });

    it('records an audit event for corrections', async () => {
      await service.updateReaction(
        ownerId,
        medicationId,
        reactionId,
        { name: 'Updated reaction' },
      );

      expect(auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: ownerId,
          action: AuditAction.UPDATE,
          resourceType: 'MEDICATION_REACTION',
          resourceId: reactionId,
        }),
        tx,
      );
    });
  });

  describe('deleteReaction', () => {
    it('locks, authorizes and deletes the reaction', async () => {
      const result = await service.deleteReaction(
        ownerId,
        medicationId,
        reactionId,
      );

      expect(result).toEqual({
        id: reactionId,
        deleted: true,
      });

      expect(tx.$queryRaw).toHaveBeenCalledTimes(2);

      expect(tx.medicationReaction.delete).toHaveBeenCalledWith({
        where: { id: reactionId },
      });

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          action: 'DELETE',
          requiredScope: 'MEDICATIONS',
        }),
      );
    });

    it('does not allow a clinician to delete a reaction', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'INSUFFICIENT_ACTION_PERMISSION',
      });

      await expect(
        service.deleteReaction(
          recipientId,
          medicationId,
          reactionId,
        ),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medicationReaction.delete).not.toHaveBeenCalled();
    });

    it('does not delete a reaction belonging to another medication', async () => {
      tx.$queryRaw
        .mockResolvedValueOnce([{ id: medicationId }])
        .mockResolvedValueOnce([]);

      await expect(
        service.deleteReaction(
          ownerId,
          medicationId,
          reactionId,
        ),
      ).rejects.toThrow(NotFoundException);

      expect(tx.medicationReaction.delete).not.toHaveBeenCalled();
    });

    it('records an audit event after deletion', async () => {
      await service.deleteReaction(
        ownerId,
        medicationId,
        reactionId,
      );

      expect(auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: ownerId,
          action: AuditAction.DELETE,
          resourceType: 'MEDICATION_REACTION',
          resourceId: reactionId,
        }),
        tx,
      );
    });
  });
});
