import type { DuplicateType } from './duplicate-rules.js';

/**
 * The record types for which one record may be set aside ("same thing", "discard the import"; D6, plan §3.3). Written
 * out on purpose: having a detection rule never makes a type eligible. Each further type needs its own review and
 * owner approval (HDF-055 to HDF-059, HDF-067, HDF-068).
 */
export const SET_ASIDE_TYPES = ['PERIOD', 'SYMPTOM', 'MEASUREMENT', 'LABORATORY_RESULT'] as const;
export type SetAsideType = (typeof SET_ASIDE_TYPES)[number];

export const isSetAsideType = (type: DuplicateType): type is SetAsideType => (SET_ASIDE_TYPES as readonly string[]).includes(type);

/** The only stored source that counts as verified import provenance (plan §3.3.1). */
export const IMPORT_SOURCE = 'DEVICE_IMPORTED';
