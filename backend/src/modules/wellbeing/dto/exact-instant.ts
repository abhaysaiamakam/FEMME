import { ValidateBy, type ValidationOptions } from 'class-validator';

import { DATE_PRECISIONS, parsePartialDate } from '../../health-records/partial-date.js';

/** The day exists and the clock reading is possible: `Date.parse` would silently roll 30 February into March. */
function namesARealMoment(value: string): boolean {
  const parts = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(value);
  if (!parts) return false;
  const [year, month, day, hour, minute, second] = parts.slice(1).map((part) => Number(part ?? 0));
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day && hour <= 23 && minute <= 59 && second <= 59;
}

/**
 * The plain `...At` fields of the M10.1 records take a real calendar date and time with an offset, and nothing vaguer:
 * a year, a month, a bare day or an impossible day must never become an exact instant. Anything less exact is sent as
 * the partial-date object (`...On`). These routes are new, so no older client relies on the looser form (TD-86).
 */
export const isExactInstant = (value: unknown): boolean => {
  if (typeof value !== 'string' || value.length > 40) return false;
  if (!namesARealMoment(value)) return false;
  try {
    parsePartialDate({ value, precision: 'DATETIME' }, { allowed: DATE_PRECISIONS, preferenceTimeZone: null, refuseFuture: false });
    return true;
  } catch {
    return false;
  }
};

export const IsExactInstant = (options?: ValidationOptions): PropertyDecorator =>
  ValidateBy(
    { name: 'isExactInstant', validator: { validate: isExactInstant, defaultMessage: (args) => `${args?.property} must be a real date and time with Z or an offset` } },
    options,
  );
