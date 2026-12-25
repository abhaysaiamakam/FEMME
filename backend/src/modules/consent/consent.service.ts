
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { ConfigService } from '@nestjs/config';

import { lockConsentPolicyKey } from './consent-locks.js';
import { reviewedPolicyFilter } from './consent-policy-governance.js';

import {
  ConsentPolicyStatus,
  ConsentStatus,
  Prisma,
} from '../../generated/prisma/client.js';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { GrantConsentDto } from './dto/grant-consent.dto.js';

type ConsentCheckResult =
  | {
      authorized: false;
      reason:
        | 'NO_ACTIVE_POLICY'
        | 'NO_CONSENT_DECISION'
        | 'CONSENT_NOT_GRANTED'
        | 'RECONSENT_REQUIRED'
        | 'CONSENT_EXPIRED';
    }
  | {
      authorized: true;
      reason: 'CONSENT_ACTIVE';
      policyVersion: string;
      decisionId: string;
    };

@Injectable()
export class ConsentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config?: ConfigService,
  ) {}

  /** In production only legally reviewed policies can be granted or checked (ADR-033). */
  private reviewFilter() {
    return reviewedPolicyFilter(this.config?.get<string>('NODE_ENV') ?? process.env.NODE_ENV);
  }

  /**
   * Serializes consent grant, withdrawal and authorization
   * decisions for one user, consent type and purpose.
   */
  private async lockConsentKey(
    tx: Prisma.TransactionClient,
    userId: string,
    type: string,
    purposeKey: string,
  ): Promise<void> {
    const lockKey = JSON.stringify([
      'femme:consent',
      userId,
      type,
      purposeKey,
    ]);

    await tx.$queryRaw<{ acquired: number }[]>`
      WITH lock_acquisition AS MATERIALIZED (
        SELECT pg_advisory_xact_lock(
          hashtextextended(${lockKey}, 0)
        )
      )
      SELECT 1::int AS acquired
      FROM lock_acquisition
    `;
  }

  async listActivePolicies() {
    const now = new Date();

    return this.prisma.consentPolicy.findMany({
      where: {
        status: ConsentPolicyStatus.ACTIVE,
        effectiveAt: { lte: now },
        OR: [
          { retiredAt: null },
          { retiredAt: { gt: now } },
        ],
        ...this.reviewFilter(),
      },
      select: {
        id: true,
        type: true,
        purposeKey: true,
        version: true,
        title: true,
        summary: true,
        policyText: true,
        effectiveAt: true,
        reviewStatus: true,
        contentSha256: true,
      },
      orderBy: [
        { type: 'asc' },
        { purposeKey: 'asc' },
        { effectiveAt: 'desc' },
      ],
    });
  }

  async grantConsent(userId: string, dto: GrantConsentDto) {
    if (!dto.accepted) {
      throw new BadRequestException(
        'Explicit acceptance is required',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      // Identify the immutable policy lock key.
      const identity = await tx.consentPolicy.findUnique({
        where: { id: dto.policyId },
        select: {
          id: true,
          type: true,
          purposeKey: true,
        },
      });

      if (!identity) {
        throw new NotFoundException(
          'Active consent policy not found',
        );
      }

      // Lock order: policy first, then user consent.
      await lockConsentPolicyKey(
        tx,
        identity.type,
        identity.purposeKey,
      );

      const now = new Date();

      // Revalidate the policy after obtaining the lock.
      const policy = await tx.consentPolicy.findFirst({
        where: {
          id: dto.policyId,
          status: ConsentPolicyStatus.ACTIVE,
          isLegacy: false,
          effectiveAt: { lte: now },
          OR: [
            { retiredAt: null },
            { retiredAt: { gt: now } },
          ],
          ...this.reviewFilter(),
        },
      });

      if (
        !policy ||
        policy.type !== identity.type ||
        policy.purposeKey !== identity.purposeKey
      ) {
        throw new NotFoundException(
          'Active consent policy not found',
        );
      }

      await this.lockConsentKey(
        tx,
        userId,
        policy.type,
        policy.purposeKey,
      );

      const latestDecision = await tx.healthConsent.findFirst({
        where: {
          userId,
          type: policy.type,
          purposeKey: policy.purposeKey,
        },
        orderBy: [
          { createdAt: 'desc' },
          { id: 'desc' },
        ],
      });

      // Do not create duplicate grants for an unchanged
      // active policy and currently valid consent decision.
      if (
        latestDecision?.status === ConsentStatus.GRANTED &&
        latestDecision.policyId === policy.id &&
        (!latestDecision.expiresAt ||
          latestDecision.expiresAt > now)
      ) {
        return latestDecision;
      }

      // Append a new grant decision. Preserve previous history.
      const decision = await tx.healthConsent.create({
        data: {
          // ADR-070: who decided. Today always the subject herself.
          decidedById: userId,
          userId,
          policyId: policy.id,
          type: policy.type,
          purposeKey: policy.purposeKey,
          purpose: policy.summary,
          policyVersion: policy.version,
          // Exact text presented: the policy row is immutable outside DRAFT
          // and this hash pins its content (M1.3).
          policyContentSha256: policy.contentSha256,
          status: ConsentStatus.GRANTED,
          grantedAt: now,
        },
      });

      await tx.auditEvent.create({
        data: {
          subjectId: userId,
          actorId: userId,
          action: 'CONSENT_CHANGE',
          resourceType: 'HEALTH_CONSENT',
          resourceId: decision.id,
          metadata: {
            decision: 'GRANTED',
            consentType: policy.type,
            purposeKey: policy.purposeKey,
            policyVersion: policy.version,
            reviewStatus: policy.reviewStatus,
          },
        },
      });

      return decision;
    });
  }

  async getMyConsentHistory(userId: string) {
    return this.prisma.healthConsent.findMany({
      where: { userId },
      select: {
        id: true,
        type: true,
        purposeKey: true,
        purpose: true,
        policyVersion: true,
        status: true,
        grantedAt: true,
        withdrawnAt: true,
        expiresAt: true,
        createdAt: true,
        policyId: true,
        policyContentSha256: true,
        legacyBackfill: true,
        policy: {
          select: {
            title: true,
            version: true,
            reviewStatus: true,
            isLegacy: true,
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  async withdrawConsent(userId: string, consentId: string) {
    return this.prisma.$transaction(async (tx) => {
      const initialGrant = await tx.healthConsent.findFirst({
        where: {
          id: consentId,
          userId,
          status: ConsentStatus.GRANTED,
        },
      });

      if (!initialGrant) {
        throw new NotFoundException(
          'Active consent decision not found',
        );
      }

      const purposeKey = initialGrant.purposeKey;

      if (!purposeKey || !purposeKey.trim()) {
        throw new ConflictException(
          'Consent decision is missing a valid purpose key',
        );
      }

      // Use the same user-consent lock as grants and checks.
      await this.lockConsentKey(
        tx,
        userId,
        initialGrant.type,
        purposeKey,
      );

      const grant = await tx.healthConsent.findFirst({
        where: {
          id: consentId,
          userId,
          status: ConsentStatus.GRANTED,
        },
      });

      if (!grant) {
        throw new NotFoundException(
          'Active consent decision not found',
        );
      }

      if (
        !grant.purposeKey ||
        grant.purposeKey !== purposeKey
      ) {
        throw new ConflictException(
          'Consent purpose changed or is invalid',
        );
      }

      const latestDecision = await tx.healthConsent.findFirst({
        where: {
          userId,
          type: grant.type,
          purposeKey,
        },
        orderBy: [
          { createdAt: 'desc' },
          { id: 'desc' },
        ],
      });

      if (latestDecision?.id !== grant.id) {
        throw new ConflictException(
          'This consent decision is no longer current',
        );
      }

      const now = new Date();

      const withdrawal = await tx.healthConsent.create({
        data: {
          // ADR-070: who decided. Today always the subject herself.
          decidedById: userId,
          userId,
          policyId: grant.policyId,
          type: grant.type,
          purposeKey,
          purpose: grant.purpose,
          policyVersion: grant.policyVersion,
          policyContentSha256: grant.policyContentSha256,
          status: ConsentStatus.WITHDRAWN,
          withdrawnAt: now,
        },
      });

      await tx.auditEvent.create({
        data: {
          subjectId: userId,
          actorId: userId,
          action: 'CONSENT_CHANGE',
          resourceType: 'HEALTH_CONSENT',
          resourceId: withdrawal.id,
          metadata: {
            decision: 'WITHDRAWN',
            previousDecisionId: grant.id,
            consentType: grant.type,
            purposeKey,
            policyVersion: grant.policyVersion,
          },
        },
      });

      // M5.7: questions she has not answered go with the permission they were found under; her answers stay.
      // The consent lock above makes a reading in flight either finish before this or see the withdrawal.
      if (purposeKey === 'CONDITION_MENTIONS') {
        await tx.documentConditionMention.deleteMany({ where: { userId, answer: null } });
      }

      return withdrawal;
    });
  }

  /**
   * Exact text of a policy, for the consent centre. Returned only when the
   * policy is currently active, or when the user has a decision recorded
   * against it (so she can read what she agreed to). Drafts are never
   * exposed; unknown or unrelated policies answer 404.
   */
  async getPolicyForUser(userId: string, policyId: string) {
    const now = new Date();
    const policy = await this.prisma.consentPolicy.findUnique({
      where: { id: policyId },
      select: {
        id: true,
        type: true,
        purposeKey: true,
        version: true,
        title: true,
        summary: true,
        policyText: true,
        status: true,
        effectiveAt: true,
        retiredAt: true,
        reviewStatus: true,
        reviewApprovedAt: true,
        isLegacy: true,
        contentSha256: true,
      },
    });

    if (!policy || policy.status === ConsentPolicyStatus.DRAFT) {
      throw new NotFoundException('Consent policy not found');
    }

    const active =
      policy.status === ConsentPolicyStatus.ACTIVE &&
      policy.effectiveAt !== null &&
      policy.effectiveAt <= now &&
      (policy.retiredAt === null || policy.retiredAt > now);

    if (!active) {
      const decided = await this.prisma.healthConsent.count({
        where: { userId, policyId },
      });

      if (decided === 0) {
        throw new NotFoundException('Consent policy not found');
      }
    }

    return {
      ...policy,
      legallyReviewed: policy.reviewStatus === 'LEGALLY_REVIEWED',
    };
  }

  async checkConsent(
    userId: string,
    type: string,
    purposeKey: string,
    tx?: Prisma.TransactionClient,
  ): Promise<ConsentCheckResult> {
    // Standalone checks need their own transaction.
    if (!tx) {
      return this.prisma.$transaction((transaction) =>
        this.checkConsent(
          userId,
          type,
          purposeKey,
          transaction,
        ),
      );
    }

    // Consistent lock order: policy before user consent.
    await lockConsentPolicyKey(
      tx,
      type,
      purposeKey,
    );

    const now = new Date();

    const policy = await tx.consentPolicy.findFirst({
      where: {
        type: type as never,
        purposeKey,
        status: ConsentPolicyStatus.ACTIVE,
        effectiveAt: { lte: now },
        OR: [
          { retiredAt: null },
          { retiredAt: { gt: now } },
        ],
        ...this.reviewFilter(),
      },
      orderBy: { effectiveAt: 'desc' },
    });

    if (!policy) {
      return {
        authorized: false,
        reason: 'NO_ACTIVE_POLICY',
      };
    }

    await this.lockConsentKey(
      tx,
      userId,
      policy.type,
      policy.purposeKey,
    );

    const decision = await tx.healthConsent.findFirst({
      where: {
        userId,
        type: policy.type,
        purposeKey: policy.purposeKey,
      },
      orderBy: [
        { createdAt: 'desc' },
        { id: 'desc' },
      ],
    });

    if (!decision) {
      return {
        authorized: false,
        reason: 'NO_CONSENT_DECISION',
      };
    }

    if (decision.status !== ConsentStatus.GRANTED) {
      return {
        authorized: false,
        reason: 'CONSENT_NOT_GRANTED',
      };
    }

    if (decision.policyId !== policy.id) {
      return {
        authorized: false,
        reason: 'RECONSENT_REQUIRED',
      };
    }

    if (decision.expiresAt && decision.expiresAt <= now) {
      return {
        authorized: false,
        reason: 'CONSENT_EXPIRED',
      };
    }

    return {
      authorized: true,
      reason: 'CONSENT_ACTIVE',
      policyVersion: policy.version,
      decisionId: decision.id,
    };
  }
}
