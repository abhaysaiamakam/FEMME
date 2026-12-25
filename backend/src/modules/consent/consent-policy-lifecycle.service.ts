
import {
  ConflictException,
  ForbiddenException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  AuditAction,
  ConsentPolicyReviewStatus,
  ConsentPolicyStatus,
} from '../../generated/prisma/client.js';
import {
  adminContextMetadata,
  placeholderPoliciesAllowed,
  type PolicyAdminContext,
} from './consent-policy-governance.js';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { lockConsentPolicyKey } from './consent-locks.js';

@Injectable()
export class ConsentPolicyLifecycleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly config?: ConfigService,
  ) {}

  private nodeEnv(): string | undefined {
    return this.config?.get<string>('NODE_ENV') ?? process.env.NODE_ENV;
  }

  /**
   * Activates a draft policy.
   *
   * Any previously active version for the same type and
   * purpose is retired atomically.
   *
   * Safeguards that hold for every caller (ADR-033, ADR-035):
   * - legacy relationship records are never activated;
   * - placeholder (NOT LEGALLY REVIEWED) text is activated only when
   *   NODE_ENV is development or test.
   */
  async activatePolicy(
    policyId: string,
    actorId: string | null = null,
    context?: PolicyAdminContext,
  ) {
    return this.prisma.$transaction(async (tx) => {
      // Identify the policy lock key.
      const candidate = await tx.consentPolicy.findUnique({
        where: { id: policyId },
        select: {
          id: true,
          type: true,
          purposeKey: true,
        },
      });

      if (!candidate) {
        throw new NotFoundException(
          'Consent policy not found',
        );
      }

      // Acquire the shared policy lock.
      await lockConsentPolicyKey(
        tx,
        candidate.type,
        candidate.purposeKey,
      );

      // Re-read after obtaining the lock.
      const policy = await tx.consentPolicy.findUnique({
        where: { id: policyId },
      });

      if (!policy) {
        throw new NotFoundException(
          'Consent policy not found',
        );
      }

      // Policy identity must not change while this operation
      // is acquiring its lock.
      if (
        policy.type !== candidate.type ||
        policy.purposeKey !== candidate.purposeKey
      ) {
        throw new ConflictException(
          'Consent policy identity changed during activation',
        );
      }

      if (policy.isLegacy) {
        throw new ConflictException(
          'A legacy consent record is not a policy and cannot be activated',
        );
      }

      if (policy.status === ConsentPolicyStatus.RETIRED) {
        throw new ConflictException(
          'A retired consent policy cannot be reactivated',
        );
      }

      if (
        policy.reviewStatus !== ConsentPolicyReviewStatus.LEGALLY_REVIEWED &&
        !placeholderPoliciesAllowed(this.nodeEnv())
      ) {
        throw new ForbiddenException({
          statusCode: HttpStatus.FORBIDDEN,
          error: 'PLACEHOLDER_POLICY_ACTIVATION_BLOCKED',
          message:
            'This policy text has not been legally reviewed. Only reviewed and approved policy text can be activated outside development and test.',
        });
      }

      const now = new Date();

      // Locate other active versions of the same policy purpose.
      const previousPolicies = await tx.consentPolicy.findMany({
        where: {
          type: policy.type,
          purposeKey: policy.purposeKey,
          status: ConsentPolicyStatus.ACTIVE,
          id: { not: policy.id },
        },
      });

      // Repeated activation is idempotent when the policy
      // is already current and there are no conflicting versions.
      if (
        policy.status === ConsentPolicyStatus.ACTIVE &&
        policy.effectiveAt !== null &&
        policy.effectiveAt <= now &&
        (policy.retiredAt === null || policy.retiredAt > now) &&
        previousPolicies.length === 0
      ) {
        return policy;
      }

      // Retire existing active versions in this transaction.
      for (const previous of previousPolicies) {
        await tx.consentPolicy.update({
          where: { id: previous.id },
          data: {
            status: ConsentPolicyStatus.RETIRED,
            retiredAt: now,
          },
        });

        await this.auditService.record(
          {
            subjectId: null,
            actorId,
            staffActorId: context?.staffId ?? null,
            action: AuditAction.UPDATE,
            resourceType: 'CONSENT_POLICY',
            resourceId: previous.id,
            metadata: {
              decision: 'RETIRED_BY_POLICY_ACTIVATION',
              purposeKey: policy.purposeKey,
              version: previous.version,
              replacementPolicyId: policy.id,
              ...adminContextMetadata(context),
            },
          },
          tx,
        );
      }

      const activated = await tx.consentPolicy.update({
        where: { id: policy.id },
        data: {
          status: ConsentPolicyStatus.ACTIVE,
          effectiveAt: now,
          retiredAt: null,
        },
      });

      await this.auditService.record(
        {
          subjectId: null,
          actorId,
          staffActorId: context?.staffId ?? null,
          action: AuditAction.UPDATE,
          resourceType: 'CONSENT_POLICY',
          resourceId: activated.id,
          metadata: {
            decision: 'ACTIVATED',
            consentType: activated.type,
            purposeKey: activated.purposeKey,
            version: activated.version,
            reviewStatus: activated.reviewStatus,
            contentSha256: activated.contentSha256,
            ...adminContextMetadata(context),
          },
        },
        tx,
      );

      return activated;
    });
  }

  /**
   * Retires a policy.
   *
   * Repeated retirement is idempotent and does not produce
   * duplicate audit events.
   */
  async retirePolicy(
    policyId: string,
    actorId: string | null = null,
    context?: PolicyAdminContext,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const candidate = await tx.consentPolicy.findUnique({
        where: { id: policyId },
        select: {
          id: true,
          type: true,
          purposeKey: true,
        },
      });

      if (!candidate) {
        throw new NotFoundException(
          'Consent policy not found',
        );
      }

      await lockConsentPolicyKey(
        tx,
        candidate.type,
        candidate.purposeKey,
      );

      const current = await tx.consentPolicy.findUnique({
        where: { id: policyId },
      });

      if (!current) {
        throw new NotFoundException(
          'Consent policy not found',
        );
      }

      if (
        current.type !== candidate.type ||
        current.purposeKey !== candidate.purposeKey
      ) {
        throw new ConflictException(
          'Consent policy identity changed during retirement',
        );
      }

      if (current.status === ConsentPolicyStatus.RETIRED) {
        if (current.retiredAt === null) {
          throw new ConflictException(
            'Retired consent policy is missing its retirement timestamp',
          );
        }

        return current;
      }

      const now = new Date();

      const retired = await tx.consentPolicy.update({
        where: { id: current.id },
        data: {
          status: ConsentPolicyStatus.RETIRED,
          retiredAt: now,
        },
      });

      await this.auditService.record(
        {
          subjectId: null,
          actorId,
          staffActorId: context?.staffId ?? null,
          action: AuditAction.UPDATE,
          resourceType: 'CONSENT_POLICY',
          resourceId: retired.id,
          metadata: {
            decision: 'RETIRED',
            previousStatus: current.status,
            consentType: current.type,
            purposeKey: current.purposeKey,
            version: current.version,
            ...adminContextMetadata(context),
          },
        },
        tx,
      );

      return retired;
    });
  }
}
