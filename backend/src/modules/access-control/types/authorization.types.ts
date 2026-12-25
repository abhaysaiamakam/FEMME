import type { PermissionScope } from '../constants/permission-scopes.js';
import type { AccessPurpose } from '../constants/access-purposes.js';

export type AuthorizationAction =
  | 'READ'
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'EXPORT';

/**
 * Scope requirement (ADR-047): one scope, or a list in which every scope is
 * required (AND). Exactly one form is allowed.
 */
export type ScopeRequirement =
  | { requiredScope: PermissionScope; requiredScopes?: undefined }
  | { requiredScopes: readonly PermissionScope[]; requiredScope?: undefined };

export type AuthorizationRequest = {
  actorId: string;
  ownerId: string;
  resourceType: string;
  resourceId: string;
  action: AuthorizationAction;
  purpose: AccessPurpose;
} & ScopeRequirement;

export type AuthorizationDenialReason =
  | 'INVALID_REQUEST'
  | 'OWNER_NOT_FOUND'
  | 'PERMISSION_NOT_FOUND'
  | 'PERMISSION_NOT_ACTIVE'
  | 'PERMISSION_NOT_ACCEPTED'
  | 'PERMISSION_EXPIRED'
  | 'PERMISSION_REVOKED'
  | 'PERMISSION_SUSPENDED'
  | 'RECOVERY_HOLD'
  | 'PURPOSE_MISMATCH'
  | 'SCOPE_NOT_GRANTED'
  | 'CONSENT_NOT_GRANTED'
  | 'CONSENT_EXPIRED'
  | 'RECONSENT_REQUIRED'
  | 'NO_ACTIVE_POLICY'
  | 'INTERNAL_AUTHORIZATION_ERROR'
  | 'INSUFFICIENT_ACTION_PERMISSION'
  | 'DATA_USE_NOT_PERMITTED';

export type AuthorizationDecision =
  | {
      authorized: true;
      reason: 'RESOURCE_OWNER' | 'SHARED_PERMISSION';
      permissionId?: string;
      consentDecisionId?: string;
    }
  | {
      authorized: false;
      reason: AuthorizationDenialReason;
    };

/** Staff access through a break-glass grant (M1.4, ADR-038). Read-only. */
export type BreakGlassAuthorizationRequest = {
  staffId: string;
  grantId: string;
  ownerId: string;
  resourceType: string;
  resourceId: string;
  action: AuthorizationAction;
} & ScopeRequirement;

export type BreakGlassDenialReason =
  | 'INVALID_REQUEST'
  | 'INSUFFICIENT_ACTION_PERMISSION'
  | 'BREAK_GLASS_GRANT_NOT_FOUND'
  | 'BREAK_GLASS_NOT_GRANTEE'
  | 'BREAK_GLASS_SUBJECT_MISMATCH'
  | 'BREAK_GLASS_NOT_ACTIVE'
  | 'BREAK_GLASS_REVOKED'
  | 'BREAK_GLASS_EXPIRED'
  | 'SCOPE_NOT_GRANTED'
  | 'STAFF_NOT_ACTIVE';

export type BreakGlassDecision =
  | { authorized: true; reason: 'BREAK_GLASS'; grantId: string; grantKind: 'ORDINARY' | 'EMERGENCY' }
  | { authorized: false; reason: BreakGlassDenialReason };

