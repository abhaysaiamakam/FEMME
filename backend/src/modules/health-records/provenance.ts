import {
  DocumentObservationStatus,
  InputChannel,
  RecordSource,
  VerificationStatus,
} from '../../generated/prisma/client.js';

/**
 * Provenance taxonomy (HDF-010, FND-029, ADR-041).
 *
 * The information class is derived from the stored source and verification;
 * it is never stored. This module is the one authoritative mapping. The
 * database function `femme_provenance_valid` mirrors it exactly (the
 * conformance test compares all 180 combinations per kind).
 */
export const INFORMATION_CLASSES = [
  'USER_REPORTED',
  'IMPORTED',
  'AI_EXTRACTED',
  'USER_CONFIRMED',
  'CLINICIAN_CONFIRMED',
  'SYSTEM_CALCULATED',
  'AI_GENERATED_EXPLANATION',
] as const;

export type InformationClass = (typeof INFORMATION_CLASSES)[number];

/**
 * Classes a health record can carry. AI_EXTRACTED belongs to unconfirmed
 * document evidence only; AI_GENERATED_EXPLANATION is never a health record.
 */
export type HealthRecordClass = Exclude<InformationClass, 'AI_EXTRACTED' | 'AI_GENERATED_EXPLANATION'>;

/** How a table's rows may originate (ADR-041). */
export type ProvenanceKind = 'RECORD' | 'LAB_RESULT' | 'DOCUMENT' | 'PREDICTION';

type Rule = { informationClass: HealthRecordClass; channels: readonly InputChannel[] };

const { FORM, QUICK_LOG, VOICE, TEXT, DOCUMENT, IMAGE, CONNECTED_DATA, SYSTEM, UNRECORDED } = InputChannel;

const USER_CHANNELS = [FORM, QUICK_LOG, VOICE, TEXT, UNRECORDED] as const;
const EXTRACTION_CHANNELS = [DOCUMENT, IMAGE, VOICE, TEXT, UNRECORDED] as const;
const IMPORT_CHANNELS = [CONNECTED_DATA, UNRECORDED] as const;
const CLINICIAN_CHANNELS = [FORM, UNRECORDED] as const;
const SYSTEM_CHANNELS = [SYSTEM, UNRECORDED] as const;

/** Valid (source, verification) pairs per kind, with their class and channels. Anything absent is invalid. */
const RECORD_RULES: Partial<Record<RecordSource, Partial<Record<VerificationStatus, Rule>>>> = {
  USER_ENTERED: {
    UNVERIFIED: { informationClass: 'USER_REPORTED', channels: USER_CHANNELS },
    CLINICIAN_CONFIRMED: { informationClass: 'CLINICIAN_CONFIRMED', channels: USER_CHANNELS },
  },
  AI_EXTRACTED: {
    USER_CONFIRMED: { informationClass: 'USER_CONFIRMED', channels: EXTRACTION_CHANNELS },
    CLINICIAN_CONFIRMED: { informationClass: 'CLINICIAN_CONFIRMED', channels: EXTRACTION_CHANNELS },
  },
  DEVICE_IMPORTED: {
    UNVERIFIED: { informationClass: 'IMPORTED', channels: IMPORT_CHANNELS },
    USER_CONFIRMED: { informationClass: 'USER_CONFIRMED', channels: IMPORT_CHANNELS },
    CLINICIAN_CONFIRMED: { informationClass: 'CLINICIAN_CONFIRMED', channels: IMPORT_CHANNELS },
  },
  CLINICIAN_ENTERED: {
    CLINICIAN_CONFIRMED: { informationClass: 'CLINICIAN_CONFIRMED', channels: CLINICIAN_CHANNELS },
  },
  SYSTEM_GENERATED: {
    UNVERIFIED: { informationClass: 'SYSTEM_CALCULATED', channels: SYSTEM_CHANNELS },
  },
};

const RULES: Record<ProvenanceKind, Partial<Record<RecordSource, Partial<Record<VerificationStatus, Rule>>>>> = {
  RECORD: RECORD_RULES,
  LAB_RESULT: RECORD_RULES,
  DOCUMENT: {
    USER_ENTERED: { UNVERIFIED: { informationClass: 'USER_REPORTED', channels: [DOCUMENT, UNRECORDED] } },
    DEVICE_IMPORTED: { UNVERIFIED: { informationClass: 'IMPORTED', channels: IMPORT_CHANNELS } },
  },
  PREDICTION: {
    SYSTEM_GENERATED: { UNVERIFIED: { informationClass: 'SYSTEM_CALCULATED', channels: SYSTEM_CHANNELS } },
  },
};

export interface StoredProvenance {
  source: RecordSource;
  verification: VerificationStatus;
  inputChannel: InputChannel;
}

export function isValidProvenance(kind: ProvenanceKind, provenance: StoredProvenance): boolean {
  const rule = RULES[kind][provenance.source]?.[provenance.verification];
  return Boolean(rule && rule.channels.includes(provenance.inputChannel));
}

export class InvalidProvenanceError extends Error {
  constructor(kind: ProvenanceKind, provenance: StoredProvenance) {
    super(
      `Invalid provenance for ${kind}: ${provenance.source}/${provenance.verification}/${provenance.inputChannel}`,
    );
    this.name = 'InvalidProvenanceError';
  }
}

/** Derives the class; throws for any combination outside the mapping (never defaults). */
export function informationClassOf(kind: ProvenanceKind, provenance: StoredProvenance): HealthRecordClass {
  const rule = RULES[kind][provenance.source]?.[provenance.verification];

  if (!rule || !rule.channels.includes(provenance.inputChannel)) {
    throw new InvalidProvenanceError(kind, provenance);
  }

  return rule.informationClass;
}

/**
 * Class of a stored (source, verification) pair, independent of kind: every
 * kind's valid pairs map to the same class (unit-tested), and kind-specific
 * channel rules are enforced by the database CHECK. Used where only the row
 * is known (API responses). Throws for any pair outside the taxonomy.
 */
export function informationClassOfPair(source: RecordSource, verification: VerificationStatus): HealthRecordClass {
  const rule = RECORD_RULES[source]?.[verification];

  if (!rule) {
    throw new InvalidProvenanceError('RECORD', { source, verification, inputChannel: InputChannel.UNRECORDED });
  }

  return rule.informationClass;
}

/** Valid pairs (and channels) per kind, for tests and documentation. */
export function provenanceRules(kind: ProvenanceKind) {
  return RULES[kind];
}

/**
 * Provenance of each trusted server workflow (P3). Services spread one of
 * these into their create calls; clients can never supply provenance or
 * channel. Future workflows (voice, text, image, connected data, clinician)
 * add entries here together with their server-side entry points.
 */
export const WORKFLOW_PROVENANCE = {
  /** Patient REST API with a typed payload (the only patient entry today). */
  patientStructuredEntry: {
    source: RecordSource.USER_ENTERED,
    verification: VerificationStatus.UNVERIFIED,
    inputChannel: InputChannel.FORM,
  },
  /** Patient REST API, one-request quick log (M10.1): the same record as the full form, with the channel it came by. */
  patientQuickLog: {
    source: RecordSource.USER_ENTERED,
    verification: VerificationStatus.UNVERIFIED,
    inputChannel: InputChannel.QUICK_LOG,
  },
  /** Her own words, prepared as a draft by FEMME AI and confirmed by her (M13.5): her report, entered by text. */
  patientText: {
    source: RecordSource.USER_ENTERED,
    verification: VerificationStatus.UNVERIFIED,
    inputChannel: InputChannel.TEXT,
  },
  /** A count her phone made that she let FEMME add (steps). */
  deviceCount: {
    source: RecordSource.DEVICE_IMPORTED,
    verification: VerificationStatus.UNVERIFIED,
    inputChannel: InputChannel.CONNECTED_DATA,
  },
  /** A value she confirmed in the document review flow (DOC-040). */
  documentReviewConfirmation: {
    source: RecordSource.AI_EXTRACTED,
    verification: VerificationStatus.USER_CONFIRMED,
    inputChannel: InputChannel.DOCUMENT,
  },
  /** An original document she uploaded. */
  documentUpload: {
    source: RecordSource.USER_ENTERED,
    verification: VerificationStatus.UNVERIFIED,
    inputChannel: InputChannel.DOCUMENT,
  },
  /** A deterministic calculation by FEMME (e.g. cycle predictions). */
  systemCalculation: {
    source: RecordSource.SYSTEM_GENERATED,
    verification: VerificationStatus.UNVERIFIED,
    inputChannel: InputChannel.SYSTEM,
  },
} as const satisfies Record<string, StoredProvenance>;

/**
 * Extracted document evidence (safeguard 1): its review state is not
 * health-record verification. PENDING_REVIEW and REJECTED values stay
 * AI_EXTRACTED evidence; confirmed or corrected values carry the class of
 * the confirmation (the confirmed health record is a separate lab result).
 */
export function evidenceClassOf(reviewState: DocumentObservationStatus): InformationClass {
  switch (reviewState) {
    case DocumentObservationStatus.USER_CONFIRMED:
    case DocumentObservationStatus.USER_CORRECTED:
      return 'USER_CONFIRMED';
    case DocumentObservationStatus.CLINICIAN_CONFIRMED:
    case DocumentObservationStatus.CLINICIAN_CORRECTED:
      return 'CLINICIAN_CONFIRMED';
    case DocumentObservationStatus.PENDING_REVIEW:
    case DocumentObservationStatus.REJECTED:
      return 'AI_EXTRACTED';
  }
}
