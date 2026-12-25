import type { AccessPurpose } from './access-purposes.js';
import type { PermissionScope } from './permission-scopes.js';

/**
 * Health-data use registry (ADR-050). A scope listed here may be used only
 * for the listed access purposes; every other purpose is denied by
 * AccessControlService (DATA_USE_NOT_PERMITTED), for the owner as well.
 * Scopes not listed follow the ordinary purpose and consent rules.
 *
 * Adding a purpose needs an ADR, a CURRENT gating consent purpose, an
 * allow-listed reader and tests.
 */
export interface DataUsePolicy {
  /** Purposes that may read data in this scope. */
  allowedPurposes: readonly AccessPurpose[];
  /** Uses that are never allowed, whatever the purpose, except those listed in `usesAllowedFor` for one named purpose. */
  forbiddenUses: readonly string[];
  /** A use that is forbidden above but allowed for one named purpose only (H1, ADR-117). Diagnosis and condition changes are never listed here. */
  usesAllowedFor?: Partial<Record<AccessPurpose, readonly string[]>>;
}

export const DATA_USE_POLICY: Partial<Record<PermissionScope, DataUsePolicy>> = {
  LIFESTYLE: {
    // Display to her and an explicit clinical share, and (M14.5 D5, owner-approved 2026-12-20, ADR-112) FEMME AI's own explanations,
    // which also need her separate, default-off LIFESTYLE category consent. Still no intelligence, analytics, research or prediction
    // purpose (default-deny), and findings and diagnostic evidence stay forbidden below.
    allowedPurposes: ['PERSONAL_HEALTH_MANAGEMENT', 'CLINICAL_CARE', 'AI_HEALTH_ASSISTANCE', 'LIFESTYLE_INSIGHTS'],
    forbiddenUses: [
      'DIAGNOSTIC_EVIDENCE',
      'CONDITION_CREATION',
      'CONDITION_CHANGE',
      'FINDING_GENERATION',
    ],
    // H1 (ADR-117, owner-approved 2026-12-20): only her separate LIFESTYLE_INSIGHTS choice lets the cross-condition engine read these records to
    // state an association. Diagnostic evidence and condition creation or change stay forbidden for every purpose.
    usesAllowedFor: { LIFESTYLE_INSIGHTS: ['FINDING_GENERATION'] },
  },
  WELLBEING: {
    // The same as LIFESTYLE (M10.1 D5, amended by M14.5 D5 and ADR-112): her own use, an explicit clinical share, and FEMME AI under her LIFESTYLE category consent.
    allowedPurposes: ['PERSONAL_HEALTH_MANAGEMENT', 'CLINICAL_CARE', 'AI_HEALTH_ASSISTANCE', 'LIFESTYLE_INSIGHTS'],
    forbiddenUses: [
      'DIAGNOSTIC_EVIDENCE',
      'CONDITION_CREATION',
      'CONDITION_CHANGE',
      'FINDING_GENERATION',
    ],
    // H1 (ADR-117, owner-approved 2026-12-20): only her separate LIFESTYLE_INSIGHTS choice lets the cross-condition engine read these records to
    // state an association. Diagnostic evidence and condition creation or change stay forbidden for every purpose.
    usesAllowedFor: { LIFESTYLE_INSIGHTS: ['FINDING_GENERATION'] },
  },
};

export function isDataUsePermitted(scopes: readonly PermissionScope[], purpose: AccessPurpose): boolean {
  return scopes.every((scope) => {
    const policy = DATA_USE_POLICY[scope];
    return !policy || policy.allowedPurposes.includes(purpose);
  });
}
