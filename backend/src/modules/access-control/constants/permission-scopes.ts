export const PERMISSION_SCOPES = {
  PROFILE: {
    key: 'PROFILE',
    description: 'Personal identity and health profile information.',
  },
  REPRODUCTIVE_HEALTH: {
    key: 'REPRODUCTIVE_HEALTH',
    description: 'Menstrual cycles, reproductive history and fertility records.',
  },
  CONDITIONS: {
    key: 'CONDITIONS',
    description: 'Medical conditions, diagnoses and condition history.',
  },
  SYMPTOMS: {
    key: 'SYMPTOMS',
    description: 'Symptoms, severity, duration and associated factors.',
  },
  MEDICATIONS: {
    key: 'MEDICATIONS',
    description: 'Medication history, dosage and treatment records.',
  },
    MEASUREMENTS: {
    key: 'MEASUREMENTS',
    description:
      'Weight, height, blood pressure, temperature, glucose, heart rate and other personal health measurements.',
  },
  
  LAB_RESULTS: {
    key: 'LAB_RESULTS',
    description: 'Laboratory results, biomarkers and reference ranges.',
  },
  MEDICAL_DOCUMENTS: {
    key: 'MEDICAL_DOCUMENTS',
    description: 'Uploaded medical documents and their structured records.',
  },
  PREGNANCY: {
    key: 'PREGNANCY',
    description: 'Pregnancy, maternal health and postpartum records.',
  },
  HEALTH_TIMELINE: {
    key: 'HEALTH_TIMELINE',
    description: 'Longitudinal health events and historical records.',
  },
  INTELLIGENCE_INSIGHTS: {
    key: 'INTELLIGENCE_INSIGHTS',
    description: 'Personalized and cross-condition health intelligence insights.',
  },
  // M1.5 (ADR-047): per-domain scopes so that sharing one never exposes the others.
  ALLERGIES: {
    key: 'ALLERGIES',
    description: 'Allergies and intolerances, their reactions and assessments.',
  },
  FAMILY_HISTORY: {
    key: 'FAMILY_HISTORY',
    description: 'Health conditions of relatives (family medical history).',
  },
  LIFESTYLE: {
    key: 'LIFESTYLE',
    description: 'Activity, diet, sleep, smoking, alcohol and occupational stress.',
  },
  // M10.1 (D5): separate from LIFESTYLE so that sharing diet or sleep never shares mood. The private journal has no scope.
  WELLBEING: {
    key: 'WELLBEING',
    description: 'Mood, energy, fatigue and stress she records.',
  },
} as const;

export type PermissionScope = keyof typeof PERMISSION_SCOPES;

export const PERMISSION_SCOPE_VALUES = Object.keys(
  PERMISSION_SCOPES,
) as PermissionScope[];

export function isPermissionScope(
  value: unknown,
): value is PermissionScope {
  return (
    typeof value === 'string' &&
    Object.prototype.hasOwnProperty.call(PERMISSION_SCOPES, value)
  );
}

export function arePermissionScopes(
  values: unknown,
): values is PermissionScope[] {
  return (
    Array.isArray(values) &&
    values.length > 0 &&
    new Set(values).size === values.length &&
    values.every(isPermissionScope)
  );
}

export function getPermissionScopeDescription(
  scope: PermissionScope,
): string {
  return PERMISSION_SCOPES[scope].description;
}
/**
 * The scopes an authorisation request requires (ADR-047): either one
 * `requiredScope` or a non-empty, duplicate-free `requiredScopes` list in
 * which **every** scope must be granted. Returns null for an invalid
 * request (both or neither form, empty, duplicate or unknown scopes).
 */
export function requiredScopesOf(request: {
  requiredScope?: unknown;
  requiredScopes?: unknown;
}): PermissionScope[] | null {
  const hasSingle = request.requiredScope !== undefined;
  const hasList = request.requiredScopes !== undefined;

  if (hasSingle === hasList) {
    return null;
  }

  if (hasSingle) {
    return isPermissionScope(request.requiredScope) ? [request.requiredScope] : null;
  }

  return arePermissionScopes(request.requiredScopes) ? [...request.requiredScopes] : null;
}
