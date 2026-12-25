import { PartialDate, PartialDateError, normalizeTimeZone } from '../health-records/partial-date.js';
import { storedDate, type RecordDateField } from '../health-records/record-dates.js';
import type { ObservationFlag, SourceRow, TimePoint } from './dataset.types.js';

/**
 * From a stored row to a time, without inventing any (M11.1 Stage C, plan D8; ADR-046).
 *
 * - `DATETIME`: the instant, and its civil day **in the zone the record was captured in**; where none was captured the
 *   day is the UTC day and the point says so (`ZONE_NOT_CAPTURED`). Never the preference zone, never the server's.
 * - `DAY`: that day. `MONTH` and `YEAR`: kept as a period and **never given a day** (`COARSE_DATE`).
 * - `UNKNOWN`, no date, or an unreadable one: no time (`null`); the caller leaves the record out and counts it.
 *
 * Built on `PartialDate` and the record-date reader, so the platform has one reading of a stored date. Pure.
 */
export type TimeSource =
  /** A logical partial date of a record (`<field>At/On/Precision/TimeZone/TimeZoneSource`), or its calendar-only form. */
  | { kind: 'partial'; field: string; flag?: ObservationFlag }
  /** A plain calendar-date column: a DAY. */
  | { kind: 'day'; column: string }
  /** A plain instant column, in the zone of `zone` where a column names one (her stated zone), else not captured. */
  | { kind: 'instant'; column: string; zone?: string };

export interface ReadTime {
  point: TimePoint;
  flags: ObservationFlag[];
}

const DAY_MS = 86_400_000;
const INSTANT_TEXT = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})(\.\d{1,6})?Z?$/;
const DAY_TEXT = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A stored timestamp (the database holds UTC without a zone mark); null when it is not one. */
function instantOf(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const match = INSTANT_TEXT.exec(value);
  if (!match) return null;
  const date = new Date(`${match[1]}T${match[2]}${(match[3] ?? '').slice(0, 4)}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** A stored calendar date; null when it is not a real one. */
function dayOf(value: unknown): Date | null {
  if (typeof value !== 'string' || !DAY_TEXT.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
}

const isoDay = (epochDay: number): string => new Date(epochDay * DAY_MS).toISOString().slice(0, 10);

/** The five columns of a logical field, named as the record-date reader names them (a calendar-only field has no instant or zone). */
function fieldColumns(field: string) {
  return { at: `${field}At`, on: `${field}On`, precision: `${field}Precision`, timeZone: `${field}TimeZone`, timeZoneSource: `${field}TimeZoneSource` };
}

/** The partial date a logical field holds in a JSON row, through the platform's own reader; null when absent or unreadable. */
function partialOf(row: SourceRow, field: string): PartialDate | null {
  const names = fieldColumns(field);
  const typed: Record<string, unknown> = {
    [names.at]: instantOf(row[names.at]),
    [names.on]: dayOf(row[names.on]),
    [names.precision]: row[names.precision] ?? null,
    [names.timeZone]: row[names.timeZone] ?? null,
    [names.timeZoneSource]: row[names.timeZoneSource] ?? null,
  };
  try {
    return storedDate(typed, field as RecordDateField);
  } catch (error) {
    if (error instanceof PartialDateError) return null;
    throw error;
  }
}

function pointOf(date: PartialDate): ReadTime | null {
  const shown = date.serialize();
  switch (shown.precision) {
    case 'UNKNOWN':
      return null;
    case 'DAY':
      return { point: { precision: 'DAY', day: shown.value }, flags: [] };
    case 'MONTH':
      return { point: { precision: 'MONTH', month: shown.value }, flags: ['COARSE_DATE'] };
    case 'YEAR':
      return { point: { precision: 'YEAR', year: Number(shown.value) }, flags: ['COARSE_DATE'] };
    case 'DATETIME': {
      if (shown.timeZone === null) {
        // no capture zone: the UTC day, and the point says it is not the civil day she lived
        return { point: { precision: 'DATETIME', instant: shown.value, day: shown.value.slice(0, 10), zone: 'UTC' }, flags: ['ZONE_NOT_CAPTURED'] };
      }
      const range = date.dayRange();
      return { point: { precision: 'DATETIME', instant: shown.value, day: isoDay(range!.first), zone: shown.timeZone }, flags: [] };
    }
  }
}

/** One source's time in a row, or null when the row has none there. */
export function readTime(row: SourceRow, source: TimeSource): ReadTime | null {
  let date: PartialDate | null = null;
  try {
    if (source.kind === 'partial') {
      date = partialOf(row, source.field);
    } else if (source.kind === 'day') {
      const day = dayOf(row[source.column]);
      date = day ? PartialDate.calendar('DAY', day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate()) : null;
    } else {
      const instant = instantOf(row[source.column]);
      const zone = source.zone ? normalizeTimeZone(row[source.zone]) : null;
      date = instant ? PartialDate.instant(instant.getTime(), zone, zone ? 'REQUEST' : 'NOT_CAPTURED') : null;
    }
  } catch (error) {
    if (error instanceof PartialDateError) return null;
    throw error;
  }
  const read = date ? pointOf(date) : null;
  if (read && source.kind === 'partial' && source.flag) read.flags.push(source.flag);
  return read;
}

/** The first of several sources that gives a time, in order: a stated priority, never a guess between them. */
export function firstTime(row: SourceRow, sources: readonly TimeSource[]): ReadTime | null {
  for (const source of sources) {
    const read = readTime(row, source);
    if (read) return read;
  }
  return null;
}

/** The first and last civil day a time covers (a month or a year is the whole period), as YYYY-MM-DD. */
export function dayInterval(point: TimePoint): { first: string; last: string } {
  switch (point.precision) {
    case 'DATETIME':
    case 'DAY':
      return { first: point.day!, last: point.day! };
    case 'MONTH': {
      const [year, month] = point.month!.split('-').map(Number);
      return { first: `${point.month}-01`, last: `${point.month}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, '0')}` };
    }
    case 'YEAR':
      return { first: `${String(point.year).padStart(4, '0')}-01-01`, last: `${String(point.year).padStart(4, '0')}-12-31` };
  }
}
