import { BadRequestException } from '@nestjs/common';
import { IsIn, IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';

import type { Prisma, RecordSource, VerificationStatus } from '../../generated/prisma/client.js';
import { DATE_REGISTRY } from './date-registry.js';
import { informationClassOfPair, type HealthRecordClass } from './provenance.js';
import {
  DATE_PRECISIONS,
  PartialDate,
  PartialDateError,
  fromColumns,
  normalizeTimeZone,
  parsePartialDate,
  toColumns,
  type DatePrecision,
  type SerializedPartialDate,
  type TimeZoneSource,
} from './partial-date.js';

/**
 * Partial dates on the shared condition and health-event records (M1.5 stage
 * C, plan §3.1, §4, ADR-046). This is the one mapper between API input,
 * PartialDate and the raw `<field>At / On / Precision / TimeZone /
 * TimeZoneSource` columns (conformance test): services, the profile overview
 * and responses go through it.
 */

/** API input of one partial date (plan §4.3). */
export class PartialDateInputDto {
  @ValidateIf((_object, value) => value !== null)
  @IsString()
  @MaxLength(40)
  value!: string | null;

  @IsIn(DATE_PRECISIONS)
  precision!: DatePrecision;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  timeZone?: string;
}

/** Every logical partial date of a record: those that exist (M1.5) and those M2.8 stages B to D add (see date-registry.ts). */
export type RecordDateField =
  | 'occurred' | 'ended' | 'diagnosed' | 'resolved'
  | 'started' | 'prescribed' | 'collected' | 'reported' | 'document' | 'measured';

/**
 * The columns of one logical date. All follow `<field>At / On / Precision / TimeZone / TimeZoneSource`, except a
 * document's date, whose existing instant column is `documentDate` and keeps its name (and its API name).
 */
export function recordDateColumnNames(field: RecordDateField) {
  return {
    at: field === 'document' ? 'documentDate' : `${field}At`,
    on: `${field}On`,
    precision: `${field}Precision`,
    timeZone: `${field}TimeZone`,
    timeZoneSource: `${field}TimeZoneSource`,
  } as const;
}

export interface RecordDateInput {
  /** The partial-date object (`<field>On`); null clears the field. */
  date?: PartialDateInputDto | null;
  /** The legacy instant (`<field>At`): DATETIME with an offset; null clears the field. */
  legacyInstant?: string | null;
  /** Optional request zone for the legacy instant. */
  legacyTimeZone?: string;
}

/** Her validated preference zone at capture time, or null (plan §4.2a.3). */
export async function preferenceTimeZone(tx: Prisma.TransactionClient, userId: string): Promise<string | null> {
  const preferences = await tx.userPreferences.findUnique({ where: { userId }, select: { timeZone: true } });
  return preferences ? normalizeTimeZone(preferences.timeZone) : null;
}

/**
 * Parses one date field. Returns undefined when the field was not sent, null
 * when it is cleared, otherwise the PartialDate (with its capture context for
 * DATETIME: request zone, else preference, else NOT_CAPTURED). Throws 400.
 */
export function parseRecordDate(
  field: RecordDateField,
  input: RecordDateInput,
  preferenceZone: string | null,
): PartialDate | null | undefined {
  const names = recordDateColumnNames(field);
  const hasDate = input.date !== undefined;
  const hasLegacy = input.legacyInstant !== undefined;
  if (hasDate && hasLegacy) {
    throw new BadRequestException(`Send either ${names.on} or ${names.at}, not both`);
  }
  if (input.legacyTimeZone !== undefined && !hasLegacy) {
    throw new BadRequestException(`timeZone applies only to ${names.at}; put it inside ${names.on} instead`);
  }
  if (!hasDate && !hasLegacy) return undefined;
  if (input.date === null || input.legacyInstant === null) return null;

  try {
    const raw = hasDate
      ? { value: input.date!.value, precision: input.date!.precision, ...(input.date!.timeZone !== undefined ? { timeZone: input.date!.timeZone } : {}) }
      : { value: input.legacyInstant!, precision: 'DATETIME' as const, ...(input.legacyTimeZone !== undefined ? { timeZone: input.legacyTimeZone } : {}) };
    // History and planned appointments: shared records never refused future dates.
    return parsePartialDate(raw, { allowed: DATE_PRECISIONS, preferenceTimeZone: preferenceZone, refuseFuture: false });
  } catch (error) {
    if (error instanceof PartialDateError) throw new BadRequestException(`${field}: ${error.message}`);
    throw error;
  }
}

/** Column values for one field (`null` clears every column of the field). */
export function recordDateColumns(field: RecordDateField, date: PartialDate | null): Record<string, unknown> {
  const columns = toColumns(date);
  const names = recordDateColumnNames(field);
  return {
    [names.at]: columns.at,
    [names.on]: columns.on,
    [names.precision]: columns.precision,
    [names.timeZone]: columns.timeZone,
    [names.timeZoneSource]: columns.timeZoneSource,
  };
}

/** The stored partial date of one field, or null when it was never provided. */
export function readRecordDate(row: Record<string, unknown>, field: RecordDateField): PartialDate | null {
  const names = recordDateColumnNames(field);
  return fromColumns({
    at: (row[names.at] as Date | null | undefined) ?? null,
    on: (row[names.on] as Date | null | undefined) ?? null,
    precision: (row[names.precision] as DatePrecision | null | undefined) ?? null,
    timeZone: (row[names.timeZone] as string | null | undefined) ?? null,
    timeZoneSource: (row[names.timeZoneSource] as TimeZoneSource | null | undefined) ?? null,
  });
}

/** Certain reversal only (plan §3.6, §4.2): never refuses an overlap or an indeterminate pair. */
export function assertRecordDateOrder(start: PartialDate | null, end: PartialDate | null, message: string): void {
  if (start && end && start.compare(end) === 'AFTER') throw new BadRequestException(message);
}

/**
 * Response shape of a record with partial dates (plan §4.3): `<field>On` is
 * the serialised partial date (never a stored first-of-period value),
 * `<field>At` keeps the instant only for DATETIME, and the raw precision and
 * zone columns are not exposed separately.
 */
export function withRecordDates<T extends Record<string, unknown>>(row: T, fields: readonly RecordDateField[]): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row };
  for (const field of fields) {
    const date = readRecordDate(row, field);
    const serialized: SerializedPartialDate | null = date ? date.serialize() : null;
    const names = recordDateColumnNames(field);
    out[names.on] = serialized;
    out[names.at] = serialized?.precision === 'DATETIME' ? row[names.at] : null;
    delete out[names.precision];
    delete out[names.timeZone];
    delete out[names.timeZoneSource];
  }
  return out;
}

// ---------------------------------------------------------------------------
// M2.8: partial dates on records that used to hold plain instants
// ---------------------------------------------------------------------------

/**
 * The stored date of one field. An instant with no precision beside it (a writer that set only the instant column) is
 * that instant; no precision and no instant means the date was never captured (null).
 */
export function storedDate(row: Record<string, unknown>, field: RecordDateField): PartialDate | null {
  const names = recordDateColumnNames(field);
  const instant = row[names.at] as Date | null | undefined;
  if ((row[names.precision] ?? null) === null) {
    return instant ? PartialDate.instant(instant.getTime(), null, 'NOT_CAPTURED') : null;
  }
  return readRecordDate(row, field);
}

export type DateBasis = HealthRecordClass | 'NOT_CAPTURED';

/** How an unknown date came to be unknown (owner decision D6): stated (the record's information class) or never captured. */
export type RecordDateView = SerializedPartialDate | (SerializedPartialDate & { basis: DateBasis }) | null;

/**
 * The response form of one date (M2.8, D6). A stated UNKNOWN carries the record's information class as `basis`; a start or
 * single date that was never captured reads as UNKNOWN with basis `NOT_CAPTURED`; an end date that is not set means "not
 * ended" and stays null.
 */
export function dateView(row: Record<string, unknown>, table: string, field: RecordDateField, date: PartialDate | null = storedDate(row, field)): RecordDateView {
  const role = DATE_REGISTRY[table][field].role;
  if (date === null) {
    return role === 'END' ? null : { value: null, precision: 'UNKNOWN', basis: 'NOT_CAPTURED' };
  }
  const serialized = date.serialize();
  return serialized.precision === 'UNKNOWN'
    ? { ...serialized, basis: informationClassOfPair(row.source as RecordSource, row.verification as VerificationStatus) }
    : serialized;
}

/** A row with `<field>On` views, the instant kept only for DATETIME, and the raw precision and zone columns removed. */
export function withDeclaredDates<T extends object>(row: T, table: string, fields: readonly RecordDateField[]): T {
  const source = row as Record<string, unknown>;
  const out: Record<string, unknown> = { ...source };
  for (const field of fields) {
    const names = recordDateColumnNames(field);
    const date = storedDate(source, field);
    out[names.on] = dateView(source, table, field, date);
    out[names.at] = date?.precision === 'DATETIME' ? source[names.at] : null;
    delete out[names.precision];
    delete out[names.timeZone];
    delete out[names.timeZoneSource];
  }
  return out as T;
}

/**
 * The date a request sends for one field: the partial-date object `<field>On`, or the legacy instant, which is accepted
 * exactly as before M2.8 (any ISO date or date-time the request validation allows). Undefined: not sent. Null: cleared.
 */
export function requestDate(
  field: RecordDateField,
  dto: object,
  preferenceZone: string | null,
  existing: PartialDate | null = null,
): PartialDate | null | undefined {
  const parsed = parseRequestDate(field, dto, preferenceZone);
  // The same instant sent again keeps how it was captured: a capture zone belongs to the instant and is never rewritten.
  if (parsed?.precision === 'DATETIME' && existing?.precision === 'DATETIME' && parsed.sortKey() === existing.sortKey()) {
    return existing;
  }
  return parsed;
}

function parseRequestDate(field: RecordDateField, dto: object, preferenceZone: string | null): PartialDate | null | undefined {
  const names = recordDateColumnNames(field);
  const body = dto as Record<string, unknown>;
  const object = body[names.on] as PartialDateInputDto | null | undefined;
  const instant = body[names.at] as string | null | undefined;

  if (object !== undefined && instant !== undefined) {
    throw new BadRequestException(`Send either ${names.on} or ${names.at}, not both`);
  }
  if (object !== undefined) return parseRecordDate(field, { date: object }, preferenceZone);
  if (instant === undefined) return undefined;
  if (instant === null || instant === '') return null;

  const epochMs = Date.parse(instant);
  if (Number.isNaN(epochMs)) throw new BadRequestException(`Invalid ${names.at}`);
  return preferenceZone
    ? PartialDate.instant(epochMs, preferenceZone, 'PREFERENCE')
    : PartialDate.instant(epochMs, null, 'NOT_CAPTURED');
}

/** The fields of a request that name a date, and the stored columns those dates occupy (for edit lists, which name what she sent). */
export function dateEditFields(dto: object, fields: readonly RecordDateField[]) {
  const body = dto as Record<string, unknown>;
  const sent: string[] = [];
  const columns: string[] = [];
  for (const field of fields) {
    const names = recordDateColumnNames(field);
    columns.push(...Object.values(names));
    if (body[names.at] !== undefined) sent.push(names.at);
    if (body[names.on] !== undefined) sent.push(names.on);
  }
  return { sent, columns };
}

/** True only when the instant is before every moment the date could be (D7: refuse only what is certainly wrong). */
export function certainlyBefore(instant: Date, date: PartialDate | null): boolean {
  const range = date?.instantRange();
  return range ? instant.getTime() < range.start : false;
}

/** True only when the instant is after every moment the date could be. */
export function certainlyAfter(instant: Date, date: PartialDate | null): boolean {
  const range = date?.instantRange();
  return range ? instant.getTime() >= range.endExclusive : false;
}

/**
 * Newest start first, a period ordered by its start; a start that is UNKNOWN is ordered by when the record was saved
 * (ordering only: it is never shown as the date). Ties by id, descending, as before. Each key is computed once.
 */
export function newestStartFirst<R extends { id: string; createdAt?: Date }>(rows: R[], field: RecordDateField): R[] {
  return rows
    .map((row) => ({ row, key: storedDate(row as unknown as Record<string, unknown>, field)?.sortKey() ?? row.createdAt?.getTime() ?? 0 }))
    .sort((a, b) => (a.key !== b.key ? b.key - a.key : b.row.id.localeCompare(a.row.id)))
    .map((item) => item.row);
}
