
import { CONSENT_PURPOSES } from '../../consent/consent-purposes.js';

/**
 * Access purposes. Consent type, consent purpose key and whether owner
 * consent is required all come from the consent-purpose registry
 * (`gatesAccess`), so the two registries cannot disagree (M1.3, ADR-033).
 */
const consentOf = <K extends keyof typeof CONSENT_PURPOSES>(key: K) => ({
  consentType: CONSENT_PURPOSES[key].consentType,
  consentPurposeKey: CONSENT_PURPOSES[key].key,
  requiresOwnerConsent: CONSENT_PURPOSES[key].gatesAccess,
});

export const ACCESS_PURPOSES = {
  PERSONAL_HEALTH_MANAGEMENT: {
    key: 'PERSONAL_HEALTH_MANAGEMENT',
    description: 'Viewing and managing the resource owner’s own health records.',
    ...consentOf('PERSONAL_HEALTH_MANAGEMENT'),
  },

  CLINICAL_CARE: {
    key: 'CLINICAL_CARE',
    description:
      'Access for an explicitly authorized healthcare consultation or treatment.',
    ...consentOf('CLINICAL_CARE'),
  },

  CYCLE_PREDICTION: {
    key: 'CYCLE_PREDICTION',
    description:
      'Generating personalized menstrual-cycle and reproductive-health predictions.',
    ...consentOf('CYCLE_PREDICTION'),
  },

  CYCLE_INSIGHTS: {
    key: 'CYCLE_INSIGHTS',
    description:
      'Finding patterns in the resource owner’s own cycle history.',
    ...consentOf('CYCLE_INSIGHTS'),
  },

  DOCUMENT_REVIEW: {
    key: 'DOCUMENT_REVIEW',
    description: 'Review of patient-authorized medical documents.',
    ...consentOf('DOCUMENT_REVIEW'),
  },

  CONDITION_MENTIONS: {
    key: 'CONDITION_MENTIONS',
    description: 'Looking for a condition a document of the owner states in words.',
    ...consentOf('CONDITION_MENTIONS'),
  },

  AI_HEALTH_ASSISTANCE: {
    key: 'AI_HEALTH_ASSISTANCE',
    description: 'AI-assisted health education and explanations.',
    ...consentOf('AI_HEALTH_ASSISTANCE'),
  },

  AI_MEMORY_RETENTION: {
    key: 'AI_MEMORY_RETENTION',
    description: 'Letting AI remember what the owner asked it to remember.',
    ...consentOf('AI_MEMORY_RETENTION'),
  },

  AI_VOICE_INPUT: {
    key: 'AI_VOICE_INPUT',
    description: 'Turning a recording of the owner’s voice into text for them to check.',
    ...consentOf('AI_VOICE_INPUT'),
  },

  PERSONALISATION: {
    key: 'PERSONALISATION',
    description: 'Counting how the owner uses FEMME so it can suggest shortcuts. Never health data.',
    ...consentOf('PERSONALISATION'),
  },

  AI_CATEGORY_ACCESS: {
    key: 'AI_CATEGORY_ACCESS',
    description: 'Choosing which categories of the owner’s records AI may use.',
    ...consentOf('AI_CATEGORY_ACCESS'),
  },

  LIFESTYLE_INSIGHTS: {
    key: 'LIFESTYLE_INSIGHTS',
    description: 'Reading her own sleep, activity and wellbeing records to look for links with her other records (H1, ADR-117).',
    ...consentOf('LIFESTYLE_INSIGHTS'),
  },

  BEHAVIOURAL_SIGNALS: {
    key: 'BEHAVIOURAL_SIGNALS',
    description: 'Keeping daily totals from her phone for the signals she switched on (M17.1).',
    ...consentOf('BEHAVIOURAL_SIGNALS'),
  },

  CROSS_CONDITION_INTELLIGENCE: {
    key: 'CROSS_CONDITION_INTELLIGENCE',
    description: 'Cross-condition analysis of authorized health information.',
    ...consentOf('CROSS_CONDITION_INTELLIGENCE'),
  },

  ANALYTICS: {
    key: 'ANALYTICS',
    description: 'Processing information for approved analytics.',
    ...consentOf('ANALYTICS'),
  },

  RESEARCH: {
    key: 'RESEARCH',
    description:
      'Processing information for an explicitly approved research purpose.',
    ...consentOf('RESEARCH'),
  },
} as const;

export type AccessPurpose = keyof typeof ACCESS_PURPOSES;

export function isAccessPurpose(value: unknown): value is AccessPurpose {
  return (
    typeof value === 'string' &&
    Object.prototype.hasOwnProperty.call(ACCESS_PURPOSES, value)
  );
}
