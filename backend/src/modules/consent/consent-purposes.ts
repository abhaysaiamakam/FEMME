import { ConsentType } from '../../generated/prisma/client.js';

/**
 * The one authoritative registry of consent purposes (M1.3, ADR-033).
 *
 * - CURRENT purposes back code that exists today. Their policies are seeded
 *   as DRAFT placeholders and may be activated (placeholders only in
 *   development and test).
 * - PLANNED purposes are registered so that identifiers and policies exist
 *   from the start, but they stay DRAFT: administration refuses to activate
 *   them until the feature ships and this registry marks them CURRENT.
 *
 * `gatesAccess` states accurately whether AccessControlService requires a
 * current consent decision for the purpose (`requiresOwnerConsent`); the
 * access-purpose registry derives its consent fields from this file.
 *
 * Every purpose must have a seeded placeholder policy (migration
 * 20261205130100_consent_policy_governance); the fresh-database e2e test
 * checks the two stay identical.
 */
export type ConsentPurposeLifecycle = 'CURRENT' | 'PLANNED';
export type ConsentFeatureStatus = 'AVAILABLE' | 'NOT_YET_BUILT';

export interface ConsentPurposeDefinition {
  key: string;
  consentType: ConsentType;
  lifecycle: ConsentPurposeLifecycle;
  title: string;
  description: string;
  /** True when processing for this purpose is refused without consent. */
  gatesAccess: boolean;
  /** Plain-language explanation shown when the purpose does not gate access. */
  accessNote?: string;
  /** Features that are unavailable while consent is absent or withdrawn. */
  features: Array<{ name: string; status: ConsentFeatureStatus }>;
  /**
   * What withdrawal does not change, stated plainly (e.g. results already
   * derived stay in her records; their fate is open decision DD-055).
   */
  withdrawalNote?: string;
  /** Requirements that define the purpose. */
  requirements: string[];
}

/** Prefix reserved for TD-12 backfill placeholders; never a real purpose. */
export const LEGACY_PURPOSE_PREFIX = 'LEGACY_';
/** Purpose key given to legacy consent decisions that recorded none. */
export const LEGACY_CONSENT_PURPOSE_KEY = 'LEGACY_UNSPECIFIED';
/** Purpose key given to legacy shares that recorded none. */
export const LEGACY_SHARE_PURPOSE_KEY = 'LEGACY_UNSPECIFIED_PURPOSE';
/** Version of every seeded placeholder policy. */
export const PLACEHOLDER_POLICY_VERSION = '0.1-placeholder';
/** Marker every placeholder title and text carries. */
export const NOT_LEGALLY_REVIEWED_MARKER = 'NOT LEGALLY REVIEWED';

export const CONSENT_PURPOSES = {
  PERSONAL_HEALTH_MANAGEMENT: {
    key: 'PERSONAL_HEALTH_MANAGEMENT',
    consentType: ConsentType.HEALTH_DATA_PROCESSING,
    lifecycle: 'CURRENT',
    title: 'Managing your own health records',
    description: 'Storing your health records and letting you view, add, correct and delete them.',
    gatesAccess: false,
    accessNote:
      'Your own records are always available to you; this decision is recorded but does not restrict your own access.',
    features: [],
    requirements: ['CON-001', 'CON-010'],
  },
  CLINICAL_CARE: {
    key: 'CLINICAL_CARE',
    consentType: ConsentType.THIRD_PARTY_SHARING,
    lifecycle: 'CURRENT',
    title: 'Sharing with people providing your care',
    description: 'Letting a clinician you choose read the records you share with them, for your care.',
    gatesAccess: false,
    accessNote:
      'Each share you create is its own explicit permission; nobody can read your records without one, whatever this decision says.',
    features: [],
    requirements: ['CON-020', 'CON-025'],
  },
  CYCLE_PREDICTION: {
    key: 'CYCLE_PREDICTION',
    consentType: ConsentType.AI_PROCESSING,
    lifecycle: 'CURRENT',
    title: 'Cycle predictions',
    description: 'Calculating personalised period, ovulation and fertile-window estimates from your cycle records.',
    gatesAccess: true,
    features: [{ name: 'Generating cycle and fertile-window predictions', status: 'AVAILABLE' }],
    withdrawalNote:
      'Predictions created before you withdraw stay in your own records and remain visible to you; no new predictions are generated.',
    requirements: ['CON-001', 'REP-039'],
  },
  CYCLE_INSIGHTS: {
    key: 'CYCLE_INSIGHTS',
    consentType: ConsentType.AI_PROCESSING,
    lifecycle: 'CURRENT',
    title: 'Patterns in your cycle history',
    description: 'Noticing patterns in your own cycle records, such as cycles that are often shorter or longer than your usual, or spotting that recurs at a similar point in your cycle.',
    gatesAccess: true,
    features: [{ name: 'Finding recurring patterns in your cycle history', status: 'AVAILABLE' }],
    withdrawalNote:
      'Patterns found before you withdraw stay in your own records and remain visible to you; no new patterns are looked for.',
    requirements: ['CON-001', 'REP-036'],
  },
  // H1 (ADR-117): her own, separate, default-off choice to let FEMME look for links between her sleep, activity and wellbeing records and her other
  // records. It is in addition to the cross-condition consent; without it the cross-condition engine never reads those records.
  LIFESTYLE_INSIGHTS: {
    key: 'LIFESTYLE_INSIGHTS',
    consentType: ConsentType.AI_PROCESSING,
    lifecycle: 'CURRENT',
    title: 'Links between your lifestyle and your health records',
    description: 'Looking for links between your sleep, activity, drink, stress and mood records and your other records, such as headaches or your cycle. These are observations, never diagnoses or causes.',
    gatesAccess: true,
    features: [{ name: 'Finding links between your lifestyle records and your other records', status: 'AVAILABLE' }],
    withdrawalNote:
      'Links found before you withdraw stay in your own records and remain visible to you until they are recalculated; your sleep, activity, drink and wellbeing records are no longer read.',
    requirements: ['CON-001', 'CXI-020'],
  },
  DOCUMENT_REVIEW: {
    key: 'DOCUMENT_REVIEW',
    consentType: ConsentType.DOCUMENT_PROCESSING,
    lifecycle: 'CURRENT',
    title: 'Reading values from your medical documents',
    description: 'Extracting values from documents you upload so you can review and confirm them.',
    gatesAccess: true,
    features: [
      { name: 'Requesting extraction from an uploaded document', status: 'AVAILABLE' },
      { name: 'Processing already-queued extractions', status: 'AVAILABLE' },
    ],
    withdrawalNote:
      'Values already extracted stay in your own records for you to review; no further documents are processed.',
    requirements: ['CON-001', 'CON-002'],
  },
  CONDITION_MENTIONS: {
    key: 'CONDITION_MENTIONS',
    consentType: ConsentType.DOCUMENT_PROCESSING,
    lifecycle: 'CURRENT',
    title: 'Conditions named in your documents',
    description: 'Looking in documents you upload for a condition written there in words, so that FEMME can ask whether to add it.',
    gatesAccess: true,
    features: [{ name: 'Asking you about a condition a document names', status: 'AVAILABLE' }],
    withdrawalNote: 'Conditions you already added stay in your records. Questions you had not answered are no longer shown.',
    requirements: ['CON-001', 'DOC-078'],
  },
  AI_HEALTH_ASSISTANCE: {
    key: 'AI_HEALTH_ASSISTANCE',
    consentType: ConsentType.AI_PROCESSING,
    lifecycle: 'CURRENT',
    title: 'FEMME AI health explanations',
    description: 'Letting FEMME AI use your authorised records to explain your health information.',
    gatesAccess: true,
    features: [{ name: 'FEMME AI assistant', status: 'NOT_YET_BUILT' }],
    requirements: ['CON-005'],
  },
  CROSS_CONDITION_INTELLIGENCE: {
    key: 'CROSS_CONDITION_INTELLIGENCE',
    consentType: ConsentType.AI_PROCESSING,
    lifecycle: 'CURRENT',
    title: 'Connections across your conditions',
    description: 'Analysing approved relationships between your conditions, symptoms and cycle.',
    gatesAccess: true,
    features: [{ name: 'Cross-condition insights', status: 'NOT_YET_BUILT' }],
    requirements: ['CON-005'],
  },
  ANALYTICS: {
    key: 'ANALYTICS',
    consentType: ConsentType.ANALYTICS,
    lifecycle: 'CURRENT',
    title: 'Product analytics',
    description: 'Using your information for approved, privacy-preserving product analytics.',
    gatesAccess: true,
    features: [{ name: 'Inclusion in product analytics', status: 'NOT_YET_BUILT' }],
    requirements: ['CON-001'],
  },
  RESEARCH: {
    key: 'RESEARCH',
    consentType: ConsentType.RESEARCH,
    lifecycle: 'CURRENT',
    title: 'Research',
    description: 'Using your information for a specific, approved research purpose.',
    gatesAccess: true,
    features: [{ name: 'Inclusion in approved research', status: 'NOT_YET_BUILT' }],
    requirements: ['CON-001'],
  },
  AI_MEMORY_RETENTION: {
    key: 'AI_MEMORY_RETENTION',
    consentType: ConsentType.AI_PROCESSING,
    lifecycle: 'CURRENT',
    title: 'FEMME AI memory',
    description: 'Letting FEMME AI remember things you ask it to, such as how you like answers. It never remembers symptoms, doses or results: those stay in your records.',
    gatesAccess: true,
    features: [{ name: 'Remembering what you ask FEMME AI to remember', status: 'AVAILABLE' }],
    withdrawalNote: 'What FEMME AI already remembers stays for you to view, change or delete; it is no longer used.',
    requirements: ['CON-005', 'IDN-016', 'AI-092'],
  },
  AI_VOICE_INPUT: {
    key: 'AI_VOICE_INPUT',
    consentType: ConsentType.AI_PROCESSING,
    lifecycle: 'CURRENT',
    title: 'Talking to FEMME AI',
    description: 'Letting FEMME turn a recording of your voice into text you can check. The recording is deleted as soon as it has been turned into text and is never kept or used by FEMME AI.',
    gatesAccess: true,
    features: [{ name: 'Speaking to FEMME AI', status: 'AVAILABLE' }],
    withdrawalNote: 'Voice stops at once. Text you already confirmed stays in your records.',
    requirements: ['CON-005', 'INP-002', 'AI-035'],
  },
  PERSONALISATION: {
    key: 'PERSONALISATION',
    consentType: ConsentType.ANALYTICS,
    lifecycle: 'CURRENT',
    title: 'Adapting FEMME to how you use it',
    description: 'Letting FEMME count which features and input methods you use each day, so it can suggest shortcuts. Counts only, never what you wrote or any health information, and never used to decide anything about your health.',
    gatesAccess: true,
    features: [{ name: 'Use counts and suggested shortcuts', status: 'AVAILABLE' }],
    withdrawalNote: 'Counting stops at once and you can ask for the counts to be deleted. Choices you made yourself stay.',
    requirements: ['CON-005', 'PAH-010', 'PAH-030'],
  },
  AI_CATEGORY_ACCESS: {
    key: 'AI_CATEGORY_ACCESS',
    consentType: ConsentType.AI_PROCESSING,
    lifecycle: 'CURRENT',
    title: 'Health categories FEMME AI may use',
    description: 'Choosing which categories of your records (reproductive, conditions, documents, behaviour and others) FEMME AI may use. Pregnancy photographs and voice samples are never available to FEMME AI.',
    gatesAccess: true,
    features: [{ name: 'Choosing the categories FEMME AI may use', status: 'AVAILABLE' }],
    withdrawalNote: 'Your choice is kept, but while consent is withdrawn FEMME AI may use none of your categories.',
    requirements: ['CON-005', 'IDN-016', 'IDN-084'],
  },
  WEARABLE_DATA: {
    key: 'WEARABLE_DATA',
    consentType: ConsentType.DEVICE_DATA_PROCESSING,
    lifecycle: 'PLANNED',
    title: 'Wearable data',
    description: 'Importing data from wearables you connect.',
    gatesAccess: true,
    features: [{ name: 'Wearable imports', status: 'NOT_YET_BUILT' }],
    requirements: ['CON-006'],
  },
  DEVICE_USAGE_DATA: {
    key: 'DEVICE_USAGE_DATA',
    consentType: ConsentType.DEVICE_DATA_PROCESSING,
    lifecycle: 'PLANNED',
    title: 'Device usage',
    description: 'Collecting device-usage summaries such as screen time.',
    gatesAccess: true,
    features: [{ name: 'Device-usage collection', status: 'NOT_YET_BUILT' }],
    requirements: ['CON-006'],
  },
  BEHAVIOURAL_SIGNALS: {
    key: 'BEHAVIOURAL_SIGNALS',
    consentType: ConsentType.DEVICE_DATA_PROCESSING,
    lifecycle: 'CURRENT',
    title: 'Behaviour and routine signals',
    description: 'Keeping daily totals from your phone, such as screen time or movement, only for the signals you switch on, to notice changes from your own usual.',
    gatesAccess: true,
    features: [{ name: 'Behaviour signal collection', status: 'AVAILABLE' }],
    requirements: ['CON-006'],
  },
} as const satisfies Record<string, ConsentPurposeDefinition>;

export type ConsentPurposeKey = keyof typeof CONSENT_PURPOSES;

export const CONSENT_PURPOSE_LIST: readonly ConsentPurposeDefinition[] = Object.values(CONSENT_PURPOSES);

export function findConsentPurpose(
  type: string,
  purposeKey: string,
): ConsentPurposeDefinition | undefined {
  return CONSENT_PURPOSE_LIST.find(
    (purpose) => purpose.key === purposeKey && purpose.consentType === type,
  );
}

export function isConsentPurposeKey(value: unknown): value is ConsentPurposeKey {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(CONSENT_PURPOSES, value);
}
