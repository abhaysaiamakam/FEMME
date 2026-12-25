import { StaffRole } from '../../generated/prisma/client.js';

/**
 * Staff permission registry (M1.4, ADR-037). Deny by default: a staff route
 * must declare exactly which permission it needs, and a role has only the
 * permissions listed here. No permission reads health records; staff reach
 * a patient's records only through a break-glass grant evaluated by
 * AccessControlService.authorizeBreakGlass (ADR-038).
 */
export const STAFF_PERMISSIONS = {
  STAFF_MANAGE: 'Invite staff, assign and revoke roles, disable staff accounts',
  CONSENT_POLICY_ADMIN: 'Import, activate and retire consent policies',
  ACCOUNT_SUPPORT_READ: 'Look up a patient account summary (no health data)',
  ACCOUNT_SUPPORT_ACT: 'Suspend or reactivate an account, lock it down, revoke its sessions',
  AUDIT_SEARCH: 'Search audit events',
  AUDIT_VIEW_NETWORK: 'See IP addresses and user agents in audit events',
  BREAK_GLASS_REQUEST: 'Request ordinary (approved) access to a patient\'s records',
  BREAK_GLASS_EMERGENCY: 'Start emergency access to a patient\'s records without prior approval',
  BREAK_GLASS_APPROVE: 'Approve or reject another staff member\'s access request',
  BREAK_GLASS_REVOKE: 'Revoke any staff access grant',
  BREAK_GLASS_REVIEW: 'Review completed staff access grants',
  ACCESS_REVIEW_RECORD: 'Record a periodic staff access review',
  GOVERNANCE_EVIDENCE_MANAGE: 'Register, assess, reassess and retire evidence sources',
  GOVERNANCE_CONTENT_DRAFT: 'Create governed content items and draft or edit their versions',
  GOVERNANCE_CONTENT_READ: 'Read evidence sources and governed content drafts',
  GOVERNANCE_CONTENT_REVIEW: 'Approve, send back or comment on content versions (clinical reviewers only)',
  GOVERNANCE_CONTENT_PUBLISH: 'Publish or retire approved content versions (clinical reviewers only)',
  GOVERNANCE_REVIEW_RECORD: 'Record the periodic governance review',
  GOVERNANCE_RULE_DRAFT: 'Create rule definitions and draft, edit or submit rule versions',
  GOVERNANCE_RULE_REVIEW: 'Approve, send back or retire rule versions (clinical reviewers only)',
  GOVERNANCE_RULE_READ: 'Read rule definitions, versions and their usage',
  INTELLIGENCE_MONITOR: 'Read aggregate intelligence monitoring: counts and ages of findings and queues, never patient data',
  DATA_RIGHTS_MONITOR: 'Read the state of export and deletion jobs and of retention purges, never their contents',
  DATA_RIGHTS_HOLD: 'Place and release a legal hold on an account',
} as const;

export type StaffPermission = keyof typeof STAFF_PERMISSIONS;

/**
 * Deliberate role mapping. Administrators manage staff and policies but get
 * no audit, support or record access by being administrators; support gets
 * account actions only. Clinical reviewers manage evidence and draft content
 * (M3.1, D5); administrators may read it. Moderation and verification roles
 * have nothing until their workflows exist.
 */
export const ROLE_PERMISSIONS: Record<StaffRole, readonly StaffPermission[]> = {
  ADMIN: ['STAFF_MANAGE', 'CONSENT_POLICY_ADMIN', 'GOVERNANCE_CONTENT_READ', 'GOVERNANCE_REVIEW_RECORD', 'GOVERNANCE_RULE_READ', 'INTELLIGENCE_MONITOR', 'DATA_RIGHTS_HOLD'],
  SECURITY: [
    'AUDIT_SEARCH',
    'AUDIT_VIEW_NETWORK',
    'BREAK_GLASS_REQUEST',
    'BREAK_GLASS_EMERGENCY',
    'BREAK_GLASS_APPROVE',
    'BREAK_GLASS_REVOKE',
    'BREAK_GLASS_REVIEW',
    'ACCESS_REVIEW_RECORD',
    'INTELLIGENCE_MONITOR',
    'DATA_RIGHTS_MONITOR',
  ],
  SUPPORT: ['ACCOUNT_SUPPORT_READ', 'ACCOUNT_SUPPORT_ACT', 'DATA_RIGHTS_MONITOR'],
  CLINICAL_REVIEWER: [
    'GOVERNANCE_EVIDENCE_MANAGE',
    'GOVERNANCE_CONTENT_DRAFT',
    'GOVERNANCE_CONTENT_PUBLISH',
    'GOVERNANCE_CONTENT_READ',
    'GOVERNANCE_CONTENT_REVIEW',
    'GOVERNANCE_REVIEW_RECORD',
    'GOVERNANCE_RULE_DRAFT',
    'GOVERNANCE_RULE_REVIEW',
    'GOVERNANCE_RULE_READ',
  ],
  MODERATOR: [],
  VERIFIER: [],
};

export function permissionsFor(roles: Iterable<StaffRole>): Set<StaffPermission> {
  const permissions = new Set<StaffPermission>();

  for (const role of roles) {
    for (const permission of ROLE_PERMISSIONS[role]) {
      permissions.add(permission);
    }
  }

  return permissions;
}

export function isStaffPermission(value: unknown): value is StaffPermission {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(STAFF_PERMISSIONS, value);
}
