import type { BleedingIntensity, MeasurementType, SymptomSeverity } from '../../generated/prisma/client.js';
import type { SafetyAssessment, SafetyRecord, SafetyState } from './safety-evaluator.js';
import { withBroaderPlaces } from '../wellbeing/body-areas.js';
import { SAFETY_LEVELS } from './safety-rule.js';

/** The kinds of write that are checked (plan D2). */
export type SafetyKind = 'SYMPTOM' | 'MEASUREMENT' | 'BLOOD_PRESSURE' | 'CYCLE' | 'BLEEDING' | 'CHECK_IN';

export interface CheckedRecord {
  /** How it is stored in a notice: a blood pressure reading is two measurements. */
  recordKind: 'SYMPTOM' | 'MEASUREMENT' | 'CYCLE' | 'BLEEDING' | 'CHECK_IN';
  recordId: string;
  ownerId: string;
  record: SafetyRecord;
}

type Body = Record<string, unknown>;
const text = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 ? value : null);

/** A stored decimal arrives as an object that prints its digits; nothing recorded is not a number. */
const reading = (value: unknown): number => (value === null || value === undefined ? Number.NaN : Number((value as { toString(): string }).toString()));

function one(kind: CheckedRecord['recordKind'], body: Body): CheckedRecord {
  const record: SafetyRecord =
    kind === 'SYMPTOM'
      ? {
          subject: 'symptom',
          termCode: text(body.termCode),
          severity: text(body.severity) as SymptomSeverity | null,
          painScore: typeof body.painScore === 'number' ? body.painScore : null,
          painLocations: Array.isArray(body.painLocations) ? withBroaderPlaces(body.painLocations as string[]) : null,
        }
      : kind === 'MEASUREMENT'
        ? { subject: 'measurement', type: body.type as MeasurementType, value: reading(body.value), unitCode: text(body.unitCode) }
        : kind === 'CHECK_IN'
          ? { subject: 'checkin', kind: text(body.kind) ?? '', rating: typeof body.rating === 'number' ? body.rating : null }
          : { subject: 'bleeding', intensity: text(kind === 'CYCLE' ? body.bleedingIntensity : body.intensity) as BleedingIntensity | null };
  const recordId = text(body.id);
  const ownerId = text(body.userId);
  if (!recordId || !ownerId) throw new Error('not a record');
  return { recordKind: kind, recordId, ownerId, record };
}

/** The values to check, taken from the response to the write itself, so that no record table is read again. */
export function checkedRecords(kind: SafetyKind, body: unknown): CheckedRecord[] {
  if (!body || typeof body !== 'object') throw new Error('not a record');
  const value = body as Body;
  if (kind !== 'BLOOD_PRESSURE') return [one(kind, value)];
  return [one('MEASUREMENT', value.systolic as Body), one('MEASUREMENT', value.diastolic as Body)];
}

const WEIGHT: Record<SafetyState, number> = { MATCHED: 2, NOT_ASSESSED: 1, NO_RULE_MATCHED: 0 };

/** One answer for a write of several readings: any match, else any doubt, else no rule matched. */
export function combine(assessments: readonly SafetyAssessment[]): SafetyAssessment {
  const matches = assessments
    .flatMap((item) => item.matches)
    .sort((a, b) => SAFETY_LEVELS.indexOf(a.level) - SAFETY_LEVELS.indexOf(b.level) || a.ruleKey.localeCompare(b.ruleKey));
  const unique = matches.filter((match, index) => matches.findIndex((other) => other.ruleKey === match.ruleKey) === index);
  const state = assessments.reduce<SafetyState>((worst, item) => (WEIGHT[item.state] > WEIGHT[worst] ? item.state : worst), 'NO_RULE_MATCHED');
  return {
    state: assessments.length ? state : 'NOT_ASSESSED',
    level: unique[0]?.level ?? null,
    matches: unique,
    notAssessed: [...new Set(assessments.flatMap((item) => item.notAssessed))].sort(),
  };
}
