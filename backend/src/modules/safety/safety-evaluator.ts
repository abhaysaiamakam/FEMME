import type { BleedingIntensity, MeasurementType, SymptomSeverity } from '../../generated/prisma/client.js';
import { isTextRule } from '../ai-safety/safety-text-rule.js';
import {
  BLEEDING_ORDER, SAFETY_LEVELS, SYMPTOM_SEVERITY_ORDER, parseSafetyRule, type SafetyLevel, type SafetyRuleParameters,
} from './safety-rule.js';

/** What is checked: structured values of the record just written, never free text (D2). */
export type SafetyRecord =
  | { subject: 'symptom'; termCode: string | null; severity: SymptomSeverity | null; painScore: number | null; painLocations: readonly string[] | null }
  | { subject: 'measurement'; type: MeasurementType; value: number; unitCode: string | null }
  | { subject: 'bleeding'; intensity: BleedingIntensity | null }
  | { subject: 'checkin'; kind: string; rating: number | null };

export interface SafetyContext {
  /** Whether a pregnancy is recorded as ongoing; null when that could not be read. */
  pregnancyRecorded: boolean | null;
  /** Whole days since the newest recorded birth; 'NONE' when no birth is recorded; null or left out when that could not be read (H3). */
  daysSinceBirth?: number | 'NONE' | null;
}

export interface SafetyRuleInput {
  key: string;
  version: number;
  parameters: unknown;
}

/** There is deliberately no state meaning "safe" or "not urgent" (D4). */
export type SafetyState = 'MATCHED' | 'NOT_ASSESSED' | 'NO_RULE_MATCHED';
export type NotAssessedReason = 'NO_RULE_FOR_THIS' | 'NOT_ENOUGH_DETAIL' | 'RULE_UNREADABLE' | 'FREE_TEXT_ONLY' | 'CHECK_FAILED';

export interface SafetyMatch {
  ruleKey: string;
  version: number;
  level: SafetyLevel;
  guidanceContentKey: string;
}

export interface SafetyAssessment {
  state: SafetyState;
  /** The most urgent level matched. */
  level: SafetyLevel | null;
  matches: SafetyMatch[];
  /** Why the record was not, or not wholly, checked; empty only when every rule for it could be evaluated. */
  notAssessed: NotAssessedReason[];
}

/** true or false when the record answers it; null when the record does not say. */
type Answer = boolean | null;

const all = (answers: Answer[]): Answer => (answers.includes(false) ? false : answers.includes(null) ? null : true);
const atLeast = <T>(order: readonly T[], value: T | null, minimum: T): Answer => (value === null ? null : order.indexOf(value) >= order.indexOf(minimum));

/** Whether this rule is about this record at all. */
function targets(rule: SafetyRuleParameters, record: SafetyRecord, context: SafetyContext): boolean {
  if (rule.whilePregnancyRecorded && context.pregnancyRecorded === false) return false;
  if (rule.whilePostpartumWithinDays !== undefined && postpartum(rule, context) === false) return false;
  if (rule.subject === 'symptom') return record.subject === 'symptom' && record.termCode !== null && rule.terms.includes(record.termCode);
  if (rule.subject === 'measurement') return record.subject === 'measurement' && rule.type === record.type;
  if (rule.subject === 'checkin') return record.subject === 'checkin' && record.kind === rule.checkInKind;
  return record.subject === 'bleeding';
}

/** Whether she is within the days a rule names after a birth; null when that is not known. */
function postpartum(rule: SafetyRuleParameters, context: SafetyContext): Answer {
  if (rule.whilePostpartumWithinDays === undefined) return true;
  const days = context.daysSinceBirth;
  if (days === 'NONE') return false;
  return typeof days === 'number' ? days <= rule.whilePostpartumWithinDays : null;
}

function matches(rule: SafetyRuleParameters, record: SafetyRecord, context: SafetyContext): Answer {
  const pregnancy: Answer = rule.whilePregnancyRecorded ? context.pregnancyRecorded : true;
  const afterBirth = postpartum(rule, context);
  if (rule.subject === 'checkin' && record.subject === 'checkin') {
    return all([pregnancy, afterBirth, record.rating === null ? null : record.rating <= rule.ratingAtMost]);
  }
  if (rule.subject === 'bleeding' && record.subject === 'bleeding') {
    return all([pregnancy, afterBirth, atLeast(BLEEDING_ORDER, record.intensity, rule.intensityAtLeast)]);
  }
  if (rule.subject === 'measurement' && record.subject === 'measurement') {
    const limit = rule.thresholds.find((item) => item.unitCode === record.unitCode);
    if (!limit || !Number.isFinite(record.value)) return all([pregnancy, afterBirth, null]);
    return all([pregnancy, afterBirth, limit.atLeast !== undefined ? record.value >= limit.atLeast : record.value <= limit.atMost!]);
  }
  if (rule.subject === 'symptom' && record.subject === 'symptom') {
    const places = record.painLocations?.length ? record.painLocations : null;
    return all([
      pregnancy,
      afterBirth,
      rule.minSeverity === undefined ? true : atLeast(SYMPTOM_SEVERITY_ORDER, record.severity, rule.minSeverity),
      rule.minPainScore === undefined ? true : record.painScore === null ? null : record.painScore >= rule.minPainScore,
      rule.painLocationsAny === undefined ? true : places === null ? null : rule.painLocationsAny.some((place) => places.includes(place)),
    ]);
  }
  return false;
}

/**
 * Evaluates one record against the approved safety rules (M3.4 stage A). Pure and deterministic. `NO_RULE_MATCHED` is
 * given only when at least one rule was about the record and every such rule could be fully answered; any doubt is
 * `NOT_ASSESSED`. A match is reported even when something else could not be checked.
 */
export function evaluateSafety(record: SafetyRecord, rules: readonly SafetyRuleInput[], context: SafetyContext): SafetyAssessment {
  const reasons = new Set<NotAssessedReason>();
  const found: SafetyMatch[] = [];
  let checked = 0;

  if (record.subject === 'symptom' && record.termCode === null) reasons.add('FREE_TEXT_ONLY');
  for (const input of rules) {
    // a text rule screens what she writes to FEMME AI (M13.3); it says nothing about a saved record and is not "unreadable" here
    if (isTextRule(input.parameters)) continue;
    let rule: SafetyRuleParameters;
    try {
      rule = parseSafetyRule(input.parameters);
    } catch {
      reasons.add('RULE_UNREADABLE');
      continue;
    }
    if (!targets(rule, record, context)) continue;
    const answer = matches(rule, record, context);
    if (answer === null) reasons.add('NOT_ENOUGH_DETAIL');
    else {
      checked += 1;
      if (answer) found.push({ ruleKey: input.key, version: input.version, level: rule.level, guidanceContentKey: rule.guidanceContentKey });
    }
  }
  if (checked === 0 && reasons.size === 0) reasons.add('NO_RULE_FOR_THIS');

  const rank = (match: SafetyMatch) => SAFETY_LEVELS.indexOf(match.level);
  found.sort((a, b) => rank(a) - rank(b) || a.ruleKey.localeCompare(b.ruleKey) || a.version - b.version);
  const state: SafetyState = found.length ? 'MATCHED' : reasons.size ? 'NOT_ASSESSED' : 'NO_RULE_MATCHED';
  return { state, level: found[0]?.level ?? null, matches: found, notAssessed: [...reasons].sort() };
}
