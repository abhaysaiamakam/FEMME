import { ConsentPolicyReviewStatus } from '../../generated/prisma/client.js';

/**
 * Placeholder (NOT LEGALLY REVIEWED) consent policies may be activated only
 * when NODE_ENV is explicitly `development` or `test` (ADR-033). Any other
 * value, including an unset NODE_ENV, is treated like production.
 */
export function placeholderPoliciesAllowed(nodeEnv: string | undefined): boolean {
  return nodeEnv === 'development' || nodeEnv === 'test';
}

/** Production never serves placeholder policies for grants or checks. */
export function servesOnlyReviewedPolicies(nodeEnv: string | undefined): boolean {
  return nodeEnv === 'production';
}

/** Prisma filter added to active-policy lookups when only reviewed text may be used. */
export function reviewedPolicyFilter(nodeEnv: string | undefined) {
  return servesOnlyReviewedPolicies(nodeEnv)
    ? { reviewStatus: ConsentPolicyReviewStatus.LEGALLY_REVIEWED }
    : {};
}

/**
 * Who performed an administrative policy action. Until M1.4 provides staff
 * accounts this comes from the audited CLI (ADR-034): an allow-listed
 * operator identifier plus the OS user and host it ran on, and a reason.
 */
export interface PolicyAdminContext {
  /** `cli` (ADR-034, emergency use outside development/test) or `staff-api` (ADR-040). */
  channel: 'cli' | 'staff-api';
  /** Set for the staff API: the staff account recorded as the audit actor. */
  staffId?: string;
  operator: string;
  osUser: string;
  host: string;
  reason: string;
  environment: string;
}

export function adminContextMetadata(context: PolicyAdminContext | undefined) {
  return context
    ? {
        channel: context.channel,
        operator: context.operator,
        osUser: context.osUser,
        host: context.host,
        reason: context.reason,
        environment: context.environment,
      }
    : {};
}
