import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { ConsentPolicyStatus, ConsentStatus } from '../../generated/prisma/client.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { reviewedPolicyFilter } from './consent-policy-governance.js';
import {
  CONSENT_PURPOSE_LIST,
  LEGACY_PURPOSE_PREFIX,
  type ConsentPurposeDefinition,
} from './consent-purposes.js';
import { ConsentService } from './consent.service.js';

/** The state shown for one purpose; derived from ConsentService.checkConsent. */
export type ConsentCentreState =
  | 'GRANTED'
  | 'NOT_GRANTED'
  | 'WITHDRAWN'
  | 'RECONSENT_REQUIRED'
  | 'EXPIRED'
  | 'NO_ACTIVE_POLICY'
  | 'NOT_YET_AVAILABLE';

const PLACEHOLDER_NOTICE =
  'This policy text is a placeholder and has NOT been legally reviewed. It is not production consent text.';

const LEGACY_NOTICE =
  'Recorded before FEMME stored the policy text shown to you. It is kept for your history only, is not evidence of consent to any text, and does not grant any permission.';

/**
 * Consent centre (CON-004, IDN-015, M1.3). For every registered purpose:
 * description, current policy text and version (with its legal-review
 * state), her current decision, full history, what she can do next, and
 * which features are unavailable without permission.
 *
 * The state comes from ConsentService.checkConsent, the same function
 * AccessControlService uses to enforce consent, so what the centre shows and
 * what the server enforces cannot disagree. Only her own decisions are read.
 */
@Injectable()
export class ConsentCentreService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly consentService: ConsentService,
    private readonly config: ConfigService,
  ) {}

  async getCentre(userId: string) {
    const decisions = await this.prisma.healthConsent.findMany({
      where: { userId },
      select: {
        id: true,
        type: true,
        purposeKey: true,
        status: true,
        grantedAt: true,
        withdrawnAt: true,
        expiresAt: true,
        createdAt: true,
        policyId: true,
        policyVersion: true,
        policyContentSha256: true,
        legacyBackfill: true,
        policy: { select: { title: true, reviewStatus: true, isLegacy: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });

    const purposes = [];

    for (const purpose of CONSENT_PURPOSE_LIST) {
      const history = decisions.filter(
        (decision) =>
          decision.type === purpose.consentType &&
          decision.purposeKey === purpose.key &&
          !decision.policy.isLegacy,
      );

      purposes.push(await this.describePurpose(userId, purpose, history));
    }

    const legacyDecisions = decisions
      .filter(
        (decision) =>
          decision.policy.isLegacy || decision.purposeKey.startsWith(LEGACY_PURPOSE_PREFIX),
      )
      .map((decision) => ({ ...this.historyEntry(decision), notice: LEGACY_NOTICE }));

    return { purposes, legacyDecisions };
  }

  private async describePurpose(
    userId: string,
    purpose: ConsentPurposeDefinition,
    history: Array<Parameters<ConsentCentreService['historyEntry']>[0]>,
  ) {
    const now = new Date();
    const nodeEnv = this.config.get<string>('NODE_ENV') ?? process.env.NODE_ENV;

    const policy = await this.prisma.consentPolicy.findFirst({
      where: {
        type: purpose.consentType,
        purposeKey: purpose.key,
        status: ConsentPolicyStatus.ACTIVE,
        isLegacy: false,
        effectiveAt: { lte: now },
        OR: [{ retiredAt: null }, { retiredAt: { gt: now } }],
        ...reviewedPolicyFilter(nodeEnv),
      },
      orderBy: { effectiveAt: 'desc' },
      select: {
        id: true,
        version: true,
        title: true,
        summary: true,
        policyText: true,
        effectiveAt: true,
        reviewStatus: true,
        contentSha256: true,
      },
    });

    const check = await this.consentService.checkConsent(userId, purpose.consentType, purpose.key);
    const state = this.stateOf(purpose, check);
    const latest = history[0];

    const unavailableFeatures =
      purpose.gatesAccess && !check.authorized ? purpose.features.map((feature) => ({ ...feature })) : [];

    return {
      key: purpose.key,
      consentType: purpose.consentType,
      lifecycle: purpose.lifecycle,
      title: purpose.title,
      description: purpose.description,
      gatesAccess: purpose.gatesAccess,
      accessNote: purpose.accessNote ?? null,
      withdrawalNote: purpose.withdrawalNote ?? null,
      features: purpose.features.map((feature) => ({ ...feature })),
      policy: policy
        ? {
            ...policy,
            legallyReviewed: policy.reviewStatus === 'LEGALLY_REVIEWED',
            notice: policy.reviewStatus === 'LEGALLY_REVIEWED' ? null : PLACEHOLDER_NOTICE,
          }
        : null,
      decision: {
        state,
        authorised: check.authorized,
        reason: check.reason,
        currentDecisionId: latest?.id ?? null,
      },
      availability: {
        restrictsFeatures: purpose.gatesAccess,
        unavailableFeatures,
      },
      actions: {
        canGrant: policy !== null && !check.authorized,
        grantPolicyId: policy !== null && !check.authorized ? policy.id : null,
        canWithdraw: latest?.status === ConsentStatus.GRANTED,
        withdrawDecisionId: latest?.status === ConsentStatus.GRANTED ? latest.id : null,
      },
      history: history.map((decision) => this.historyEntry(decision)),
    };
  }

  private stateOf(
    purpose: ConsentPurposeDefinition,
    check: Awaited<ReturnType<ConsentService['checkConsent']>>,
  ): ConsentCentreState {
    if (check.authorized) {
      return 'GRANTED';
    }

    switch (check.reason) {
      case 'NO_ACTIVE_POLICY':
        return purpose.lifecycle === 'PLANNED' ? 'NOT_YET_AVAILABLE' : 'NO_ACTIVE_POLICY';
      case 'NO_CONSENT_DECISION':
        return 'NOT_GRANTED';
      case 'CONSENT_NOT_GRANTED':
        return 'WITHDRAWN';
      case 'RECONSENT_REQUIRED':
        return 'RECONSENT_REQUIRED';
      case 'CONSENT_EXPIRED':
        return 'EXPIRED';
    }
  }

  private historyEntry(decision: {
    id: string;
    status: ConsentStatus;
    grantedAt: Date | null;
    withdrawnAt: Date | null;
    expiresAt: Date | null;
    createdAt: Date;
    policyId: string;
    policyVersion: string;
    policyContentSha256: string | null;
    legacyBackfill: unknown;
    purposeKey: string;
    policy: { title: string; reviewStatus: string; isLegacy: boolean };
  }) {
    return {
      id: decision.id,
      purposeKey: decision.purposeKey,
      status: decision.status,
      decidedAt: decision.createdAt,
      grantedAt: decision.grantedAt,
      withdrawnAt: decision.withdrawnAt,
      expiresAt: decision.expiresAt,
      policyId: decision.policyId,
      policyVersion: decision.policyVersion,
      policyTitle: decision.policy.title,
      policyLegallyReviewed: decision.policy.reviewStatus === 'LEGALLY_REVIEWED',
      policyContentSha256: decision.policyContentSha256,
      legacy: decision.legacyBackfill !== null || decision.policy.isLegacy,
    };
  }
}
