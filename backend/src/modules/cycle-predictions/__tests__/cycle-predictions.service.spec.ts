
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CyclePredictionType,
} from '../../../generated/prisma/client.js';

import {
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';

import { CyclePredictionsService } from '../cycle-predictions.service.js';

describe('CyclePredictionsService', () => {
  const ownerId = 'owner-test-1';
  const recipientId = 'recipient-test-1';
  const predictionId = 'prediction-test-1';
  const cycleRecordId = 'cycle-record-test-1';

  const prediction = {
    id: predictionId,
    userId: ownerId,
    cycleRecordId,
    type: CyclePredictionType.NEXT_PERIOD,
    predictedDate: new Date('2026-02-01'),
    confidence: '0.8500',
    algorithmVersion: 'cycle-engine-v1',
    metadata: { model: 'test-engine' },
    generatedAt: new Date('2026-01-10T10:00:00.000Z'),
  };

  const tx = {
    // no consent decisions: nothing is marked as made under a withdrawn permission
    $queryRaw: vi.fn().mockResolvedValue([]),
    cyclePrediction: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
    },
    cycleRecord: {
      findFirst: vi.fn(),
    },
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

  let service: CyclePredictionsService;

  beforeEach(() => {
    vi.clearAllMocks();

    tx.cyclePrediction.findMany.mockResolvedValue([prediction]);
    tx.cyclePrediction.findUnique.mockResolvedValue(prediction);
    tx.cyclePrediction.create.mockResolvedValue(prediction);

    tx.cycleRecord.findFirst.mockResolvedValue({
      id: cycleRecordId,
    });

    accessControl.authorize.mockResolvedValue({
      authorized: true,
      reason: 'RESOURCE_OWNER',
    });

    auditService.record.mockResolvedValue({ id: 'audit-test-1' });

    service = new CyclePredictionsService(
      prisma as never,
      accessControl as never,
      auditService as never,
      {} as never, // consent (status route, M7.2)
      {} as never, // outbox (refresh route, M7.2)
      {} as never, // analysis registry (status route, M7.2)
    );
  });

  describe('createPrediction', () => {
    it('creates a prediction using trusted engine output', async () => {
      const result = await service.createPrediction(ownerId, {
        type: CyclePredictionType.NEXT_PERIOD,
        predictedDate: '2026-02-01',
        cycleRecordId,
        confidence: 0.85,
        algorithmVersion: 'cycle-engine-v1',
      });

      expect(result.predictedDate).toBe('2026-02-01');

      expect(tx.cycleRecord.findFirst).toHaveBeenCalledWith({
        where: {
          id: cycleRecordId,
          userId: ownerId,
        },
        select: { id: true },
      });

      const createCall = tx.cyclePrediction.create.mock.calls[0][0];

      expect(createCall.data).toMatchObject({
        userId: ownerId,
        cycleRecordId,
        type: CyclePredictionType.NEXT_PERIOD,
        predictedDate: new Date('2026-02-01'),
        algorithmVersion: 'cycle-engine-v1',
      });

      expect(String(createCall.data.confidence)).toBe('0.85');
    });

    it('requires dedicated cycle prediction consent', async () => {
      await service.createPrediction(ownerId, {
        type: CyclePredictionType.OVULATION,
        predictedDate: '2026-02-10',
        algorithmVersion: 'cycle-engine-v1',
      });

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          resourceType: 'CYCLE_PREDICTION',
          action: 'CREATE',
          requiredScope: 'REPRODUCTIVE_HEALTH',
          purpose: 'CYCLE_PREDICTION',
        }),
      );
    });

    it('rejects predictions when the owner has not granted required consent', async () => {
      accessControl.authorize.mockResolvedValue({
        authorized: false,
        reason: 'CONSENT_NOT_GRANTED',
      });

      await expect(
        service.createPrediction(ownerId, {
          type: CyclePredictionType.NEXT_PERIOD,
          predictedDate: '2026-02-01',
          algorithmVersion: 'cycle-engine-v1',
        }),
      ).rejects.toThrow(NotFoundException);

      expect(auditService.record).not.toHaveBeenCalled();
    });

    it('rejects a cycle record belonging to another user', async () => {
      tx.cycleRecord.findFirst.mockResolvedValue(null);

      await expect(
        service.createPrediction(ownerId, {
          type: CyclePredictionType.NEXT_PERIOD,
          predictedDate: '2026-02-01',
          cycleRecordId,
          algorithmVersion: 'cycle-engine-v1',
        }),
      ).rejects.toThrow('cycleRecordId must reference a cycle record');

      expect(tx.cyclePrediction.create).not.toHaveBeenCalled();
    });

    it('allows a prediction without a linked cycle record', async () => {
      await service.createPrediction(ownerId, {
        type: CyclePredictionType.NEXT_PERIOD,
        predictedDate: '2026-02-01',
        algorithmVersion: 'cycle-engine-v1',
      });

      expect(tx.cyclePrediction.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: ownerId,
          cycleRecordId: null,
        }),
      });

      expect(tx.cycleRecord.findFirst).not.toHaveBeenCalled();
    });

    it('rejects an invalid prediction type', async () => {
      await expect(
        service.createPrediction(ownerId, {
          type: 'INVALID' as CyclePredictionType,
          predictedDate: '2026-02-01',
          algorithmVersion: 'cycle-engine-v1',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(tx.cyclePrediction.create).not.toHaveBeenCalled();
    });

    it('rejects an invalid prediction date', async () => {
      await expect(
        service.createPrediction(ownerId, {
          type: CyclePredictionType.NEXT_PERIOD,
          predictedDate: 'not-a-date',
          algorithmVersion: 'cycle-engine-v1',
        }),
      ).rejects.toThrow(
  'predictedDate must use the YYYY-MM-DD calendar date format',
);

      expect(tx.cyclePrediction.create).not.toHaveBeenCalled();
    });

    it('rejects a missing algorithm version', async () => {
      await expect(
        service.createPrediction(ownerId, {
          type: CyclePredictionType.NEXT_PERIOD,
          predictedDate: '2026-02-01',
          algorithmVersion: ' ',
        }),
      ).rejects.toThrow('algorithmVersion must contain');

      expect(tx.cyclePrediction.create).not.toHaveBeenCalled();
    });

    it('rejects an algorithm version longer than 100 characters', async () => {
      await expect(
        service.createPrediction(ownerId, {
          type: CyclePredictionType.NEXT_PERIOD,
          predictedDate: '2026-02-01',
          algorithmVersion: 'v'.repeat(101),
        }),
      ).rejects.toThrow('algorithmVersion must contain');
    });

    it('normalizes algorithm version whitespace', async () => {
      await service.createPrediction(ownerId, {
        type: CyclePredictionType.NEXT_PERIOD,
        predictedDate: '2026-02-01',
        algorithmVersion: ' cycle-engine-v1 ',
      });

      const createCall = tx.cyclePrediction.create.mock.calls[0][0];

      expect(createCall.data.algorithmVersion).toBe('cycle-engine-v1');
    });

    it('accepts confidence at the lower boundary', async () => {
      await service.createPrediction(ownerId, {
        type: CyclePredictionType.NEXT_PERIOD,
        predictedDate: '2026-02-01',
        confidence: 0,
        algorithmVersion: 'cycle-engine-v1',
      });

      const createCall = tx.cyclePrediction.create.mock.calls[0][0];

      expect(String(createCall.data.confidence)).toBe('0');
    });

    it('accepts confidence at the upper boundary', async () => {
      await service.createPrediction(ownerId, {
        type: CyclePredictionType.NEXT_PERIOD,
        predictedDate: '2026-02-01',
        confidence: 1,
        algorithmVersion: 'cycle-engine-v1',
      });

      const createCall = tx.cyclePrediction.create.mock.calls[0][0];

      expect(String(createCall.data.confidence)).toBe('1');
    });

    it('rejects confidence below zero', async () => {
      await expect(
        service.createPrediction(ownerId, {
          type: CyclePredictionType.NEXT_PERIOD,
          predictedDate: '2026-02-01',
          confidence: -0.1,
          algorithmVersion: 'cycle-engine-v1',
        }),
      ).rejects.toThrow('confidence must be between 0 and 1');
    });

    it('rejects confidence above one', async () => {
      await expect(
        service.createPrediction(ownerId, {
          type: CyclePredictionType.NEXT_PERIOD,
          predictedDate: '2026-02-01',
          confidence: 1.1,
          algorithmVersion: 'cycle-engine-v1',
        }),
      ).rejects.toThrow('confidence must be between 0 and 1');
    });

    it('rejects confidence with excessive decimal places', async () => {
      await expect(
        service.createPrediction(ownerId, {
          type: CyclePredictionType.NEXT_PERIOD,
          predictedDate: '2026-02-01',
          confidence: 0.12345,
          algorithmVersion: 'cycle-engine-v1',
        }),
      ).rejects.toThrow(
        'confidence must have at most four decimal places',
      );
    });

    it('allows confidence to be absent', async () => {
      await service.createPrediction(ownerId, {
        type: CyclePredictionType.OVULATION,
        predictedDate: '2026-02-10',
        algorithmVersion: 'cycle-engine-v1',
      });

      const createCall = tx.cyclePrediction.create.mock.calls[0][0];

      expect(createCall.data.confidence).toBeNull();
    });

    it('stores structured prediction metadata', async () => {
      await service.createPrediction(ownerId, {
        type: CyclePredictionType.FERTILE_WINDOW_START,
        predictedDate: '2026-02-05',
        algorithmVersion: 'cycle-engine-v1',
        metadata: {
          inputCycles: 6,
          method: 'test-method',
        },
      });

      const createCall = tx.cyclePrediction.create.mock.calls[0][0];

      expect(createCall.data.metadata).toEqual({
        inputCycles: 6,
        method: 'test-method',
      });
    });

    it('rejects oversized prediction metadata', async () => {
      await expect(
        service.createPrediction(ownerId, {
          type: CyclePredictionType.NEXT_PERIOD,
          predictedDate: '2026-02-01',
          algorithmVersion: 'cycle-engine-v1',
          metadata: {
            details: 'x'.repeat(17_000),
          },
        }),
      ).rejects.toThrow(
        'Prediction metadata exceeds the permitted size',
      );

      expect(tx.cyclePrediction.create).not.toHaveBeenCalled();
    });

    it('records a privacy-conscious audit event', async () => {
      await service.createPrediction(ownerId, {
        type: CyclePredictionType.NEXT_PERIOD,
        predictedDate: '2026-02-01',
        confidence: 0.85,
        algorithmVersion: 'cycle-engine-v1',
        metadata: {
          privateDetail: 'Sensitive internal metadata',
        },
      });

      expect(auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: ownerId,
          action: 'CREATE',
          resourceType: 'CYCLE_PREDICTION',
          metadata: expect.objectContaining({
            operation: 'cycle_prediction_created',
            algorithmVersion: 'cycle-engine-v1',
          }),
        }),
        tx,
      );

      const auditCall = auditService.record.mock.calls[0][0];

      expect(
        JSON.stringify(auditCall.metadata),
      ).not.toContain('Sensitive internal metadata');
    });
  });

  describe('listMyPredictions', () => {
    it('authorizes and returns the authenticated owner’s prediction history', async () => {
      const result = await service.listMyPredictions(ownerId);

      expect(result).toHaveLength(1);
expect(result[0]).toMatchObject({
  ...prediction,
  predictedDate: '2026-02-01',
});

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          resourceType: 'CYCLE_PREDICTION_COLLECTION',
          action: 'READ',
          requiredScope: 'REPRODUCTIVE_HEALTH',
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );

      expect(tx.cyclePrediction.findMany).toHaveBeenCalledWith({
        where: { userId: ownerId },
        // M7.2: each prediction is read with the finding it projects, so its currency is the finding's.
        include: { finding: expect.objectContaining({ select: expect.objectContaining({ status: true }) }) },
        orderBy: [
          { generatedAt: 'desc' },
          { id: 'desc' },
        ],
      });
    });
  });

  describe('getPrediction', () => {
    it('allows the owner to read their prediction', async () => {
      const result = await service.getPrediction(
        ownerId,
        predictionId,
      );

      expect(result).toMatchObject({
  ...prediction,
  predictedDate: '2026-02-01',
});

      expect(accessControl.authorize).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorId: ownerId,
          ownerId,
          resourceType: 'CYCLE_PREDICTION',
          resourceId: predictionId,
          action: 'READ',
          requiredScope: 'REPRODUCTIVE_HEALTH',
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        }),
      );
    });

    it('uses clinical-care authorization for another user', async () => {
      await service.getPrediction(recipientId, predictionId);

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
        service.getPrediction(recipientId, predictionId),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws when the prediction does not exist', async () => {
      tx.cyclePrediction.findUnique.mockResolvedValue(null);

      await expect(
        service.getPrediction(ownerId, predictionId),
      ).rejects.toThrow(NotFoundException);

      expect(accessControl.authorize).not.toHaveBeenCalled();
    });
  });
});
