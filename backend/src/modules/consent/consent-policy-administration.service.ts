import {
  BadRequestException,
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
  Prisma,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ConsentPolicyLifecycleService } from './consent-policy-lifecycle.service.js';
import {
  adminContextMetadata,
  placeholderPoliciesAllowed,
  type PolicyAdminContext,
} from './consent-policy-governance.js';
import {
  CONSENT_PURPOSE_LIST,
  LEGACY_PURPOSE_PREFIX,
  NOT_LEGALLY_REVIEWED_MARKER,
  PLACEHOLDER_POLICY_VERSION,
  findConsentPurpose,
} from './consent-purposes.js';

const OPERATOR_PATTERN = /^[A-Za-z0-9._@+-]{3,100}$/;
const VERSION_PATTERN = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,29}$/;

export interface ReviewedPolicyInput {
  purposeKey: string;
  version: string;
  title: string;
  summary: string;
  policyText: string;
  approvedBy: string;
  reviewReference: string;
}

export interface BootstrapResult {
  activated: Array<{ purposeKey: string; policyId: string; version: string }>;
  alreadyActive: Array<{ purposeKey: string; policyId: string; version: string }>;
}

/**
 * Interim consent-policy administration (M1.3, ADR-034) behind the
 * `consent:admin` CLI, until staff roles and an admin API exist (M1.4).
 *
 * Every command needs an allow-listed operator (CONSENT_ADMIN_OPERATORS) and
 * a reason; allowed and refused attempts are both audited with the operator,
 * OS user, host and environment, so no administrative action is anonymous.
 * Registry rules live here (PLANNED purposes are never activated); the
 * universal safeguards (placeholder text, legacy records) are enforced again
 * by ConsentPolicyLifecycleService for every caller.
 */
@Injectable()
export class ConsentPolicyAdministrationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly lifecycle: ConsentPolicyLifecycleService,
    private readonly config: ConfigService,
  ) {}

  nodeEnv(): string | undefined {
    return this.config.get<string>('NODE_ENV') ?? process.env.NODE_ENV;
  }

  /** Refuses (and audits the refusal) unless the operator is allow-listed. */
  async authorizeOperator(context: PolicyAdminContext, command: string): Promise<void> {
    const allowed = (this.config.get<string>('CONSENT_ADMIN_OPERATORS') ?? '')
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0);

    const valid =
      OPERATOR_PATTERN.test(context.operator) &&
      context.reason.trim().length >= 10 &&
      allowed.includes(context.operator);

    if (valid) {
      return;
    }

    await this.auditService.record({
      subjectId: null,
      actorId: null,
      action: AuditAction.ACCESS_DENIED,
      resourceType: 'CONSENT_POLICY_ADMINISTRATION',
      metadata: {
        decision: 'DENIED',
        command,
        reason: allowed.length === 0 ? 'NO_OPERATORS_CONFIGURED' : 'OPERATOR_NOT_AUTHORISED_OR_REASON_MISSING',
        ...adminContextMetadata({ ...context, operator: context.operator.slice(0, 100) }),
      },
    });

    throw new ForbiddenException({
      statusCode: HttpStatus.FORBIDDEN,
      error: 'CONSENT_ADMIN_NOT_AUTHORISED',
      message:
        'The operator is not listed in CONSENT_ADMIN_OPERATORS, or no reason (at least 10 characters) was given.',
    });
  }

  /** One audit row per executed administrative command, with its outcome. */
  async recordCommand(
    context: PolicyAdminContext,
    command: string,
    outcome: 'SUCCEEDED' | 'FAILED',
    details: Prisma.InputJsonObject,
  ): Promise<void> {
    await this.auditService.record({
      subjectId: null,
      actorId: null,
      staffActorId: context.staffId ?? null,
      action: AuditAction.UPDATE,
      resourceType: 'CONSENT_POLICY_ADMINISTRATION',
      metadata: {
        decision: outcome,
        command,
        details,
        ...adminContextMetadata(context),
      },
    });
  }

  async listPolicies() {
    return this.prisma.consentPolicy.findMany({
      select: {
        id: true,
        type: true,
        purposeKey: true,
        version: true,
        status: true,
        reviewStatus: true,
        isLegacy: true,
        effectiveAt: true,
        retiredAt: true,
        contentSha256: true,
      },
      orderBy: [{ purposeKey: 'asc' }, { createdAt: 'asc' }],
    });
  }

  /**
   * Development/test only: activates the seeded placeholder policy of every
   * CURRENT purpose that has no active policy. PLANNED purposes stay DRAFT.
   * Idempotent and safe to run concurrently (per-purpose policy locks).
   */
  async bootstrap(context: PolicyAdminContext): Promise<BootstrapResult> {
    if (!placeholderPoliciesAllowed(this.nodeEnv())) {
      throw new ForbiddenException({
        statusCode: HttpStatus.FORBIDDEN,
        error: 'PLACEHOLDER_POLICY_ACTIVATION_BLOCKED',
        message:
          'Bootstrap activates placeholder policies that are NOT LEGALLY REVIEWED and runs only when NODE_ENV is development or test.',
      });
    }

    const result: BootstrapResult = { activated: [], alreadyActive: [] };
    const now = new Date();

    for (const purpose of CONSENT_PURPOSE_LIST) {
      if (purpose.lifecycle !== 'CURRENT') {
        continue;
      }

      const active = await this.prisma.consentPolicy.findFirst({
        where: {
          type: purpose.consentType,
          purposeKey: purpose.key,
          status: ConsentPolicyStatus.ACTIVE,
          effectiveAt: { lte: now },
          OR: [{ retiredAt: null }, { retiredAt: { gt: now } }],
        },
        orderBy: { effectiveAt: 'desc' },
        select: { id: true, version: true },
      });

      if (active) {
        result.alreadyActive.push({ purposeKey: purpose.key, policyId: active.id, version: active.version });
        continue;
      }

      const placeholder = await this.prisma.consentPolicy.findUnique({
        where: {
          type_purposeKey_version: {
            type: purpose.consentType,
            purposeKey: purpose.key,
            version: PLACEHOLDER_POLICY_VERSION,
          },
        },
        select: { id: true, version: true },
      });

      if (!placeholder) {
        throw new NotFoundException(`Seeded placeholder policy for ${purpose.key} is missing.`);
      }

      const activated = await this.lifecycle.activatePolicy(placeholder.id, null, context);
      result.activated.push({ purposeKey: purpose.key, policyId: activated.id, version: activated.version });
    }

    return result;
  }

  async activate(policyId: string, context: PolicyAdminContext) {
    const policy = await this.prisma.consentPolicy.findUnique({ where: { id: policyId } });

    if (!policy) {
      throw new NotFoundException('Consent policy not found');
    }

    const purpose = findConsentPurpose(policy.type, policy.purposeKey);

    if (!purpose) {
      throw new BadRequestException(
        `${policy.type}/${policy.purposeKey} is not a registered consent purpose.`,
      );
    }

    if (purpose.lifecycle !== 'CURRENT') {
      throw new ConflictException(
        `${purpose.key} is a PLANNED purpose; its policy stays DRAFT until the feature ships and the registry marks it CURRENT.`,
      );
    }

    return this.lifecycle.activatePolicy(policy.id, null, context);
  }

  async retire(policyId: string, context: PolicyAdminContext) {
    return this.lifecycle.retirePolicy(policyId, null, context);
  }

  /**
   * Records legally reviewed policy text as a new DRAFT version, with the
   * approval attestation. Activation is a separate, audited step.
   */
  async importReviewed(input: ReviewedPolicyInput, context: PolicyAdminContext) {
    const purpose = CONSENT_PURPOSE_LIST.find((entry) => entry.key === input.purposeKey);

    if (!purpose || input.purposeKey.startsWith(LEGACY_PURPOSE_PREFIX)) {
      throw new BadRequestException(`${input.purposeKey} is not a registered consent purpose.`);
    }

    const problems: string[] = [];

    if (!VERSION_PATTERN.test(input.version) || input.version === PLACEHOLDER_POLICY_VERSION) {
      problems.push('version must be 1-30 characters of letters, digits, ".", "+" or "-", and not the placeholder version');
    }

    for (const [field, max] of [['title', 150], ['summary', 500], ['policyText', 100_000]] as const) {
      const value = input[field];

      if (typeof value !== 'string' || value.trim().length === 0 || value.length > max) {
        problems.push(`${field} is required (max ${max} characters)`);
      }
    }

    const combined = `${input.title}\n${input.summary}\n${input.policyText}`.toUpperCase();

    if (combined.includes('PLACEHOLDER') || combined.includes(NOT_LEGALLY_REVIEWED_MARKER)) {
      problems.push('reviewed text must not contain placeholder markers');
    }

    if (!OPERATOR_PATTERN.test(input.approvedBy ?? '')) {
      problems.push('approvedBy must identify the approver');
    }

    if (typeof input.reviewReference !== 'string' || input.reviewReference.trim().length < 3) {
      problems.push('reviewReference must reference the legal review record');
    }

    if (problems.length > 0) {
      throw new BadRequestException(problems.join('; '));
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const created = await tx.consentPolicy.create({
          data: {
            type: purpose.consentType,
            purposeKey: purpose.key,
            version: input.version,
            title: input.title,
            summary: input.summary,
            policyText: input.policyText,
            status: ConsentPolicyStatus.DRAFT,
            reviewStatus: ConsentPolicyReviewStatus.LEGALLY_REVIEWED,
            reviewApprovedBy: input.approvedBy,
            reviewApprovedAt: new Date(),
            reviewReference: input.reviewReference.trim(),
          },
        });

        await this.auditService.record(
          {
            subjectId: null,
            actorId: null,
            staffActorId: context.staffId ?? null,
            action: AuditAction.CREATE,
            resourceType: 'CONSENT_POLICY',
            resourceId: created.id,
            metadata: {
              decision: 'REVIEWED_POLICY_IMPORTED',
              consentType: created.type,
              purposeKey: created.purposeKey,
              version: created.version,
              reviewApprovedBy: created.reviewApprovedBy,
              reviewReference: created.reviewReference,
              contentSha256: created.contentSha256,
              ...adminContextMetadata(context),
            },
          },
          tx,
        );

        return created;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException(`Version ${input.version} already exists for ${purpose.key}.`);
      }

      throw error;
    }
  }
}
