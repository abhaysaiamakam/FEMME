import type { InsufficientReason } from '../findings/findings.constants.js';

/** The response was not what the contract promises. Never retried: a defective or compromised service is not fixed by asking again. */
export class IntelligenceResponseError extends Error {
  constructor(reason: string) {
    super(`INTELLIGENCE_RESPONSE_INVALID: ${reason}`);
    this.name = 'IntelligenceResponseError';
  }
}

export const STATUSES = ['GENERATED', 'INSUFFICIENT_DATA', 'NOT_APPLICABLE'] as const;
export const ABSTENTIONS = ['NO_USABLE_HISTORY', 'INSUFFICIENT_INTERVALS', 'STALE_HISTORY', 'SPREAD_TOO_WIDE', 'OVERDUE_BEYOND_HISTORY', 'PREGNANCY_ONGOING', 'NO_OVULATION_EVIDENCE', 'HORMONAL_CONTRACEPTION'] as const;
export const FLAGS = [
  'HORMONAL_CONTRACEPTION_ACTIVE', 'UNVERIFIED_RECORDS_USED', 'PROBABLE_MISSED_LOGS', 'DRIFT_DETECTED', 'PERIOD_OVERDUE',
  'SMALL_SAMPLE_WIDENED', 'OVERLAPPING_RECORDS_CONSOLIDATED', 'BBT_SHIFT_USED', 'LH_SURGE_USED', 'CALENDAR_ONLY', 'CONFLICTING_EVIDENCE',
] as const;
export const DISCLAIMERS = ['ESTIMATE_NOT_GUARANTEE', 'NOT_CONTRACEPTION'] as const;
export const BASES = ['ROLLING_ORIGIN', 'LEAVE_ONE_OUT', 'WIDENED_SMALL_SAMPLE'] as const;
export const REQUIRED_LEVELS = [0.8, 0.9];
export const MAX_TEXT = 2_000;
export const MAX_LIST = 50;
export const MAX_HORIZON_DAYS = 400;

/** Engine abstention codes mapped to the findings store's controlled vocabulary (M7.1 FND-033). */
export const REASON_MAP: Record<(typeof ABSTENTIONS)[number], InsufficientReason> = {
  NO_USABLE_HISTORY: 'NOT_ENOUGH_RECORDS',
  INSUFFICIENT_INTERVALS: 'NOT_ENOUGH_RECORDS',
  STALE_HISTORY: 'DATA_QUALITY_TOO_LOW',
  SPREAD_TOO_WIDE: 'DATA_QUALITY_TOO_LOW',
  OVERDUE_BEYOND_HISTORY: 'DATA_QUALITY_TOO_LOW',
  PREGNANCY_ONGOING: 'RULE_NOT_APPLICABLE',
  HORMONAL_CONTRACEPTION: 'RULE_NOT_APPLICABLE',
  NO_OVULATION_EVIDENCE: 'MISSING_REQUIRED_INPUT',
};

export const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
export function fail(reason: string): never {
  throw new IntelligenceResponseError(reason);
}
export const dayNumber = (value: string): number => Date.parse(`${value}T00:00:00Z`);

export function calendarDate(value: unknown, label: string): string {
  // Date.parse gives NaN for an impossible date (month 13); formatting such a Date would throw a RangeError, which is
  // retried as an outage instead of refused as invalid (TD-81).
  const parsed = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : Number.NaN;
  if (typeof value !== 'string' || Number.isNaN(parsed) || new Date(parsed).toISOString().slice(0, 10) !== value) {
    fail(`${label} is not a calendar date`);
  }
  return value as string;
}

export function oneOf<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) fail(`${label} is not an allowed value`);
  return value as T;
}

export function codes<T extends string>(value: unknown, allowed: readonly T[], label: string): T[] {
  if (!Array.isArray(value) || value.length > MAX_LIST) return fail(`${label} is not a short list`);
  const seen = new Set<string>();
  return value.map((item) => {
    const code = oneOf(item, allowed, label);
    if (seen.has(code)) fail(`${label} repeats a code`);
    seen.add(code);
    return code;
  });
}

export function texts(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || value.length > MAX_LIST) return fail(`${label} is not a short list`);
  return value.map((item) => {
    if (typeof item !== 'string' || item.length === 0 || item.length > MAX_TEXT || item.includes('\u0000')) fail(`${label} has an unusable entry`);
    return item as string;
  });
}

export function numberIn(value: unknown, low: number, high: number, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < low || value > high) fail(`${label} is out of range`);
  return value as number;
}

export function optionalNumber(value: unknown, low: number, high: number, label: string): number | null {
  return value === null || value === undefined ? null : numberIn(value, low, high, label);
}

