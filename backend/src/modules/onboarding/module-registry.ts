import type { PermissionScope } from '../access-control/constants/permission-scopes.js';
import type { ConsentPurposeKey } from '../consent/consent-purposes.js';

/**
 * Module registry v1 (M1.6, plan §3.1, decisions D2 and D3).
 *
 * A module is what she can switch on or off in her experience. This registry
 * holds selection and availability only. The condition module framework
 * (M10.2) and life stages (M12.1) extend it; they do not replace it.
 *
 * Disabling a module is experience-only (D5): it never deletes or hides
 * records, changes consent or sharing, or blocks the record APIs.
 * Enabling one never grants consent: `consentPurposes` are reported to her
 * with their current state.
 */
export const MODULE_REGISTRY_VERSION = 'v2';

export type ModuleAvailability = 'AVAILABLE' | 'PLANNED';

export interface ModuleDefinition {
  key: string;
  title: string;
  availability: ModuleAvailability;
  /** For a PLANNED module: the milestone that will deliver it. */
  plannedMilestone?: string;
  /** Health-record tables (record registry, ADR-042) the module presents. */
  recordTables: readonly string[];
  /** Permission scopes of those records (for reference; never granted here). */
  scopes: readonly PermissionScope[];
  /** Consent purposes some of its features need; reported, never granted. */
  consentPurposes: readonly ConsentPurposeKey[];
  /** Part of the cold-start default (D3: records, profile, documents). */
  defaultEnabled: boolean;
}

export const MODULES = {
  profile: {
    key: 'profile',
    title: 'My profile',
    availability: 'AVAILABLE',
    recordTables: ['HealthProfile', 'ReproductiveHistory', 'Pregnancy', 'ContraceptionPeriod', 'Allergy', 'FamilyHistoryEntry', 'LifestyleProfile', 'HealthGoal', 'ProfileSectionAssertion'],
    scopes: ['PROFILE', 'PREGNANCY', 'ALLERGIES', 'FAMILY_HISTORY', 'LIFESTYLE'],
    consentPurposes: [],
    defaultEnabled: true,
  },
  'health-records': {
    key: 'health-records',
    title: 'My health records',
    availability: 'AVAILABLE',
    recordTables: ['MedicalCondition', 'HealthEvent', 'SymptomEntry', 'Medication', 'MedicationSchedule', 'MedicationDoseLog', 'MedicationReaction', 'Measurement', 'LaboratoryResult'],
    scopes: ['CONDITIONS', 'HEALTH_TIMELINE', 'SYMPTOMS', 'MEDICATIONS', 'MEASUREMENTS', 'LAB_RESULTS'],
    consentPurposes: [],
    defaultEnabled: true,
  },
  documents: {
    key: 'documents',
    title: 'My documents',
    availability: 'AVAILABLE',
    recordTables: ['MedicalDocument'],
    scopes: ['MEDICAL_DOCUMENTS'],
    consentPurposes: ['DOCUMENT_REVIEW'],
    defaultEnabled: true,
  },
  'cycle-tracking': {
    key: 'cycle-tracking',
    title: 'Cycle tracking',
    availability: 'AVAILABLE',
    recordTables: ['CycleRecord', 'ReproductiveObservation', 'CyclePrediction'],
    scopes: ['REPRODUCTIVE_HEALTH'],
    consentPurposes: ['CYCLE_PREDICTION'],
    defaultEnabled: false,
  },
  'pregnancy-journey': { key: 'pregnancy-journey', title: 'Pregnancy journey', availability: 'PLANNED', plannedMilestone: 'M12.2', recordTables: [], scopes: [], consentPurposes: [], defaultEnabled: false },
  fertility: { key: 'fertility', title: 'Fertility', availability: 'PLANNED', plannedMilestone: 'M7.5', recordTables: [], scopes: [], consentPurposes: [], defaultEnabled: false },
  pcos: { key: 'pcos', title: 'PCOS', availability: 'PLANNED', plannedMilestone: 'M10.4', recordTables: [], scopes: [], consentPurposes: [], defaultEnabled: false },
  migraine: { key: 'migraine', title: 'Migraine', availability: 'PLANNED', plannedMilestone: 'M10.3', recordTables: [], scopes: [], consentPurposes: [], defaultEnabled: false },
  thyroid: { key: 'thyroid', title: 'Thyroid condition', availability: 'PLANNED', plannedMilestone: 'M10.5', recordTables: [], scopes: [], consentPurposes: [], defaultEnabled: false },
  endometriosis: { key: 'endometriosis', title: 'Endometriosis', availability: 'PLANNED', plannedMilestone: 'M10.6', recordTables: [], scopes: [], consentPurposes: [], defaultEnabled: false },
  adenomyosis: { key: 'adenomyosis', title: 'Adenomyosis', availability: 'PLANNED', plannedMilestone: 'M10.7', recordTables: [], scopes: [], consentPurposes: [], defaultEnabled: false },
  pmdd: { key: 'pmdd', title: 'PMDD', availability: 'PLANNED', plannedMilestone: 'M10.8', recordTables: [], scopes: [], consentPurposes: [], defaultEnabled: false },
  menopause: { key: 'menopause', title: 'Menopause', availability: 'PLANNED', plannedMilestone: 'M10.9', recordTables: [], scopes: [], consentPurposes: [], defaultEnabled: false },
} as const satisfies Record<string, ModuleDefinition>;

export type ModuleKey = keyof typeof MODULES;
/** Registry order is the display order. */
export const MODULE_LIST: readonly ModuleDefinition[] = Object.values(MODULES);

export function isModuleKey(value: unknown): value is ModuleKey {
  return typeof value === 'string' && Object.hasOwn(MODULES, value);
}
