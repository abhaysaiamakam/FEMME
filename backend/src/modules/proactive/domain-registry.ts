import type { ToneClass } from './proactive-kinds.js';

/**
 * Where a proactive item may come from (M14.4 D16, PRO-050). One row for every source of signals the engine knows, **built or only
 * promised**, so a later source (behaviour, wearables, environment, dependents) joins by registering a provider on its row and
 * cannot speak before its own consent exists. A conformance test holds every provider to its row.
 *
 * `BUILT`: the records exist and a provider may read them through the service that already guards them.
 * `HOOK`: the row is a contract only; **no provider may emit until the row names a consent purpose** (a hook with `consentPurpose: null`
 * can have no provider at all), and its kinds are limited by the row (a behaviour signal can never carry a health-tagged kind, BEH-034).
 */
export type DomainKey =
  | 'FINDINGS' | 'RECORDS' | 'CYCLE_PREDICTIONS' | 'LIFESTYLE' | 'DOCUMENTS' | 'MEDICATIONS' | 'LIFE_STAGE' | 'GOALS' | 'APPOINTMENTS'
  | 'BEHAVIOUR' | 'WEARABLES' | 'ENVIRONMENT' | 'DEPENDENTS' | 'PREGNANCY_TOOLS';

export interface DomainSpec {
  key: DomainKey;
  status: 'BUILT' | 'HOOK';
  /** The key of a purpose in `CONSENT_PURPOSES` that must be active for this domain, or null when no purpose exists yet. */
  consentPurpose: string | null;
  /** The tones a kind of this domain may have. */
  tones: readonly ToneClass[];
  /** Whether a kind whose wording is about her health observations may come from this domain. */
  healthKindsAllowed: boolean;
  /** Only an association with her own records may be said (an environment signal never speaks alone). */
  associationOnly: boolean;
  /** Data older than this yields no candidate (D16, G12); null when the records carry their own dates. */
  freshnessDays: number | null;
  /** Where its records are read from, for the reader. */
  source: string;
  /** Milestone that completes it, for a hook. */
  arrivesWith?: string;
}

const ALL_TONES: readonly ToneClass[] = ['INFORMATIVE', 'GENTLE_CHECK', 'EDUCATIONAL', 'ROUTINE'];

export const DOMAINS: Readonly<Record<DomainKey, DomainSpec>> = {
  FINDINGS: { key: 'FINDINGS', status: 'BUILT', consentPurpose: 'CROSS_CONDITION_INTELLIGENCE', tones: ['INFORMATIVE'], healthKindsAllowed: true, associationOnly: false, freshnessDays: null, source: 'findings reader (current results only)' },
  RECORDS: { key: 'RECORDS', status: 'BUILT', consentPurpose: 'PERSONAL_HEALTH_MANAGEMENT', tones: ['GENTLE_CHECK', 'ROUTINE'], healthKindsAllowed: true, associationOnly: false, freshnessDays: null, source: 'record services (symptoms, cycles, conditions)' },
  CYCLE_PREDICTIONS: { key: 'CYCLE_PREDICTIONS', status: 'BUILT', consentPurpose: 'CYCLE_PREDICTION', tones: ['INFORMATIVE'], healthKindsAllowed: false, associationOnly: false, freshnessDays: 45, source: 'current cycle predictions (estimates)' },
  LIFESTYLE: { key: 'LIFESTYLE', status: 'BUILT', consentPurpose: 'PERSONAL_HEALTH_MANAGEMENT', tones: ['INFORMATIVE', 'GENTLE_CHECK', 'ROUTINE'], healthKindsAllowed: false, associationOnly: false, freshnessDays: 30, source: 'lifestyle and wellbeing records (summaries; never notes or the journal)' },
  DOCUMENTS: { key: 'DOCUMENTS', status: 'BUILT', consentPurpose: 'DOCUMENT_REVIEW', tones: ['GENTLE_CHECK'], healthKindsAllowed: false, associationOnly: false, freshnessDays: null, source: 'document review state (never a value)' },
  MEDICATIONS: { key: 'MEDICATIONS', status: 'BUILT', consentPurpose: 'PERSONAL_HEALTH_MANAGEMENT', tones: ['GENTLE_CHECK'], healthKindsAllowed: false, associationOnly: false, freshnessDays: null, source: 'medicine list confirmation dates' },
  LIFE_STAGE: { key: 'LIFE_STAGE', status: 'BUILT', consentPurpose: 'PERSONAL_HEALTH_MANAGEMENT', tones: ['EDUCATIONAL'], healthKindsAllowed: false, associationOnly: false, freshnessDays: null, source: 'confirmed life-stage entries' },
  GOALS: { key: 'GOALS', status: 'BUILT', consentPurpose: 'PERSONAL_HEALTH_MANAGEMENT', tones: ['INFORMATIVE'], healthKindsAllowed: false, associationOnly: false, freshnessDays: null, source: 'her own goals' },
  APPOINTMENTS: { key: 'APPOINTMENTS', status: 'BUILT', consentPurpose: 'PERSONAL_HEALTH_MANAGEMENT', tones: ['INFORMATIVE'], healthKindsAllowed: false, associationOnly: false, freshnessDays: null, source: 'appointments she recorded (a health event today; an entity with M9.6)' },
  BEHAVIOUR: { key: 'BEHAVIOUR', status: 'BUILT', consentPurpose: 'BEHAVIOURAL_SIGNALS', tones: ['ROUTINE', 'GENTLE_CHECK'], healthKindsAllowed: false, associationOnly: false, freshnessDays: 14, source: 'behaviour baselines', arrivesWith: 'M17.2' },
  WEARABLES: { key: 'WEARABLES', status: 'HOOK', consentPurpose: 'WEARABLE_DATA', tones: ['INFORMATIVE', 'ROUTINE'], healthKindsAllowed: false, associationOnly: true, freshnessDays: 7, source: 'connected-source observations with provenance', arrivesWith: 'M16.2' },
  ENVIRONMENT: { key: 'ENVIRONMENT', status: 'HOOK', consentPurpose: null, tones: ['INFORMATIVE'], healthKindsAllowed: false, associationOnly: true, freshnessDays: 2, source: 'region-level environment records', arrivesWith: 'M17.4' },
  DEPENDENTS: { key: 'DEPENDENTS', status: 'HOOK', consentPurpose: null, tones: ['GENTLE_CHECK'], healthKindsAllowed: false, associationOnly: false, freshnessDays: null, source: 'dependent records under a guardian', arrivesWith: 'M12.6' },
  PREGNANCY_TOOLS: { key: 'PREGNANCY_TOOLS', status: 'HOOK', consentPurpose: null, tones: ALL_TONES, healthKindsAllowed: false, associationOnly: false, freshnessDays: null, source: 'maternal tracking and pregnancy tools', arrivesWith: 'M12.3' },
};

export const DOMAIN_KEYS = Object.keys(DOMAINS) as DomainKey[];
export const isDomainKey = (value: string): value is DomainKey => value in DOMAINS;
