import type { Prisma } from '../../generated/prisma/client.js';
import { calendarDayOf } from '../cycle-calendar/cycle-day.js';
import type { PartialDate } from '../health-records/partial-date.js';
import { storedDate, type RecordDateField } from '../health-records/record-dates.js';
import { Rational } from '../units/rational.js';
import { UNIT_BY_CODE } from '../units/unit-registry.js';
import { DUPLICATE_SETTINGS, text, type Detail, type DuplicateType, type MatchItem, type When } from './duplicate-rules.js';

/**
 * Reads one subject's records of one type and says, for each, what the rules compare (M2.4). A record that cannot be
 * compared (for example a date known only to the month, where the rule needs a day) is left out. Reads only.
 */
export const MAX_RECORDS_COMPARED = 20_000;

type Row = Record<string, any>;

export interface ShownRecord {
  id: string;
  createdAt: Date;
  source: string;
  verification: string;
  inputChannel: string;
  revision: number;
  lastCorrectedAt: Date | null;
  /** The stored values the rule looked at, so that she can compare them herself. */
  fields: Row;
}

export interface LoadedItem extends MatchItem {
  shown: ShownRecord;
  /** Rises with every change to the record: what a decision was made about. */
  version: number;
  /** Set aside as a duplicate: never offered and never decided on (A1). */
  setAside: boolean;
}

const DAY_MS = 86_400_000;
const FOREVER = Number.MAX_SAFE_INTEGER;
const MARKERS = { id: true, createdAt: true, source: true, verification: true, inputChannel: true, revision: true, lastCorrectedAt: true } as const;
const dates = (field: RecordDateField) => ({ [`${field}At`]: true, [`${field}On`]: true, [`${field}Precision`]: true, [`${field}TimeZone`]: true, [`${field}TimeZoneSource`]: true });

const dayNumber = (value: Date | string): number => Math.floor(new Date(value).getTime() / DAY_MS);
const isoDay = (value: Date | null): string | null => (value ? value.toISOString().slice(0, 10) : null);
const decimal = (value: { toFixed(): string } | null | undefined): string | null => (value === null || value === undefined ? null : value.toFixed());
const number = (value: number | null | undefined): Detail => (value === null || value === undefined ? null : String(value));
const serialized = (date: PartialDate | null) => date?.serialize() ?? null;
/** A stated value of a date, as a detail: unknown dates give nothing to differ about. */
const dateDetail = (date: PartialDate | null): Detail => serialized(date)?.value ?? null;

function when(date: PartialDate | null, zone: string | null): When {
  const day = calendarDayOf(date, zone);
  const value = serialized(date);
  return { day: day === null ? null : dayNumber(`${day}T00:00:00Z`), instant: value?.precision === 'DATETIME' ? Date.parse(value.value) : null };
}

const item = (row: Row, fields: Row, rest: Omit<MatchItem, 'id'>): LoadedItem => ({
  id: row.id,
  ...rest,
  version: row.version ?? row.revision,
  setAside: Boolean(row.duplicateOfId),
  shown: { id: row.id, createdAt: row.createdAt, source: row.source, verification: row.verification, inputChannel: row.inputChannel, revision: row.revision, lastCorrectedAt: row.lastCorrectedAt, fields },
});

/** The coded term when there is one; otherwise the text. A coded and an uncoded record never share a key. */
const termKey = (row: Row, textColumn: string): string => (row.termCode ? `code:${row.termVocabulary}:${row.termCode}` : `text:${text(row[textColumn])}`);

/** A value in the registry's base unit, exactly; text units are compared as written. */
function valueKey(value: string, unitCode: string | null, unit: string): string {
  const known = unitCode ? UNIT_BY_CODE.get(unitCode) : undefined;
  if (!known) return `${text(unit)}:${value}`;
  const base = Rational.parseDecimal(value).mul(known.factorRatio).add(known.offsetRatio);
  return `${known.kind}:${base.numerator}/${base.denominator}`;
}

const newest = <A>(args: A) => ({ ...args, orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }], take: MAX_RECORDS_COMPARED + 1 });

type Loader = (tx: Prisma.TransactionClient, userId: string, zone: string | null) => Promise<{ items: LoadedItem[]; read: number }>;

const loader = (read: (tx: Prisma.TransactionClient, userId: string) => Promise<Row[]>, map: (rows: Row[], zone: string | null) => Array<LoadedItem | null>): Loader =>
  async (tx, userId, zone) => {
    const rows = await read(tx, userId);
    return { items: map(rows.slice(0, MAX_RECORDS_COMPARED), zone).filter((value): value is LoadedItem => value !== null), read: rows.length };
  };

const each = (map: (row: Row, zone: string | null) => LoadedItem | null) => (rows: Row[], zone: string | null) => rows.map((row) => map(row, zone));

function measurements(rows: Row[], zone: string | null): Array<LoadedItem | null> {
  // The two readings of a blood pressure are one thing: compared, shown and named by their pairing id.
  const pairs = new Map<string, Row[]>();
  const single: Row[] = [];
  for (const row of rows) {
    if (!row.pairingId) single.push(row);
    else pairs.set(row.pairingId, [...(pairs.get(row.pairingId) ?? []), row]);
  }
  const build = (row: Row, id: string, kind: string, key: string, fields: Row, details: Record<string, Detail>) => {
    const date = storedDate(row, 'measured');
    const at = when(date, zone);
    if (at.day === null && at.instant === null) return null;
    const day = at.day!;
    return item({ ...row, id }, { type: kind, ...fields, measuredOn: serialized(date) }, { keys: [`${kind}|${key}`], from: day, to: day + 1, details, facts: { at } });
  };
  const out = single.map((row) =>
    build(row, row.id, row.type, valueKey(decimal(row.value)!, row.unitCode, row.unit), { value: decimal(row.value), unit: row.unit },
      { metadata: row.type === 'OTHER' && row.metadata ? JSON.stringify(row.metadata) : null }));
  for (const [pairingId, parts] of pairs) {
    const systolic = parts.find((row) => row.type === 'BLOOD_PRESSURE_SYSTOLIC');
    const diastolic = parts.find((row) => row.type === 'BLOOD_PRESSURE_DIASTOLIC');
    if (!systolic || !diastolic) continue;
    const revised = [systolic, diastolic].sort((a, b) => b.revision - a.revision)[0];
    // Either half changing must change the pair's version, so the two revisions are added.
    out.push(build({ ...systolic, version: systolic.revision + diastolic.revision, revision: revised.revision, lastCorrectedAt: revised.lastCorrectedAt }, pairingId, 'BLOOD_PRESSURE',
      `${valueKey(decimal(systolic.value)!, systolic.unitCode, systolic.unit)}|${valueKey(decimal(diastolic.value)!, diastolic.unitCode, diastolic.unit)}`,
      { systolic: decimal(systolic.value), diastolic: decimal(diastolic.value), unit: systolic.unit }, {}));
  }
  return out;
}

export const DUPLICATE_SOURCES: Record<DuplicateType, Loader> = {
  PERIOD: loader(
    (tx, userId) => tx.cycleRecord.findMany(newest({ where: { userId }, select: { ...MARKERS, duplicateOfId: true, periodStart: true, periodEnd: true, bleedingIntensity: true } })),
    each((row) => {
      const start = dayNumber(row.periodStart);
      // A period with no end is not assumed to continue.
      const end = row.periodEnd ? dayNumber(row.periodEnd) : start;
      return item(row, { periodStart: isoDay(row.periodStart), periodEnd: isoDay(row.periodEnd), bleedingIntensity: row.bleedingIntensity },
        { keys: ['period'], from: start, to: Math.max(end, start + DUPLICATE_SETTINGS.periodStartGapDays), details: {}, facts: {} });
    }),
  ),

  SYMPTOM: loader(
    (tx, userId) => tx.symptomEntry.findMany(newest({ where: { userId }, select: { ...MARKERS, duplicateOfId: true, name: true, termVocabulary: true, termCode: true, severity: true, painScore: true, bodyLocation: true, painLocations: true, ...dates('started'), ...dates('ended') } })),
    each((row, zone) => {
      const [started, ended] = [storedDate(row, 'started'), storedDate(row, 'ended')];
      const start = when(started, zone);
      if (start.day === null) return null;
      return item(row, { name: row.name, severity: row.severity, painScore: row.painScore, bodyLocation: row.bodyLocation, painLocations: row.painLocations, startedOn: serialized(started), endedOn: serialized(ended) }, {
        keys: [termKey(row, 'name')], from: start.day, to: start.day,
        details: { severity: row.severity, painScore: number(row.painScore), bodyLocation: text(row.bodyLocation), painLocations: row.painLocations?.length ? [...(row.painLocations as string[])].sort((a, b) => a.localeCompare(b)).join(',') : null, ended: dateDetail(ended) },
        facts: { start },
      });
    }),
  ),

  MEASUREMENT: loader(
    (tx, userId) => tx.measurement.findMany(newest({ where: { userId }, select: { ...MARKERS, duplicateOfId: true, type: true, value: true, unit: true, unitCode: true, pairingId: true, metadata: true, ...dates('measured') } })),
    measurements,
  ),

  LABORATORY_RESULT: loader(
    (tx, userId) => tx.laboratoryResult.findMany(newest({ where: { userId }, select: { ...MARKERS, duplicateOfId: true, testName: true, testCode: true, value: true, textValue: true, unit: true, unitCode: true, laboratoryName: true, ...dates('collected') } })),
    each((row, zone) => {
      const date = storedDate(row, 'collected');
      const collected = when(date, zone);
      if (collected.day === null) return null;
      const [name, code] = [text(row.testName), text(row.testCode)];
      return item(row, { testName: row.testName, testCode: row.testCode, value: decimal(row.value), textValue: row.textValue, unit: row.unit, laboratoryName: row.laboratoryName, collectedOn: serialized(date) }, {
        keys: [`name:${name}`, ...(code ? [`code:${code}`] : [])], from: collected.day, to: collected.day,
        details: { laboratoryName: text(row.laboratoryName) },
        facts: { name, code, collected, value: decimal(row.value) ?? text(row.textValue), unit: row.unitCode ?? text(row.unit) },
      });
    }),
  ),

  SLEEP: loader(
    (tx, userId) => tx.sleepEntry.findMany(newest({ where: { userId }, select: { ...MARKERS, durationMinutes: true, quality: true, ...dates('started'), ...dates('ended') } })),
    each((row, zone) => {
      const [started, ended] = [storedDate(row, 'started'), storedDate(row, 'ended')];
      const [from, to] = [when(started, zone).instant, when(ended, zone).instant];
      if (from === null || to === null) return null;
      return item(row, { startedOn: serialized(started), endedOn: serialized(ended), durationMinutes: row.durationMinutes, quality: row.quality },
        { keys: ['sleep'], from, to, details: { durationMinutes: number(row.durationMinutes), quality: row.quality }, facts: {} });
    }),
  ),

  ACTIVITY: loader(
    (tx, userId) => tx.activityEntry.findMany(newest({ where: { userId }, select: { ...MARKERS, name: true, termVocabulary: true, termCode: true, durationMinutes: true, effort: true, ...dates('started') } })),
    each((row, zone) => {
      const started = storedDate(row, 'started');
      const from = when(started, zone).instant;
      if (from === null) return null;
      return item(row, { name: row.name, durationMinutes: row.durationMinutes, effort: row.effort, startedOn: serialized(started) }, {
        keys: [termKey(row, 'name')], from, to: from + DUPLICATE_SETTINGS.activityStartMinutes * 60_000,
        details: { durationMinutes: number(row.durationMinutes), effort: row.effort }, facts: {},
      });
    }),
  ),

  CYCLE_OBSERVATION: loader(
    (tx, userId) => tx.reproductiveObservation.findMany(newest({ where: { userId }, select: { ...MARKERS, type: true, observedOn: true, observedAt: true, valueCode: true, numericValue: true, temperatureUnit: true, indicatorCode: true, measurementMethod: true } })),
    each((row) => {
      const day = dayNumber(row.observedOn);
      const value = [row.valueCode, decimal(row.numericValue), row.temperatureUnit, row.indicatorCode];
      return item(row, { type: row.type, observedOn: isoDay(row.observedOn), observedAt: row.observedAt, valueCode: row.valueCode, numericValue: decimal(row.numericValue), temperatureUnit: row.temperatureUnit, indicatorCode: row.indicatorCode, measurementMethod: row.measurementMethod }, {
        keys: [`${row.type}|${value.join('|')}|${day}`], from: day, to: day,
        details: { observedAt: row.observedAt ? row.observedAt.toISOString() : null, measurementMethod: row.measurementMethod }, facts: {},
      });
    }),
  ),

  MEDICATION: loader(
    (tx, userId) => tx.medication.findMany(newest({ where: { userId }, select: { ...MARKERS, name: true, activeIngredient: true, strength: true, dosage: true, dosageUnit: true, doseAmount: true, doseUnitCode: true, route: true, routeCode: true, formulation: true, formCode: true, ...dates('started'), ...dates('ended') } })),
    each((row, zone) => {
      const [started, ended] = [storedDate(row, 'started'), storedDate(row, 'ended')];
      const first = when(started, zone).day;
      // No end recorded means still open; an end that is not one day (a month, unknown) cannot be placed.
      const last = ended ? when(ended, zone).day : FOREVER;
      if (first === null || last === null) return null;
      const [name, ingredient] = [text(row.name), text(row.activeIngredient)];
      return item(row, { name: row.name, activeIngredient: row.activeIngredient, strength: row.strength, dosage: row.dosage, dosageUnit: row.dosageUnit, doseAmount: decimal(row.doseAmount), doseUnitCode: row.doseUnitCode, route: row.route, routeCode: row.routeCode, formulation: row.formulation, formCode: row.formCode, startedOn: serialized(started), endedOn: serialized(ended) }, {
        keys: [`name:${name}`, ...(ingredient ? [`ingredient:${ingredient}`] : [])], from: first, to: last,
        details: {
          strength: text(row.strength), dose: row.doseAmount ? `${decimal(row.doseAmount)} ${row.doseUnitCode}` : null,
          dosage: text(row.dosage), dosageUnit: text(row.dosageUnit), route: row.routeCode ?? text(row.route), form: row.formCode ?? text(row.formulation),
        },
        facts: {},
      });
    }),
  ),

  CONDITION: loader(
    (tx, userId) => tx.medicalCondition.findMany(newest({ where: { userId }, select: { ...MARKERS, name: true, termVocabulary: true, termCode: true, status: true, ...dates('diagnosed'), ...dates('resolved') } })),
    each((row) => {
      const [diagnosed, resolved] = [storedDate(row, 'diagnosed'), storedDate(row, 'resolved')];
      const [name, code] = [text(row.name), row.termCode ? `${row.termVocabulary}:${row.termCode}` : null];
      return item(row, { name: row.name, status: row.status, diagnosedOn: serialized(diagnosed), resolvedOn: serialized(resolved) }, {
        keys: [`name:${name}`, ...(code ? [`code:${code}`] : [])], from: 0, to: 0, details: { status: row.status },
        facts: {
          name, code, diagnosed, resolved,
          diagnosedAfter: (other: MatchItem) => {
            const end = other.facts.resolved as PartialDate | null;
            return Boolean(diagnosed && end && diagnosed.compare(end) === 'AFTER');
          },
        },
      });
    }),
  ),

  ALLERGY: loader(
    (tx, userId) => tx.allergy.findMany(newest({ where: { userId }, select: { ...MARKERS, substance: true, code: true, category: true, reaction: true, severity: true, assertion: true, assessment: true, clinicalStatus: true } })),
    each((row) => {
      const [name, code] = [text(row.substance), text(row.code)];
      return item(row, { substance: row.substance, code: row.code, category: row.category, reaction: row.reaction, severity: row.severity, assertion: row.assertion, assessment: row.assessment, clinicalStatus: row.clinicalStatus }, {
        keys: [`name:${name}`, ...(code ? [`code:${code}`] : [])], from: 0, to: 0,
        details: { category: row.category, reaction: text(row.reaction), severity: row.severity, assertion: row.assertion, assessment: row.assessment, clinicalStatus: row.clinicalStatus },
        facts: { name, code },
      });
    }),
  ),

  HEALTH_EVENT: loader(
    (tx, userId) => tx.healthEvent.findMany(newest({ where: { userId }, select: { ...MARKERS, type: true, title: true, clinicianName: true, facilityName: true, ...dates('occurred') } })),
    each((row, zone) => {
      const date = storedDate(row, 'occurred');
      const at = when(date, zone);
      if (at.day === null) return null;
      return item(row, { type: row.type, title: row.title, clinicianName: row.clinicianName, facilityName: row.facilityName, occurredOn: serialized(date) }, {
        keys: [`${row.type}|${text(row.title)}`], from: at.day, to: at.day,
        details: { clinicianName: text(row.clinicianName), facilityName: text(row.facilityName) }, facts: { at },
      });
    }),
  ),
};
