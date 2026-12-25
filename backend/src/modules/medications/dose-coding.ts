import { BadRequestException } from '@nestjs/common';

import { Prisma } from '../../generated/prisma/client.js';
import { resolveUnit } from '../units/unit-conversion.js';
import type { ResolvedUnit } from '../units/unit-registry.js';
import { VOCABULARY_BY_KEY, matchWholeText } from '../vocabularies/vocabulary-registry.js';
import { TERM_CODE } from '../vocabularies/vocabulary.types.js';

/**
 * Structured dosage (M2.3 stage D, D7). The platform records what she says she takes: an exact amount and a registry
 * unit. It never validates a dose against a clinical range and never suggests, changes or stops a medication.
 */

/** The quantity kinds a dose can be written in. A length, a temperature or a pressure is not a dose. */
export const DOSE_UNIT_KINDS: ReadonlySet<string> = new Set([
  'MASS', 'VOLUME', 'INTERNATIONAL_UNIT', 'ARBITRARY_UNIT', 'COUNT_TABLET', 'COUNT_CAPSULE', 'COUNT_PUFF', 'COUNT_DROP', 'COUNT_PATCH',
]);

/** A plain positive decimal that fits the column: up to 8 digits, then up to 6 after the point; no sign, exponent or separator. */
const DOSE_AMOUNT = /^[0-9]{1,8}(\.[0-9]{1,6})?$/;

/** The columns the server writes from a structured dose, including the legacy text derived from it. */
export const DOSE_COLUMNS: readonly string[] = ['doseAmount', 'doseUnitCode', 'doseMapping', 'dosage', 'dosageUnit'];
export const ROUTE_COLUMNS: readonly string[] = ['routeCode', 'routeVersion', 'route'];
export const FORM_COLUMNS: readonly string[] = ['formCode', 'formVersion'];
/** Columns derived from what she sent, so they are not listed as fields she edited. */
export const DERIVED_MEDICATION_COLUMNS: readonly string[] = [...DOSE_COLUMNS, ...ROUTE_COLUMNS, ...FORM_COLUMNS];

/** Exact amount text, or null when it is not a plain positive decimal. */
export function readDoseAmount(text: unknown): string | null {
  // No trimming here: the request is trimmed on the way in, and a legacy value is read exactly as stored (the migration reads it the same way).
  const trimmed = typeof text === 'number' ? numberToPlain(text) : typeof text === 'string' ? text : null;
  if (trimmed === null || !DOSE_AMOUNT.test(trimmed) || /^0+(\.0+)?$/.test(trimmed)) return null;
  return new Prisma.Decimal(trimmed).toFixed();
}

function numberToPlain(value: number): string | null {
  // A JSON number is accepted only when its shortest text is already a plain decimal (no exponent).
  if (!Number.isFinite(value)) return null;
  const text = String(value);
  return /e/i.test(text) ? null : text;
}

/** The registry unit a dose unit text stands for, or null: a known unit of a dose kind, read exactly like any other unit. */
export function readDoseUnit(text: unknown): ResolvedUnit | null {
  if (typeof text !== 'string') return null;
  const general = resolveUnit(text);
  if (general.unit) return DOSE_UNIT_KINDS.has(general.unit.kind) ? general.unit : null;
  for (const kind of DOSE_UNIT_KINDS) {
    const scoped = resolveUnit(text, { kind });
    if (scoped.unit) return scoped.unit;
  }
  return null;
}

/** What a legacy dosage text and unit stand for when both can be read exactly (the migration backfill reads them the same way). */
export function readLegacyDose(dosage: string | null, dosageUnit: string | null): { amount: string; unit: ResolvedUnit } | null {
  if (dosage === null || dosageUnit === null) return null;
  const amount = readDoseAmount(dosage);
  const unit = readDoseUnit(dosageUnit);
  return amount !== null && unit !== null ? { amount, unit } : null;
}

export interface DoseInput {
  doseAmount?: string | number | null;
  doseUnit?: string | null;
  dosage?: string | null;
  dosageUnit?: string | null;
}

export type DoseColumns = {
  doseAmount: Prisma.Decimal | null;
  doseUnitCode: string | null;
  doseMapping: 'STRUCTURED' | null;
  dosage: string | null;
  dosageUnit: string | null;
};

const CLEARED: DoseColumns = { doseAmount: null, doseUnitCode: null, doseMapping: null, dosage: null, dosageUnit: null };

/**
 * The strict write rule: a dose is sent either as `doseAmount` and `doseUnit`, or as the legacy `dosage` and `dosageUnit`
 * text, and the legacy text is accepted only when it reads exactly (a plain number and a unit of the registry); both
 * parts always travel together; the two forms are never mixed. `undefined` means no dose field was sent; an all-null send
 * clears the dose. The legacy text columns are then written from the structured values, so the two cannot disagree.
 */
export function resolveDose(input: DoseInput): DoseColumns | undefined {
  const structured = input.doseAmount !== undefined || input.doseUnit !== undefined;
  const legacy = input.dosage !== undefined || input.dosageUnit !== undefined;

  if (!structured && !legacy) return undefined;
  if (structured && legacy) {
    throw new BadRequestException('Send the dose either as doseAmount and doseUnit or as dosage and dosageUnit, not both');
  }

  const amountIn = structured ? input.doseAmount : input.dosage;
  const unitIn = structured ? input.doseUnit : input.dosageUnit;
  const names = structured ? ['doseAmount', 'doseUnit'] : ['dosage', 'dosageUnit'];
  const blank = (value: unknown) => value === null || (typeof value === 'string' && value.trim() === '');

  if (amountIn !== undefined && unitIn !== undefined && blank(amountIn) && blank(unitIn)) return CLEARED;

  if (amountIn === undefined || unitIn === undefined || blank(amountIn) || blank(unitIn)) {
    throw new BadRequestException(`A dose needs both ${names[0]} and ${names[1]} (or both empty to clear it)`);
  }

  const amount = readDoseAmount(amountIn);
  if (amount === null) {
    throw new BadRequestException(`${names[0]} must be a plain positive number such as 500 or 0.5 (at most 8 digits, then up to 6 after the point)`);
  }

  const unit = readDoseUnit(unitIn);
  if (unit === null) {
    throw new BadRequestException(`${names[1]} must be a unit from the unit registry that can measure a dose, such as mg, mL, tablet or IU (see GET /health/units)`);
  }

  return { doseAmount: new Prisma.Decimal(amount), doseUnitCode: unit.code, doseMapping: 'STRUCTURED', dosage: amount, dosageUnit: unit.display };
}

export interface ListedTerm {
  code: string;
  display: string;
  version: number;
}

/** A current term of a vocabulary by code, else a 400 that names the vocabulary. */
function currentTerm(vocabularyKey: string, code: string, field: string): ListedTerm {
  const vocabulary = VOCABULARY_BY_KEY.get(vocabularyKey);
  const found = TERM_CODE.test(code) ? vocabulary?.terms.find((item) => item.code === code && item.status === 'ACTIVE') : undefined;
  if (!vocabulary || !found) {
    throw new BadRequestException(`${field} must be a current term of the ${vocabularyKey} vocabulary (see GET /health/vocabularies/${vocabularyKey})`);
  }
  return { code: found.code, display: found.display, version: vocabulary.version };
}

/** The route: a chosen term, or legacy text that equals a term exactly. Anything else is refused, never guessed. */
export function resolveRoute(input: { routeCode?: string | null; route?: string | null }) {
  if (input.routeCode === undefined && input.route === undefined) return undefined;

  const chosen = input.routeCode ?? null;
  const text = typeof input.route === 'string' ? input.route.trim() : input.route ?? null;

  if (chosen === null && (text === null || text === '')) {
    return { routeCode: null, routeVersion: null, route: null };
  }

  let term: ListedTerm | undefined;

  if (chosen !== null) {
    term = currentTerm('route', chosen, 'routeCode');
    if (text !== null && text !== '') {
      const matched = matchWholeText('route', text);
      if (!matched || matched.code !== term.code) {
        throw new BadRequestException('route and routeCode disagree: send only routeCode');
      }
    }
  } else {
    const matched = matchWholeText('route', text);
    if (!matched) {
      throw new BadRequestException('route must be a route term such as "By mouth" or "On the skin": send routeCode (see GET /health/vocabularies/route)');
    }
    term = currentTerm('route', matched.code, 'route');
  }

  return { routeCode: term.code, routeVersion: term.version, route: term.display };
}

/** The form of the medication, by term. */
export function resolveForm(input: { formCode?: string | null }) {
  if (input.formCode === undefined) return undefined;
  if (input.formCode === null) return { formCode: null, formVersion: null };
  const term = currentTerm('dosage-form', input.formCode, 'formCode');
  return { formCode: term.code, formVersion: term.version };
}

/** A reported dose on a dose log: both parts or neither. */
export function resolveReportedDose(input: { reportedDoseAmount?: string | number | null; reportedDoseUnit?: string | null }) {
  if (input.reportedDoseAmount === undefined && input.reportedDoseUnit === undefined) return undefined;

  const blank = (value: unknown) => value === null || (typeof value === 'string' && value.trim() === '');
  if (blank(input.reportedDoseAmount) && blank(input.reportedDoseUnit) && input.reportedDoseAmount !== undefined && input.reportedDoseUnit !== undefined) {
    return { reportedDoseAmount: null, reportedDoseUnitCode: null };
  }
  if (input.reportedDoseAmount === undefined || input.reportedDoseUnit === undefined || blank(input.reportedDoseAmount) || blank(input.reportedDoseUnit)) {
    throw new BadRequestException('A reported dose needs both reportedDoseAmount and reportedDoseUnit (or both empty to clear it)');
  }

  const amount = readDoseAmount(input.reportedDoseAmount);
  if (amount === null) {
    throw new BadRequestException('reportedDoseAmount must be a plain positive number such as 500 or 0.5');
  }
  const unit = readDoseUnit(input.reportedDoseUnit);
  if (unit === null) {
    throw new BadRequestException('reportedDoseUnit must be a unit from the unit registry that can measure a dose (see GET /health/units)');
  }

  return { reportedDoseAmount: new Prisma.Decimal(amount), reportedDoseUnitCode: unit.code };
}

/** A readable summary of a schedule, derived from its own fields: the schedule is the one authority for how often. */
export function describeSchedule(schedule: { frequencyType: string; timesOfDay: string[]; daysOfWeek: number[]; intervalDays: number | null }): string {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const times = schedule.timesOfDay.length > 0 ? ` at ${[...schedule.timesOfDay].sort().join(', ')}` : '';
  switch (schedule.frequencyType) {
    case 'ONCE': return `Once${times}`;
    case 'DAILY': return `Every day${times}`;
    case 'WEEKLY': return `Every week${schedule.daysOfWeek.length ? ` on ${[...schedule.daysOfWeek].sort((a, b) => a - b).map((day) => days[day - 1] ?? String(day)).join(', ')}` : ''}${times}`;
    case 'SELECTED_DAYS': return `On ${[...schedule.daysOfWeek].sort((a, b) => a - b).map((day) => days[day - 1] ?? String(day)).join(', ')}${times}`;
    case 'EVERY_N_DAYS': return `Every ${schedule.intervalDays ?? '?'} days${times}`;
    case 'AS_NEEDED': return 'As needed';
    default: return schedule.frequencyType;
  }
}
