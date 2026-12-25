import { describe, expect, it } from 'vitest';

import {
  adminContextMetadata,
  placeholderPoliciesAllowed,
  reviewedPolicyFilter,
  servesOnlyReviewedPolicies,
} from '../consent-policy-governance.js';

describe('consent policy governance rules (ADR-033)', () => {
  it('allows placeholder activation only when NODE_ENV is explicitly development or test', () => {
    expect(placeholderPoliciesAllowed('development')).toBe(true);
    expect(placeholderPoliciesAllowed('test')).toBe(true);

    for (const value of ['production', 'staging', 'Development', 'dev', '', undefined]) {
      expect(placeholderPoliciesAllowed(value)).toBe(false);
    }
  });

  it('serves only legally reviewed policies in production', () => {
    expect(servesOnlyReviewedPolicies('production')).toBe(true);
    expect(reviewedPolicyFilter('production')).toEqual({ reviewStatus: 'LEGALLY_REVIEWED' });
    expect(reviewedPolicyFilter('test')).toEqual({});
  });

  it('records who acted, where and why', () => {
    expect(
      adminContextMetadata({
        channel: 'cli',
        operator: 'ops.lead',
        osUser: 'deploy',
        host: 'admin-host',
        reason: 'Initial policy bootstrap',
        environment: 'test',
      }),
    ).toEqual({
      channel: 'cli',
      operator: 'ops.lead',
      osUser: 'deploy',
      host: 'admin-host',
      reason: 'Initial policy bootstrap',
      environment: 'test',
    });
    expect(adminContextMetadata(undefined)).toEqual({});
  });
});
