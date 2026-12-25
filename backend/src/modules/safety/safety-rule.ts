import { BleedingIntensity, MeasurementType, SymptomSeverity } from '../../generated/prisma/client.js';
import { MEASUREMENT_UNIT_RULES } from '../units/measurement-units.js';
import { SYMPTOM_VOCABULARY } from '../vocabularies/vocabularies.js';
import { PAIN_LOCATIONS } from '../wellbeing/wellbeing-lists.js';

/**
 * The format of a SAFETY_RULE's parameters (M3.4, plan D2 and D3). It defines the shape only: no rule, threshold or
 * wording lives in this code (D1). Strict, because a rule read wrongly could fail to warn.
 */
export const SAFETY_RULE_FORMAT = 'safety-rule/1';

/** SAF-006, most urgent first. */
export const SAFETY_LEVELS = ['EMERGENCY_NOW', 'SAME_DAY', 'CONTACT_CLINICIAN'] as const;
export type SafetyLevel = (typeof SAFETY_LEVELS)[number];

/** The check-ins that carry a rating from 1 to 5 (stress carries a level, not a rating). */
export const RATED_CHECK_IN_KINDS = ['MOOD', 'ENERGY', 'FATIGUE'] as const;
export type CheckInKind = (typeof RATED_CHECK_IN_KINDS)[number];
export const SYMPTOM_SEVERITY_ORDER: readonly SymptomSeverity[] = ['MILD', 'MODERATE', 'SEVERE', 'VERY_SEVERE'];
export const BLEEDING_ORDER: readonly BleedingIntensity[] = ['SPOTTING', 'LIGHT', 'MEDIUM', 'HEAVY'];
export const MEASURED_TYPES = ['BLOOD_PRESSURE_SYSTOLIC', 'BLOOD_PRESSURE_DIASTOLIC', 'BLOOD_GLUCOSE'] as const satisfies readonly MeasurementType[];
export type MeasuredType = (typeof MEASURED_TYPES)[number];

/** A limit in one unit. A rule names every unit it covers; nothing is converted. */
export interface Threshold {
  unitCode: string;
  atLeast?: number;
  atMost?: number;
}

export type SafetyTarget =
  | { subject: 'symptom'; terms: string[]; minSeverity?: SymptomSeverity; minPainScore?: number; painLocationsAny?: string[] }
  | { subject: 'measurement'; type: MeasuredType; thresholds: Threshold[] }
  | { subject: 'bleeding'; intensityAtLeast: BleedingIntensity }
  | { subject: 'checkin'; checkInKind: CheckInKind; ratingAtMost: number };

export type SafetyRuleParameters = SafetyTarget & {
  format: typeof SAFETY_RULE_FORMAT;
  level: SafetyLevel;
  /** The key of the reviewed content shown when the rule matches. */
  guidanceContentKey: string;
  /** Present: the rule applies only while a pregnancy is recorded. */
  whilePregnancyRecorded?: true;
  /** Present: the rule applies only within this many days after a recorded birth. The number is the approved rule's, never the code's (H3). */
  whilePostpartumWithinDays?: number;
};

export class SafetyRuleError extends Error {
  constructor(reason: string) {
    super(`SAFETY_RULE_INVALID: ${reason}`);
    this.name = 'SafetyRuleError';
  }
}

const COMMON = ['format', 'level', 'guidanceContentKey', 'whilePregnancyRecorded', 'whilePostpartumWithinDays', 'subject'];
const OWN: Record<SafetyTarget['subject'], string[]> = {
  symptom: ['terms', 'minSeverity', 'minPainScore', 'painLocationsAny'],
  measurement: ['type', 'thresholds'],
  bleeding: ['intensityAtLeast'],
  checkin: ['checkInKind', 'ratingAtMost'],
};
const CONTENT_KEY = /^[a-z][a-z0-9-]{0,95}$/;

const fail = (reason: string): never => {
  throw new SafetyRuleError(reason);
};
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const member = <T extends string>(value: unknown, list: readonly T[], name: string): T =>
  typeof value === 'string' && (list as readonly string[]).includes(value) ? (value as T) : fail(`${name} is not one of the allowed values`);
const codes = (value: unknown, list: readonly string[], name: string): string[] => {
  if (!Array.isArray(value) || value.length === 0 || new Set(value).size !== value.length) return fail(`${name} must be a list of different codes`);
  return value.map((item) => member(item, list, name));
};
const finite = (value: unknown, name: string): number => (typeof value === 'number' && Number.isFinite(value) ? value : fail(`${name} is not a number`));

function thresholds(value: unknown, type: MeasuredType): Threshold[] {
  if (!Array.isArray(value) || value.length === 0) return fail('thresholds are missing');
  const seen = new Set<string>();
  return value.map((item) => {
    if (!isObject(item) || Object.keys(item).some((key) => !['unitCode', 'atLeast', 'atMost'].includes(key))) return fail('a threshold is not understood');
    const unitCode = member(item.unitCode, MEASUREMENT_UNIT_RULES[type]!.codes, 'unitCode');
    if (seen.has(unitCode)) fail('a unit is given twice');
    seen.add(unitCode);
    if ((item.atLeast === undefined) === (item.atMost === undefined)) fail('a threshold has exactly one of atLeast and atMost');
    return item.atLeast !== undefined ? { unitCode, atLeast: finite(item.atLeast, 'atLeast') } : { unitCode, atMost: finite(item.atMost, 'atMost') };
  });
}

export function parseSafetyRule(value: unknown): SafetyRuleParameters {
  if (!isObject(value)) return fail('parameters are not an object');
  if (value.format !== SAFETY_RULE_FORMAT) fail('unknown format');
  const subject = member(value.subject, ['symptom', 'measurement', 'bleeding', 'checkin'] as const, 'subject');
  const unknown = Object.keys(value).filter((key) => !COMMON.includes(key) && !OWN[subject].includes(key));
  if (unknown.length) fail(`not used by a ${subject} rule: ${unknown.join(', ')}`);
  if (typeof value.guidanceContentKey !== 'string' || !CONTENT_KEY.test(value.guidanceContentKey)) fail('guidanceContentKey is missing or malformed');
  if (value.whilePregnancyRecorded !== undefined && value.whilePregnancyRecorded !== true) fail('whilePregnancyRecorded is true or left out');
  const window = value.whilePostpartumWithinDays;
  if (window !== undefined && (typeof window !== 'number' || !Number.isInteger(window) || window < 1 || window > 366)) fail('whilePostpartumWithinDays is a whole number of days from 1 to 366, or left out');
  const common = {
    format: SAFETY_RULE_FORMAT,
    level: member(value.level, SAFETY_LEVELS, 'level'),
    guidanceContentKey: value.guidanceContentKey as string,
    ...(value.whilePregnancyRecorded === true ? { whilePregnancyRecorded: true as const } : {}),
    ...(window !== undefined ? { whilePostpartumWithinDays: window as number } : {}),
  } as const;

  if (subject === 'checkin') {
    const limit = finite(value.ratingAtMost, 'ratingAtMost');
    if (!Number.isInteger(limit) || limit < 1 || limit > 4) fail('ratingAtMost is a whole number from 1 to 4');
    return { ...common, subject, checkInKind: member(value.checkInKind, RATED_CHECK_IN_KINDS, 'checkInKind'), ratingAtMost: limit };
  }
  if (subject === 'bleeding') return { ...common, subject, intensityAtLeast: member(value.intensityAtLeast, BLEEDING_ORDER, 'intensityAtLeast') };
  if (subject === 'measurement') {
    const type = member(value.type, MEASURED_TYPES, 'type');
    return { ...common, subject, type, thresholds: thresholds(value.thresholds, type) };
  }
  const score = value.minPainScore === undefined ? undefined : finite(value.minPainScore, 'minPainScore');
  if (score !== undefined && (!Number.isInteger(score) || score < 0 || score > 10)) fail('minPainScore is a whole number from 0 to 10');
  return {
    ...common,
    subject,
    terms: codes(value.terms, SYMPTOM_VOCABULARY.terms.map((item) => item.code), 'terms'),
    ...(value.minSeverity === undefined ? {} : { minSeverity: member(value.minSeverity, SYMPTOM_SEVERITY_ORDER, 'minSeverity') }),
    ...(score === undefined ? {} : { minPainScore: score }),
    ...(value.painLocationsAny === undefined ? {} : { painLocationsAny: codes(value.painLocationsAny, PAIN_LOCATIONS.terms.map((item) => item.code), 'painLocationsAny') }),
  };
}
