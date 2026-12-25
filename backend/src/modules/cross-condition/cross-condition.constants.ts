/**
 * Cross-condition data layer (M11.1, ADR-082; CXI-020, CXI-021, TML-019).
 *
 * An internal, deterministic service that returns one versioned, aligned dataset for one owner and a date window.
 * It has no public route, no table and no stored copy: a dataset is derived, so it is recomputed when asked.
 */
export const DATASET_CONTRACT = 'cxi-dataset/1';

/** Raised whenever normalisation or alignment changes, so a finding can say which one it used (CXI-046, CXI-063). */
export const LAYER_VERSION = 1;

/** The consent purpose and the access-decision identity of every dataset read. */
export const DATASET_PURPOSE = 'CROSS_CONDITION_INTELLIGENCE' as const;
export const DATASET_RESOURCE_TYPE = 'CROSS_CONDITION_DATASET';
export const DATASET_RESOURCE_ID = DATASET_CONTRACT;

/** Observations in one dataset (plan D10); a longer history keeps the newest, cuts the oldest and says so. */
export const MAX_OBSERVATIONS = 50_000;

/** A window is required (plan D10). */
export const DAY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/**
 * Column names that hold free text, whoever wrote them. A registry entry that lists one fails its test: notes,
 * descriptions, titles, instructions and free-form JSON are never read (plan D9).
 */
export const FREE_TEXT_COLUMNS: readonly string[] = [
  'notes', 'description', 'title', 'instructions', 'reasonText', 'customText', 'customTextNormalized', 'cycleNotes',
  'assessmentNote', 'outcomeDetail', 'methodDetail', 'relativeDetail', 'reaction', 'impact', 'bodyLocation',
  'associatedFactors', 'metadata', 'details', 'clinicianName', 'facilityName', 'laboratoryName', 'prescribedBy',
  'displayName', 'brandName', 'testMappingReason', 'strength', 'dosage', 'frequency', 'route', 'profileMetadata',
  'familyHistory', 'reproductiveHistory',
];
