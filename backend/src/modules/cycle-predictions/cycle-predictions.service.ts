
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  parseCalendarDate,
  serializeCalendarDate,
} from '../../common/utils/calendar-date.js';
import {
  AuditAction,
  CyclePredictionType,
  Prisma,
} from '../../generated/prisma/client.js';
import { withProvenance, type StoredProvenance } from '../health-records/record-markers.js';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ConsentService } from '../consent/consent.service.js';
import { CONSENT_PURPOSES } from '../consent/consent-purposes.js';
import { AnalysisRegistry } from '../findings/analysis-registry.js';
import { OutboxService } from '../outbox/outbox.service.js';

import type { AccessPurpose } from '../access-control/constants/access-purposes.js';
import type { AuthorizationAction } from '../access-control/types/authorization.types.js';

import type { CreateCyclePredictionInput } from './types/create-cycle-prediction.input.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { withdrawnPurposes } from '../consent/withdrawn-purposes.js';
import { deletionGeneration } from '../findings/deletion-generation.js';

/** Mandatory on every prediction (REP-037: an estimate, never a guarantee; REP-038: not contraception). */
export const PREDICTION_DISCLAIMERS = ['ESTIMATE_NOT_GUARANTEE', 'NOT_CONTRACEPTION'] as const;

const LINKED_FINDING = {
  select: { id: true, status: true, staleSince: true, computedAt: true, supersededById: true, limitations: true },
} as const;
type LinkedFinding = Prisma.FindingGetPayload<typeof LINKED_FINDING>;

@Injectable()
export class CyclePredictionsService {
  private static readonly MAX_METADATA_LENGTH = 16_384;

  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly auditService: AuditService,
    private readonly consentService: ConsentService,
    private readonly outbox: OutboxService,
    private readonly registry: AnalysisRegistry,
  ) {}

  private purposeFor(actorId: string, ownerId: string): AccessPurpose {
    return actorId === ownerId
      ? 'PERSONAL_HEALTH_MANAGEMENT'
      : 'CLINICAL_CARE';
  }

  /**
   * The prediction as she sees it. A prediction projected from a finding (M7.2) is current only while its finding
   * is CURRENT; a stale or superseded one says so and is never presented as current (REP-039, OPS-030). Every
   * prediction carries the two disclaimer codes and its limitations (REP-037, REP-038); the reviewed wording is
   * the client's, from the codes. Rows written before findings existed have no finding and `current: null`.
   */
  private toResponse<T extends StoredProvenance & { predictedDate: Date; metadata?: Prisma.JsonValue | null }>(
    prediction: T & { finding?: LinkedFinding | null },
    withdrawn = false,
  ) {
    const { finding, metadata, ...row } = prediction;
    const detail = (metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : {}) as Record<string, unknown>;
    return withProvenance({
      ...row,
      metadata,
      predictedDate: serializeCalendarDate(prediction.predictedDate)!,
      current: finding ? finding.status === 'CURRENT' : null,
      finding: finding
        ? {
            id: finding.id,
            status: finding.status,
            staleSince: finding.staleSince?.toISOString() ?? null,
            computedAt: finding.computedAt.toISOString(),
            supersededById: finding.supersededById,
          }
        : null,
      intervals: Array.isArray(detail.intervals) ? detail.intervals : [],
      calibrationBasis: typeof detail.calibrationBasis === 'string' ? detail.calibrationBasis : null,
      contextFlags: Array.isArray(detail.contextFlags) ? detail.contextFlags : [],
      explanation: typeof detail.explanation === 'string' ? detail.explanation : null,
      disclaimers: [...PREDICTION_DISCLAIMERS],
      limitations: finding?.limitations ?? [],
      // M2.7, D20: said only when she has withdrawn the permission it was calculated under
      ...(withdrawn ? { permissionWithdrawn: true as const } : {}),
    });
  }

  private async authorizePrediction(
    tx: Prisma.TransactionClient,
    actorId: string,
    ownerId: string,
    predictionId: string,
    action: AuthorizationAction,
    purpose: AccessPurpose = this.purposeFor(actorId, ownerId),
  ): Promise<void> {
    const decision = await this.accessControl.authorize(tx, {
      actorId,
      ownerId,
      resourceType: 'CYCLE_PREDICTION',
      resourceId: predictionId,
      action,
      requiredScope: 'REPRODUCTIVE_HEALTH',
      purpose,
    });

    if (!decision.authorized) {
      throw new NotFoundException('Cycle prediction not found');
    }
  }

  private validateConfidence(
    confidence: number | null | undefined,
  ): Prisma.Decimal | null {
    if (confidence === undefined || confidence === null) {
      return null;
    }

    if (
      !Number.isFinite(confidence) ||
      confidence < 0 ||
      confidence > 1
    ) {
      throw new BadRequestException(
        'confidence must be between 0 and 1',
      );
    }

    const confidenceText = String(confidence);

    if (!/^(0(\.\d{1,4})?|1(\.0{1,4})?)$/.test(confidenceText)) {
      throw new BadRequestException(
        'confidence must have at most four decimal places',
      );
    }

    return new Prisma.Decimal(confidenceText);
  }

  private validateAlgorithmVersion(version: string): string {
    if (typeof version !== 'string') {
      throw new BadRequestException(
        'algorithmVersion is required',
      );
    }

    const normalized = version.trim();

    if (normalized.length === 0 || normalized.length > 100) {
      throw new BadRequestException(
        'algorithmVersion must contain between 1 and 100 characters',
      );
    }

    return normalized;
  }

  private normalizeMetadata(
    metadata: Record<string, unknown> | null | undefined,
  ): Prisma.InputJsonValue | undefined {
    if (metadata === undefined || metadata === null) {
      return undefined;
    }

    let serialized: string;

    try {
      serialized = JSON.stringify(metadata);
    } catch {
      throw new BadRequestException('Invalid prediction metadata');
    }

    if (
      !serialized ||
      serialized.length > CyclePredictionsService.MAX_METADATA_LENGTH
    ) {
      throw new BadRequestException(
        'Prediction metadata exceeds the permitted size',
      );
    }

    try {
      return JSON.parse(serialized) as Prisma.InputJsonValue;
    } catch {
      throw new BadRequestException('Invalid prediction metadata');
    }
  }

  private async assertCycleRecordOwnership(
    tx: Prisma.TransactionClient,
    userId: string,
    cycleRecordId: string,
  ): Promise<void> {
    const cycleRecord = await tx.cycleRecord.findFirst({
      where: {
        id: cycleRecordId,
        userId,
      },
      select: { id: true },
    });

    if (!cycleRecord) {
      throw new BadRequestException(
        'cycleRecordId must reference a cycle record belonging to the prediction owner',
      );
    }
  }

  /**
   * Internal generation entry point.
   *
   * This method is intentionally not exposed through an HTTP POST route.
   * A trusted prediction engine must call it after calculating a prediction.
   */
  async createPrediction(
    userId: string,
    input: CreateCyclePredictionInput,
  ) {
    if (!Object.values(CyclePredictionType).includes(input.type)) {
      throw new BadRequestException(
        'Invalid cycle prediction type',
      );
    }

    const predictedDate = parseCalendarDate(
      input.predictedDate,
      'predictedDate',
    );

    const algorithmVersion = this.validateAlgorithmVersion(
      input.algorithmVersion,
    );

    const confidence = this.validateConfidence(input.confidence);
    const metadata = this.normalizeMetadata(input.metadata);

    return this.prisma.$transaction(async (tx) => {
      if (input.cycleRecordId) {
        await this.assertCycleRecordOwnership(
          tx,
          userId,
          input.cycleRecordId,
        );
      }

      const prediction = await tx.cyclePrediction.create({
        data: {
          ...WORKFLOW_PROVENANCE.systemCalculation,
          userId,
          cycleRecordId: input.cycleRecordId ?? null,
          type: input.type,
          predictedDate,
          confidence,
          algorithmVersion,
          ...(metadata !== undefined ? { metadata } : {}),
        },
      });

      // Dedicated purpose enforces current AI consent.
      // If authorization fails, the prediction creation rolls back.
      await this.authorizePrediction(
        tx,
        userId,
        userId,
        prediction.id,
        'CREATE',
        'CYCLE_PREDICTION',
      );

      await this.auditService.record(
        {
          subjectId: userId,
          actorId: userId,
          action: AuditAction.CREATE,
          resourceType: 'CYCLE_PREDICTION',
          resourceId: prediction.id,
          metadata: {
            operation: 'cycle_prediction_created',
            predictionType: prediction.type,
            algorithmVersion: prediction.algorithmVersion,
            hasConfidence: prediction.confidence !== null,
            hasSourceCycle: prediction.cycleRecordId !== null,
          },
        },
        tx,
      );

      return this.toResponse(prediction);
    });
  }

  /**
   * Returns the authenticated owner's prediction history.
   */
  async listMyPredictions(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const decision = await this.accessControl.authorize(tx, {
        actorId: userId,
        ownerId: userId,
        resourceType: 'CYCLE_PREDICTION_COLLECTION',
        resourceId: userId,
        action: 'READ',
        requiredScope: 'REPRODUCTIVE_HEALTH',
        purpose: 'PERSONAL_HEALTH_MANAGEMENT',
      });

      if (!decision.authorized) {
        throw new ForbiddenException(
          'Unable to access cycle predictions',
        );
      }

      const predictions = await tx.cyclePrediction.findMany({
        where: { userId },
        include: { finding: LINKED_FINDING },
        orderBy: [
          { generatedAt: 'desc' },
          { id: 'desc' },
        ],
      });

      const withdrawn = (await withdrawnPurposes(tx, userId)).has('CYCLE_PREDICTION');
      return predictions.map((prediction) => this.toResponse(prediction, withdrawn));
    });
  }

  /**
   * Reads a prediction after resolving its owner from the database.
   * Healthcare recipients require an active matching permission.
   */
  async getPrediction(actorId: string, predictionId: string) {
    return this.prisma.$transaction(async (tx) => {
      const prediction = await tx.cyclePrediction.findUnique({
        where: { id: predictionId },
        include: { finding: LINKED_FINDING },
      });

      if (!prediction) {
        throw new NotFoundException('Cycle prediction not found');
      }

      await this.authorizePrediction(
        tx,
        actorId,
        prediction.userId,
        prediction.id,
        'READ',
      );

      return this.toResponse(prediction, (await withdrawnPurposes(tx, prediction.userId)).has('CYCLE_PREDICTION'));
    });
  }

  /**
   * Where her predictions stand, in codes (M7.2, D12): available, being recalculated, withheld (with the engine's
   * reasons), paused by a state such as an ongoing pregnancy, waiting for the first calculation, or needing her
   * consent. A stale finding is never reported as available. Fertility estimates report the same states, or INACTIVE
   * while no approved rule exists for them (REP-041).
   */
  async getStatus(userId: string) {
    const consent = CONSENT_PURPOSES.CYCLE_PREDICTION;
    const granted = await this.consentService.checkConsent(userId, consent.consentType, consent.key);
    const nextPeriod = await this.stateOf(userId, 'cycle-prediction', 'next-period', granted.authorized);
    const fertility = this.registry.latest('fertility-estimate')
      ? await this.stateOf(userId, 'fertility-estimate', 'ovulation-estimate', granted.authorized)
      : { state: 'INACTIVE' as const, reasons: [] as string[], finding: null };

    return { ...nextPeriod, consentGranted: granted.authorized, fertility, disclaimers: [...PREDICTION_DISCLAIMERS] };
  }

  private async stateOf(userId: string, analysisKey: string, findingType: string, consentGranted: boolean) {
    const live = await this.prisma.finding.findFirst({
      where: { userId, analysisKey, findingType, subjectKey: '', status: { in: ['CURRENT', 'STALE'] } },
      orderBy: [{ computedAt: 'desc' }, { id: 'desc' }],
      select: { id: true, status: true, outcome: true, computedAt: true, staleSince: true, dataQuality: true },
    });

    const engineReasons = (() => {
      const quality = live?.dataQuality;
      const reasons = quality && typeof quality === 'object' && !Array.isArray(quality) ? (quality as Record<string, unknown>).engineAbstentionReasons : null;
      return Array.isArray(reasons) ? reasons.filter((item): item is string => typeof item === 'string') : [];
    })();

    let state: 'CONSENT_REQUIRED' | 'WAITING' | 'AVAILABLE' | 'RECALCULATING' | 'WITHHELD' | 'PAUSED';
    if (!consentGranted && !live) state = 'CONSENT_REQUIRED';
    else if (!live) state = 'WAITING';
    else if (live.status === 'STALE') state = !consentGranted ? 'CONSENT_REQUIRED' : 'RECALCULATING';
    else if (live.outcome === 'RESULT') state = 'AVAILABLE';
    else state = engineReasons.includes('PREGNANCY_ONGOING') ? 'PAUSED' : 'WITHHELD';

    return {
      state,
      reasons: live?.status === 'CURRENT' && live.outcome === 'INSUFFICIENT_DATA' ? engineReasons : [],
      finding: live ? { id: live.id, status: live.status, computedAt: live.computedAt.toISOString(), staleSince: live.staleSince?.toISOString() ?? null } : null,
    };
  }

  /**
   * Asks for a calculation when she has no current prediction (idempotent: one request per minute at most, and
   * nothing if a current finding exists). Needs her CYCLE_PREDICTION consent; the work happens in the background.
   */
  async requestRefresh(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const decision = await this.accessControl.authorize(tx, {
        actorId: userId,
        ownerId: userId,
        resourceType: 'CYCLE_PREDICTION_REFRESH',
        resourceId: userId,
        action: 'CREATE',
        requiredScope: 'REPRODUCTIVE_HEALTH',
        purpose: 'CYCLE_PREDICTION',
      });
      if (!decision.authorized) throw new ForbiddenException('Unable to request cycle predictions');

      const current = await tx.finding.count({
        where: { userId, analysisKey: 'cycle-prediction', findingType: 'next-period', subjectKey: '', status: 'CURRENT' },
      });
      if (current > 0) return { requested: false, reason: 'ALREADY_CURRENT' as const };

      const minute = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
      // M11.4 Amendment 2: a queued request carries the deletion generation it was recorded under.
      const generation = await deletionGeneration(tx, userId, 'cycle-prediction');
      const queued = await this.outbox.enqueue(tx, {
        type: 'analysis.requested',
        // a request made after a deletion is not mistaken for one made before it
        dedupeKey: generation ? `${userId}-cycle-prediction-${minute}-${generation}` : `${userId}-cycle-prediction-${minute}`,
        payload: { userId, analysisKey: 'cycle-prediction', ...(generation ? { generation: String(generation) } : {}) },
      });
      return { requested: true, alreadyQueued: !queued.created };
    });
  }
}
