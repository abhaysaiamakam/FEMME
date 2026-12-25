import { describe, expect, it } from 'vitest';

import { StaffRole } from '../../../generated/prisma/client.js';
import { ROLE_PERMISSIONS, STAFF_PERMISSIONS, permissionsFor } from '../staff-permissions.js';

describe('staff permission registry (ADR-037)', () => {
  it('maps every role, and only registered permissions', () => {
    expect(Object.keys(ROLE_PERMISSIONS).sort()).toEqual(Object.values(StaffRole).sort());

    for (const permissions of Object.values(ROLE_PERMISSIONS)) {
      for (const permission of permissions) {
        expect(STAFF_PERMISSIONS).toHaveProperty(permission);
      }
    }
  });

  it('gives moderation and verification roles nothing until their workflows exist', () => {
    expect(ROLE_PERMISSIONS.MODERATOR).toEqual([]);
    expect(ROLE_PERMISSIONS.VERIFIER).toEqual([]);
  });

  it('gives clinical reviewers exactly the nine governance permissions and no health-record or staff power (M3.1, D5)', () => {
    expect([...ROLE_PERMISSIONS.CLINICAL_REVIEWER].sort()).toEqual([
      'GOVERNANCE_CONTENT_DRAFT',
      'GOVERNANCE_CONTENT_PUBLISH',
      'GOVERNANCE_CONTENT_READ',
      'GOVERNANCE_CONTENT_REVIEW',
      'GOVERNANCE_EVIDENCE_MANAGE',
      'GOVERNANCE_REVIEW_RECORD',
      'GOVERNANCE_RULE_DRAFT',
      'GOVERNANCE_RULE_READ',
      'GOVERNANCE_RULE_REVIEW',
    ]);
  });

  it('lets only clinical reviewers write governance data; administrators may read it (M3.1, D5)', () => {
    const writers = (Object.keys(ROLE_PERMISSIONS) as StaffRole[]).filter((role) =>
      ROLE_PERMISSIONS[role].some((p) => ['GOVERNANCE_EVIDENCE_MANAGE', 'GOVERNANCE_CONTENT_DRAFT', 'GOVERNANCE_CONTENT_REVIEW', 'GOVERNANCE_CONTENT_PUBLISH', 'GOVERNANCE_RULE_DRAFT', 'GOVERNANCE_RULE_REVIEW'].includes(p)),
    );
    expect(writers).toEqual(['CLINICAL_REVIEWER']);
    const readers = (Object.keys(ROLE_PERMISSIONS) as StaffRole[]).filter((role) => ROLE_PERMISSIONS[role].includes('GOVERNANCE_CONTENT_READ'));
    expect(readers.sort()).toEqual(['ADMIN', 'CLINICAL_REVIEWER']);
    const ruleReaders = (Object.keys(ROLE_PERMISSIONS) as StaffRole[]).filter((role) => ROLE_PERMISSIONS[role].includes('GOVERNANCE_RULE_READ'));
    expect(ruleReaders.sort()).toEqual(['ADMIN', 'CLINICAL_REVIEWER']);
  });

  it('gives administrators no audit, support or break-glass power by being administrators', () => {
    expect([...permissionsFor([StaffRole.ADMIN])].sort()).toEqual(['CONSENT_POLICY_ADMIN', 'DATA_RIGHTS_HOLD', 'GOVERNANCE_CONTENT_READ', 'GOVERNANCE_REVIEW_RECORD', 'GOVERNANCE_RULE_READ', 'INTELLIGENCE_MONITOR', 'STAFF_MANAGE']);
  });

  it('keeps support away from audit, staff management, policies and break-glass', () => {
    expect([...permissionsFor([StaffRole.SUPPORT])].sort()).toEqual(['ACCOUNT_SUPPORT_ACT', 'ACCOUNT_SUPPORT_READ', 'DATA_RIGHTS_MONITOR']);
  });

  it('gives intelligence monitoring to security and administrators only, as aggregates (M7.1, D12)', () => {
    const monitors = (Object.keys(ROLE_PERMISSIONS) as StaffRole[]).filter((role) => ROLE_PERMISSIONS[role].includes('INTELLIGENCE_MONITOR'));
    expect(monitors.sort()).toEqual(['ADMIN', 'SECURITY']);
    expect(STAFF_PERMISSIONS.INTELLIGENCE_MONITOR).toMatch(/aggregate/i);
    expect(STAFF_PERMISSIONS.INTELLIGENCE_MONITOR).toMatch(/never patient data/i);
  });

  it('has no permission that reads health records', () => {
    for (const [name, description] of Object.entries(STAFF_PERMISSIONS)) {
      expect(name).not.toMatch(/HEALTH|MEDICAL|DOCUMENT|RECORDS|RECORD_READ/);
      expect(description).not.toMatch(/health record|medical record|read .*record/i);
    }
  });

  it('unions permissions across roles without duplicates', () => {
    const union = permissionsFor([StaffRole.SUPPORT, StaffRole.SUPPORT, StaffRole.ADMIN]);
    expect(union.size).toBe(10);
  });
});
