/**
 * Partial dates and exact-timestamp capture context (M1.5, ADR-046; plan §4).
 *
 * - DAY / MONTH / YEAR are civil calendar periods with no timezone. They are
 *   stored as an aligned civil date (the first day of the period) that is
 *   never exposed or used as an event date on its own.
 * - DATETIME is a UTC instant plus an immutable capture zone and its source.
 *   The zone is context only; it never changes the instant.
 * - UNKNOWN has no date.
 *
 * Interpretation never depends on a current preference timezone or on the
 * process timezone: everything here is computed in UTC or in the record's
 * own capture zone.
 */

export const DATE_PRECISIONS = ['DATETIME', 'DAY', 'MONTH', 'YEAR', 'UNKNOWN'] as const;
export type DatePrecision = (typeof DATE_PRECISIONS)[number];
export type CalendarPrecision = 'DAY' | 'MONTH' | 'YEAR';
export const CALENDAR_PRECISIONS: readonly CalendarPrecision[] = ['DAY', 'MONTH', 'YEAR'];

export const TIME_ZONE_SOURCES = ['REQUEST', 'PREFERENCE', 'NOT_CAPTURED'] as const;
export type TimeZoneSource = (typeof TIME_ZONE_SOURCES)[number];

export const MIN_YEAR = 1900;
const DAY_MS = 86_400_000;
/** Earliest and latest UTC offsets in use anywhere (−12:00 … +14:00). */
const MIN_OFFSET_MS = -12 * 3_600_000;
const MAX_OFFSET_MS = 14 * 3_600_000;

export class PartialDateError extends Error {}

/** A civil calendar period: year, and month/day only at their precision. */
interface CalendarValue {
  readonly precision: CalendarPrecision;
  readonly year: number;
  readonly month: number; // 1 when precision is YEAR
  readonly day: number; // 1 when precision is MONTH or YEAR
}

interface InstantValue {
  readonly precision: 'DATETIME';
  readonly epochMs: number;
  readonly timeZone: string | null;
  readonly timeZoneSource: TimeZoneSource;
}

/**
 * Immutable partial date. Deliberately has no accessor returning a plain
 * `Date`: callers use `interval()`, `compare()` or `requirePrecision()`, so
 * an approximate date can't silently become an exact one.
 */
export class PartialDate {
  private constructor(private readonly value: CalendarValue | InstantValue | { precision: 'UNKNOWN' }) {}

  static unknown(): PartialDate {
    return new PartialDate({ precision: 'UNKNOWN' });
  }

  static calendar(precision: CalendarPrecision, year: number, month = 1, day = 1): PartialDate {
    const value: CalendarValue = {
      precision,
      year,
      month: precision === 'YEAR' ? 1 : month,
      day: precision === 'DAY' ? day : 1,
    };
    assertValidCivilDate(value.year, value.month, value.day);
    return new PartialDate(value);
  }

  static instant(epochMs: number, timeZone: string | null, timeZoneSource: TimeZoneSource): PartialDate {
    if (!Number.isFinite(epochMs)) {
      throw new PartialDateError('Invalid instant');
    }
    if ((timeZone === null) !== (timeZoneSource === 'NOT_CAPTURED')) {
      throw new PartialDateError('A capture zone is present exactly when its source is REQUEST or PREFERENCE');
    }
    return new PartialDate({ precision: 'DATETIME', epochMs, timeZone, timeZoneSource });
  }

  get precision(): DatePrecision {
    return this.value.precision;
  }

  /** API representation (plan §4.3). The stored first-of-period date is never returned. */
  serialize(): SerializedPartialDate {
    const v = this.value;
    switch (v.precision) {
      case 'UNKNOWN':
        return { value: null, precision: 'UNKNOWN' };
      case 'DATETIME':
        return {
          value: new Date(v.epochMs).toISOString(),
          precision: 'DATETIME',
          timeZone: v.timeZone,
          timeZoneSource: v.timeZoneSource,
        };
      case 'YEAR':
        return { value: pad(v.year, 4), precision: 'YEAR' };
      case 'MONTH':
        return { value: `${pad(v.year, 4)}-${pad(v.month, 2)}`, precision: 'MONTH' };
      case 'DAY':
        return { value: `${pad(v.year, 4)}-${pad(v.month, 2)}-${pad(v.day, 2)}`, precision: 'DAY' };
    }
  }

  /**
   * Civil-day range the event certainly lies within, as epoch-day integers
   * (inclusive). `determinate` is false when the event is a single day that
   * can't be identified (a zone-less instant) as opposed to a period.
   * Returns null for UNKNOWN.
   */
  dayRange(): { first: number; last: number } | null {
    const v = this.value;
    switch (v.precision) {
      case 'UNKNOWN':
        return null;
      case 'DATETIME': {
        if (v.timeZone !== null) {
          const day = civilDayInZone(v.epochMs, v.timeZone);
          return { first: day, last: day };
        }
        return {
          first: Math.floor((v.epochMs + MIN_OFFSET_MS) / DAY_MS),
          last: Math.floor((v.epochMs + MAX_OFFSET_MS) / DAY_MS),
        };
      }
      default: {
        const first = epochDay(v.year, v.month, v.day);
        const end =
          v.precision === 'DAY'
            ? first + 1
            : v.precision === 'MONTH'
              ? epochDay(v.month === 12 ? v.year + 1 : v.year, v.month === 12 ? 1 : v.month + 1, 1)
              : epochDay(v.year + 1, 1, 1);
        return { first, last: end - 1 };
      }
    }
  }

  /**
   * Widest possible instant range [start, endExclusive) for filtering
   * (plan §4.4). For a calendar period this spans every zone on Earth.
   */
  instantRange(): { start: number; endExclusive: number } | null {
    const v = this.value;
    if (v.precision === 'UNKNOWN') return null;
    if (v.precision === 'DATETIME') return { start: v.epochMs, endExclusive: v.epochMs + 1 };
    const days = this.dayRange()!;
    return {
      start: days.first * DAY_MS - MAX_OFFSET_MS,
      endExclusive: (days.last + 1) * DAY_MS - MIN_OFFSET_MS,
    };
  }

  /** Ordering key only, never an event time: instant, or period start at 00:00 UTC. */
  sortKey(): number | null {
    const v = this.value;
    if (v.precision === 'UNKNOWN') return null;
    if (v.precision === 'DATETIME') return v.epochMs;
    return epochDay(v.year, v.month, v.day) * DAY_MS;
  }

  /**
   * Whether this date can be used by a calculation that needs at least
   * `minimum` (plan §4.5). Never imputes.
   */
  requirePrecision(minimum: Exclude<DatePrecision, 'UNKNOWN'>): PrecisionCheck {
    const v = this.value;
    if (v.precision === 'UNKNOWN') return { ok: false, reason: 'INSUFFICIENT_PRECISION' };
    if (minimum === 'DATETIME') {
      if (v.precision !== 'DATETIME') return { ok: false, reason: 'INSUFFICIENT_PRECISION' };
      return v.timeZone === null ? { ok: false, reason: 'INDETERMINATE_ZONE' } : { ok: true };
    }
    if (v.precision === 'DATETIME') {
      // A day-level calculation needs a determinate civil date.
      return v.timeZone === null ? { ok: false, reason: 'INDETERMINATE_ZONE' } : { ok: true };
    }
    return RANK[v.precision] >= RANK[minimum] ? { ok: true } : { ok: false, reason: 'INSUFFICIENT_PRECISION' };
  }

  /**
   * Order of two events. BEFORE/AFTER only when certain; SAME_DAY for two
   * determinate events on the same civil day (or the same instant);
   * otherwise INDETERMINATE. UNKNOWN always gives INDETERMINATE.
   */
  compare(other: PartialDate): PartialDateComparison {
    const a = this.value;
    const b = other.value;
    if (a.precision === 'DATETIME' && b.precision === 'DATETIME') {
      return a.epochMs < b.epochMs ? 'BEFORE' : a.epochMs > b.epochMs ? 'AFTER' : 'SAME_INSTANT';
    }
    const ra = this.dayRange();
    const rb = other.dayRange();
    if (!ra || !rb) return 'INDETERMINATE';
    if (ra.last < rb.first) return 'BEFORE';
    if (ra.first > rb.last) return 'AFTER';
    if (ra.first === ra.last && rb.first === rb.last && ra.first === rb.first) return 'SAME_DAY';
    return 'INDETERMINATE';
  }
}

const RANK: Record<CalendarPrecision | 'DATETIME', number> = { YEAR: 1, MONTH: 2, DAY: 3, DATETIME: 4 };

export type PrecisionCheck = { ok: true } | { ok: false; reason: 'INSUFFICIENT_PRECISION' | 'INDETERMINATE_ZONE' };
export type PartialDateComparison = 'BEFORE' | 'AFTER' | 'SAME_DAY' | 'SAME_INSTANT' | 'INDETERMINATE';

export type SerializedPartialDate =
  | { value: null; precision: 'UNKNOWN' }
  | { value: string; precision: CalendarPrecision }
  | { value: string; precision: 'DATETIME'; timeZone: string | null; timeZoneSource: TimeZoneSource };

// ---------------------------------------------------------------------------
// Input parsing (plan §4.2a, §4.3)
// ---------------------------------------------------------------------------

export interface PartialDateInput {
  value: string | null;
  precision: DatePrecision;
  timeZone?: string;
}

export interface ParseOptions {
  /** Which precisions the field supports (e.g. calendar-only fields). */
  allowed: readonly DatePrecision[];
  /** Her validated preference zone at capture time, if any. */
  preferenceTimeZone?: string | null;
  /** Refuse values after "now" (history fields). Default true. */
  refuseFuture?: boolean;
  /** Injected clock for tests. */
  now?: Date;
}

const YEAR_PATTERN = /^(\d{4})$/;
const MONTH_PATTERN = /^(\d{4})-(\d{2})$/;
const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

/** Parses API input. Throws PartialDateError with a client-safe message. */
export function parsePartialDate(input: PartialDateInput, options: ParseOptions): PartialDate {
  const { value, precision } = input;
  if (!DATE_PRECISIONS.includes(precision)) {
    throw new PartialDateError('precision must be one of DATETIME, DAY, MONTH, YEAR, UNKNOWN');
  }
  if (!options.allowed.includes(precision)) {
    throw new PartialDateError(`precision ${precision} is not supported for this field`);
  }
  const now = options.now ?? new Date();
  const refuseFuture = options.refuseFuture ?? true;

  if (precision === 'UNKNOWN') {
    if (value !== null && value !== undefined) throw new PartialDateError('An UNKNOWN date has no value');
    if (input.timeZone !== undefined) throw new PartialDateError('timeZone applies only to DATETIME values');
    return PartialDate.unknown();
  }
  if (typeof value !== 'string') throw new PartialDateError('value is required for this precision');

  if (precision === 'DATETIME') {
    if (!INSTANT_PATTERN.test(value)) {
      throw new PartialDateError('A DATETIME value must be ISO-8601 with an offset or Z');
    }
    const epochMs = Date.parse(value);
    if (Number.isNaN(epochMs)) throw new PartialDateError('Invalid DATETIME value');
    if (new Date(epochMs).getUTCFullYear() < MIN_YEAR) throw new PartialDateError(`Dates before ${MIN_YEAR} are not accepted`);
    if (refuseFuture && epochMs > now.getTime()) throw new PartialDateError('Date cannot be in the future');

    if (input.timeZone !== undefined) {
      const zone = normalizeTimeZone(input.timeZone);
      if (zone === null) throw new PartialDateError('timeZone must be a valid IANA time zone');
      const sentOffset = offsetOfIsoString(value);
      if (sentOffset !== offsetMinutesAt(zone, epochMs)) {
        throw new PartialDateError('The value offset does not match timeZone at that instant');
      }
      return PartialDate.instant(epochMs, zone, 'REQUEST');
    }

    const preference = options.preferenceTimeZone ? normalizeTimeZone(options.preferenceTimeZone) : null;
    return preference
      ? PartialDate.instant(epochMs, preference, 'PREFERENCE')
      : PartialDate.instant(epochMs, null, 'NOT_CAPTURED'); // explicit fallback: no zone substituted
  }

  if (input.timeZone !== undefined) throw new PartialDateError('timeZone applies only to DATETIME values');

  const match =
    precision === 'YEAR' ? YEAR_PATTERN.exec(value) : precision === 'MONTH' ? MONTH_PATTERN.exec(value) : DAY_PATTERN.exec(value);
  if (!match) {
    const formats = { YEAR: 'YYYY', MONTH: 'YYYY-MM', DAY: 'YYYY-MM-DD' } as const;
    throw new PartialDateError(`A ${precision} value must use the ${formats[precision]} format`);
  }
  const year = Number(match[1]);
  const month = match[2] ? Number(match[2]) : 1;
  const day = match[3] ? Number(match[3]) : 1;
  if (year < MIN_YEAR) throw new PartialDateError(`Dates before ${MIN_YEAR} are not accepted`);

  let parsed: PartialDate;
  try {
    parsed = PartialDate.calendar(precision, year, month, day);
  } catch {
    throw new PartialDateError('Invalid calendar date');
  }

  // A civil period is "in the future" only if it starts after today in the
  // most advanced zone on Earth (UTC+14), so no zone's "today" is refused.
  if (refuseFuture && parsed.dayRange()!.first > Math.floor((now.getTime() + MAX_OFFSET_MS) / DAY_MS)) {
    throw new PartialDateError('Date cannot be in the future');
  }
  return parsed;
}

// ---------------------------------------------------------------------------
// Database mapping (the only reader of the raw columns)
// ---------------------------------------------------------------------------

export interface PartialDateColumns {
  at?: Date | null;
  on?: Date | null;
  precision: DatePrecision | null;
  timeZone?: string | null;
  timeZoneSource?: TimeZoneSource | null;
}

/** Row → PartialDate. Returns null when the field was never provided (precision NULL). */
export function fromColumns(columns: PartialDateColumns): PartialDate | null {
  switch (columns.precision) {
    case null:
      return null;
    case 'UNKNOWN':
      return PartialDate.unknown();
    case 'DATETIME':
      if (!columns.at) throw new PartialDateError('DATETIME row without an instant');
      return PartialDate.instant(columns.at.getTime(), columns.timeZone ?? null, columns.timeZoneSource ?? 'NOT_CAPTURED');
    default: {
      if (!columns.on) throw new PartialDateError('Calendar row without a date');
      const d = columns.on;
      return PartialDate.calendar(columns.precision, d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    }
  }
}

/** PartialDate → column values (NULL partial date = field not provided). */
export function toColumns(date: PartialDate | null): Required<PartialDateColumns> {
  if (date === null) return { at: null, on: null, precision: null, timeZone: null, timeZoneSource: null };
  const s = date.serialize();
  switch (s.precision) {
    case 'UNKNOWN':
      return { at: null, on: null, precision: 'UNKNOWN', timeZone: null, timeZoneSource: null };
    case 'DATETIME':
      return { at: new Date(s.value), on: null, precision: 'DATETIME', timeZone: s.timeZone, timeZoneSource: s.timeZoneSource };
    default: {
      const first = date.dayRange()!.first;
      return { at: null, on: new Date(first * DAY_MS), precision: s.precision, timeZone: null, timeZoneSource: null };
    }
  }
}

// ---------------------------------------------------------------------------
// Time zones (plan §4.2a, amendment 1)
// ---------------------------------------------------------------------------

interface TemporalLike {
  Now: { zonedDateTimeISO(timeZone: string): { timeZoneId: string } };
}

/**
 * Validates an IANA zone known to the runtime and normalises its letter
 * case, keeping aliases as given (amendment 1: `Asia/Calcutta` and
 * `Asia/Kolkata` are both accepted and stored as sent). Offset-style ids
 * (`+05:30`, `GMT+5`) are refused. Returns null when invalid.
 */
export function normalizeTimeZone(id: unknown): string | null {
  if (typeof id !== 'string' || id.length === 0 || id.length > 64 || !/^[A-Za-z]/.test(id)) {
    return null;
  }
  try {
    // Throws RangeError for unknown zones.
    new Intl.DateTimeFormat('en-US', { timeZone: id });
  } catch {
    return null;
  }
  const temporal = (globalThis as { Temporal?: TemporalLike }).Temporal;
  if (temporal) {
    try {
      return temporal.Now.zonedDateTimeISO(id).timeZoneId;
    } catch {
      return null;
    }
  }
  return id;
}

/** UTC offset in minutes of `timeZone` at the instant. */
export function offsetMinutesAt(timeZone: string, epochMs: number): number {
  const part = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(new Date(epochMs))
    .find((p) => p.type === 'timeZoneName')?.value;
  if (!part || part === 'GMT') return 0;
  const m = /^GMT([+-])(\d{2}):(\d{2})$/.exec(part);
  if (!m) throw new PartialDateError('Unrecognised offset');
  const minutes = Number(m[2]) * 60 + Number(m[3]);
  return m[1] === '-' ? -minutes : minutes;
}

function offsetOfIsoString(value: string): number {
  if (value.endsWith('Z')) return 0;
  const m = /([+-])(\d{2}):(\d{2})$/.exec(value)!;
  const minutes = Number(m[2]) * 60 + Number(m[3]);
  return m[1] === '-' ? -minutes : minutes;
}

function civilDayInZone(epochMs: number, timeZone: string): number {
  return Math.floor((epochMs + offsetMinutesAt(timeZone, epochMs) * 60_000) / DAY_MS);
}

// ---------------------------------------------------------------------------
// Civil calendar helpers
// ---------------------------------------------------------------------------

function epochDay(year: number, month: number, day: number): number {
  return Math.floor(Date.UTC(year, month - 1, day) / DAY_MS);
}

function assertValidCivilDate(year: number, month: number, day: number): void {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day) || year < 1 || year > 9999) {
    throw new PartialDateError('Invalid calendar date');
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    throw new PartialDateError('Invalid calendar date');
  }
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, '0');
}
