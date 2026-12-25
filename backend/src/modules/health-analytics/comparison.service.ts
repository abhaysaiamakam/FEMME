import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { MeasurementType } from '../../generated/prisma/client.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { calendarDayOf } from '../cycle-calendar/cycle-day.js';
import { validWindow } from '../cross-condition/cross-condition-data-layer.service.js';
import { exclusionFor } from '../cross-condition/trust-filter.js';
import { recordDateColumnNames, storedDate } from '../health-records/record-dates.js';
import { MEASUREMENT_UNIT_RULES } from '../units/measurement-units.js';
import { Rational } from '../units/rational.js';
import { convertExact } from '../units/unit-conversion.js';
import { VOCABULARY_BY_KEY } from '../vocabularies/vocabulary-registry.js';
import { BOUNDARIES, DOES_NOT_SHOW, MAX_RANGE_DAYS, METRIC_DEFINITIONS, type Metric } from './metric-definitions.js';

export interface Range {
  from: string;
  to: string;
}

export interface Choice {
  metric: Metric;
  /** A symptom's vocabulary code, for `symptom-days`. */
  symptom?: string;
  /** For `measurement`. */
  type?: MeasurementType;
  unit?: string;
}

/** One value and the records it came from. A null value is something not known, never nothing. */
export interface Item {
  day: string;
  value: number | null;
  recordIds: string[];
  incomplete?: true;
  notKnownBecause?: 'NEXT_PERIOD_NOT_RECORDED' | 'END_NOT_RECORDED';
}

export interface Month {
  month: string;
  /** Distinct days in this month and range; null when nothing of it is recorded. */
  value: number | null;
  recordIds: string[];
  /** The range covers only part of the month. */
  partial: boolean;
  /** The month has not finished. */
  incomplete: boolean;
}

export interface Side {
  from: string;
  to: string;
  days: number;
  incomplete: boolean;
  state: 'RECORDED' | 'NOTHING_RECORDED';
  /** How many values there are; null when nothing is recorded. */
  count: number | null;
  lowest: number | null;
  highest: number | null;
  items: Item[];
  months?: Month[];
  leftOut: Array<{ recordId: string; reason: string }>;
}

/** The symptom as the vocabulary writes it: a code that is not one would look like nothing recorded, so it is refused. */
function named(choice: Choice): Choice {
  if (choice.symptom === undefined) return choice;
  const code = VOCABULARY_BY_KEY.get('symptom')!.terms.find((term) => term.code.toLowerCase() === choice.symptom!.toLowerCase())?.code;
  if (!code) throw new BadRequestException('This is not a symptom FEMME has a code for');
  return { ...choice, symptom: code };
}

const DAY_MS = 86_400_000;
const dayNumber = (day: string) => Date.parse(`${day}T00:00:00.000Z`) / DAY_MS;
const dayText = (number: number) => new Date(number * DAY_MS).toISOString().slice(0, 10);
const within = (day: string, range: Range) => day >= range.from && day <= range.to;

interface Dated {
  id: string;
  source: string;
  verification: string;
}

const dateColumns = (field: 'started' | 'ended' | 'measured') => Object.fromEntries(Object.values(recordDateColumnNames(field)).map((name) => [name, true]));

/** The single calendar day of one stored date, read through the shared mapper, or null when it is not one day. */
function dayOf(row: object, field: 'started' | 'ended' | 'measured', hers: string | null): string | null {
  return calendarDayOf(storedDate(row as Record<string, unknown>, field), hers);
}

/**
 * Her own recorded values for one period, or two side by side (M11.4, INP-080 to INP-082). It reads and shows; it
 * calculates no statistic beyond a count, the lowest and the highest, stores nothing and concludes nothing. Owner only.
 */
@Injectable()
export class ComparisonService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
  ) {}

  async series(userId: string, choice: Choice, range: Range) {
    const definition = this.check(choice, [range]);
    choice = named(choice);
    await this.authorize(userId, definition.scope);
    const read = await this.reader(userId, choice);
    return { definition: this.describe(choice), doesNotShow: DOES_NOT_SHOW, ...read(range) };
  }

  /** Both sides from one read, with one definition, unit and boundary rule (C1). */
  async compare(userId: string, choice: Choice, first: Range, second: Range) {
    const definition = this.check(choice, [first, second]);
    choice = named(choice);
    await this.authorize(userId, definition.scope);
    const read = await this.reader(userId, choice);
    return { definition: this.describe(choice), doesNotShow: DOES_NOT_SHOW, first: read(first), second: read(second) };
  }

  private check(choice: Choice, ranges: Range[]) {
    for (const range of ranges) {
      if (!validWindow(range)) throw new BadRequestException('Each period needs a first and a last day, in order');
      if (dayNumber(range.to) - dayNumber(range.from) + 1 > MAX_RANGE_DAYS) throw new BadRequestException('A period may be at most three years');
    }
    if ((choice.metric === 'symptom-days') !== (choice.symptom !== undefined)) throw new BadRequestException('A symptom is named for symptom days, and only then');
    if ((choice.metric === 'measurement') !== (choice.type !== undefined)) throw new BadRequestException('A measurement type is named for measurements, and only then');
    if (choice.unit !== undefined && choice.metric !== 'measurement') throw new BadRequestException('Only a measurement has a unit to choose');
    if (choice.type !== undefined) {
      const rule = MEASUREMENT_UNIT_RULES[choice.type];
      if (!rule) throw new BadRequestException('This measurement type has no single unit, so its values cannot be set side by side');
      if (choice.unit !== undefined && !rule.codes.includes(choice.unit)) throw new BadRequestException('This unit is not one this measurement takes');
    }
    return METRIC_DEFINITIONS[choice.metric];
  }

  private describe(choice: Choice) {
    const definition = METRIC_DEFINITIONS[choice.metric];
    const unit = choice.type ? (choice.unit ?? MEASUREMENT_UNIT_RULES[choice.type]!.codes[0]) : definition.unit;
    return { metric: choice.metric, version: definition.version, means: definition.means, unit, boundaries: BOUNDARIES, ...(choice.symptom ? { symptom: choice.symptom } : {}), ...(choice.type ? { type: choice.type } : {}) };
  }

  private async authorize(userId: string, scope: ReturnType<ComparisonService['check']>['scope']): Promise<void> {
    const decision = await this.prisma.$transaction((tx) =>
      this.accessControl.authorize(tx, { actorId: userId, ownerId: userId, resourceType: 'HEALTH_COMPARISON', resourceId: userId, action: 'READ', requiredScope: scope, purpose: 'PERSONAL_HEALTH_MANAGEMENT' }),
    );
    if (!decision.authorized) throw new ForbiddenException('Unable to access these records');
  }

  /** Reads the records once; the function returned makes one side of them. */
  private async reader(userId: string, choice: Choice): Promise<(range: Range) => Side> {
    const hers = (await this.prisma.userPreferences.findUnique({ where: { userId }, select: { timeZone: true } }))?.timeZone ?? null;
    const today = new Date().toISOString().slice(0, 10);
    const side = (range: Range, items: Item[], leftOut: Side['leftOut'], months?: Month[]): Side => {
      const values = items.flatMap((item) => (item.value === null ? [] : [item.value]));
      const recorded = items.length > 0;
      return {
        from: range.from, to: range.to, days: dayNumber(range.to) - dayNumber(range.from) + 1, incomplete: range.to >= today,
        state: recorded ? 'RECORDED' : 'NOTHING_RECORDED',
        count: recorded ? values.length : null,
        lowest: values.length ? values.reduce((a, b) => Math.min(a, b)) : null,
        highest: values.length ? values.reduce((a, b) => Math.max(a, b)) : null,
        items, ...(months ? { months } : {}), leftOut,
      };
    };
    const byDay = (a: Item, b: Item) => a.day.localeCompare(b.day) || a.recordIds[0].localeCompare(b.recordIds[0]);
    /** What the record says about itself keeps it out: rejected, or read from a document and not confirmed. */
    const trusted = <T extends Dated>(table: string, rows: T[], left: Array<{ id: string; reason: string }>) =>
      rows.filter((row) => {
        const reason = exclusionFor(table, row as never, new Set());
        if (reason) left.push({ id: row.id, reason });
        return !reason;
      });

    switch (choice.metric) {
      case 'cycle-length':
      case 'period-length': {
        const rows = await this.prisma.cycleRecord.findMany({ where: { userId }, select: { id: true, periodStart: true, periodEnd: true, source: true, verification: true, duplicateOfId: true } });
        const left: Array<{ id: string; reason: string }> = [];
        const dated = rows.map((row) => ({ ...row, day: row.periodStart.toISOString().slice(0, 10) }));
        const kept = trusted('CycleRecord', dated.filter((row) => !row.duplicateOfId), left).sort((a, b) => a.day.localeCompare(b.day) || a.id.localeCompare(b.id));
        const starts = kept.filter((row, index) => index === 0 || kept[index - 1].day !== row.day);
        const dayById = new Map(dated.map((row) => [row.id, row.day]));
        for (const row of dated) if (row.duplicateOfId) left.push({ id: row.id, reason: 'SET_ASIDE_AS_DUPLICATE' });
        return (range) => {
          const items = starts.flatMap((row, index): Item[] => {
            if (!within(row.day, range)) return [];
            if (choice.metric === 'period-length') {
              const end = row.periodEnd?.toISOString().slice(0, 10);
              return [end ? { day: row.day, value: dayNumber(end) - dayNumber(row.day) + 1, recordIds: [row.id] } : { day: row.day, value: null, recordIds: [row.id], notKnownBecause: 'END_NOT_RECORDED' }];
            }
            const next = starts[index + 1];
            return [next ? { day: row.day, value: dayNumber(next.day) - dayNumber(row.day), recordIds: [row.id, next.id] } : { day: row.day, value: null, recordIds: [row.id], incomplete: true, notKnownBecause: 'NEXT_PERIOD_NOT_RECORDED' }];
          });
          return side(range, items, left.filter((item) => within(dayById.get(item.id)!, range)).map((item) => ({ recordId: item.id, reason: item.reason })));
        };
      }
      case 'symptom-days': {
        const rows = await this.prisma.symptomEntry.findMany({
          where: { userId, termCode: choice.symptom },
          // the date columns are named by the shared mapper, and no note or description is read
          select: { id: true, source: true, verification: true, duplicateOfId: true, ...dateColumns('started'), ...dateColumns('ended') },
        });
        const left: Array<{ id: string; reason: string; day: string | null }> = [];
        const spans: Array<{ id: string; first: string; last: string }> = [];
        for (const row of rows) {
          const first = dayOf(row, 'started', hers);
          const reason = row.duplicateOfId ? 'SET_ASIDE_AS_DUPLICATE' : (exclusionFor('SymptomEntry', row as never, new Set()) ?? (first === null ? 'NOT_ONE_DAY' : null));
          if (reason) left.push({ id: row.id, reason, day: first });
          else {
            const end = dayOf(row, 'ended', hers);
            spans.push({ id: row.id, first: first!, last: end !== null && end > first! ? end : first! });
          }
        }
        return (range) => {
          const days = new Map<string, string[]>();
          for (const span of spans) {
            const from = Math.max(dayNumber(span.first), dayNumber(range.from));
            const to = Math.min(dayNumber(span.last), dayNumber(range.to));
            for (let number = from; number <= to; number += 1) {
              const day = dayText(number);
              const ids = days.get(day);
              if (ids) ids.push(span.id);
              else days.set(day, [span.id]);
            }
          }
          const items: Item[] = [...days].map(([day, ids]) => ({ day, value: 1, recordIds: ids.sort() })).sort(byDay);
          const months: Month[] = [];
          for (let number = dayNumber(range.from); number <= dayNumber(range.to); ) {
            const month = dayText(number).slice(0, 7);
            const [year, at] = month.split('-').map(Number);
            const firstDay = Date.UTC(year, at - 1, 1) / DAY_MS;
            const lastDay = Date.UTC(year, at, 0) / DAY_MS;
            const inMonth = items.filter((item) => item.day.startsWith(month));
            months.push({
              month, value: inMonth.length || null, recordIds: [...new Set(inMonth.flatMap((item) => item.recordIds))].sort(),
              partial: dayNumber(range.from) > firstDay || dayNumber(range.to) < lastDay, incomplete: dayText(lastDay) >= today,
            });
            number = lastDay + 1;
          }
          // the days themselves are counted; there is no lowest or highest of them
          const result = side(range, items, left.filter((item) => item.day === null || within(item.day, range)).map((item) => ({ recordId: item.id, reason: item.reason })), months);
          return { ...result, lowest: null, highest: null };
        };
      }
      case 'sleep-duration': {
        const rows = await this.prisma.sleepEntry.findMany({
          where: { userId },
          select: { id: true, source: true, verification: true, durationMinutes: true, ...dateColumns('started') },
        });
        const entries = rows.map((row) => ({ ...row, day: dayOf(row, 'started', hers) }));
        return (range) => {
          const items: Item[] = [];
          const left: Side['leftOut'] = [];
          for (const row of entries) {
            if (row.day !== null && !within(row.day, range)) continue;
            const reason = exclusionFor('SleepEntry', row as never, new Set()) ?? (row.day === null ? 'NOT_ONE_DAY' : row.durationMinutes === null ? 'NO_DURATION' : null);
            if (reason) left.push({ recordId: row.id, reason });
            else items.push({ day: row.day!, value: row.durationMinutes, recordIds: [row.id] });
          }
          return side(range, items.sort(byDay), left);
        };
      }
      case 'measurement': {
        const unit = choice.unit ?? MEASUREMENT_UNIT_RULES[choice.type!]!.codes[0];
        const rows = await this.prisma.measurement.findMany({
          where: { userId, type: choice.type },
          select: { id: true, source: true, verification: true, duplicateOfId: true, value: true, unitCode: true, ...dateColumns('measured') },
        });
        const entries = rows.map((row) => ({ ...row, day: dayOf(row, 'measured', hers) }));
        return (range) => {
          const items: Item[] = [];
          const left: Side['leftOut'] = [];
          for (const row of entries) {
            if (row.day !== null && !within(row.day, range)) continue;
            let reason: string | null = row.duplicateOfId ? 'SET_ASIDE_AS_DUPLICATE' : (exclusionFor('Measurement', row as never, new Set()) ?? (row.day === null ? 'NOT_ONE_DAY' : null));
            let value: number | null = null;
            if (!reason) {
              try {
                // rounded once, to the precision values are stored with
                value = Number(convertExact(Rational.parseDecimal(row.value.toString()), row.unitCode ?? '', unit).toDecimal(4));
              } catch {
                reason = 'UNIT_NOT_CONVERTIBLE';
              }
            }
            if (reason) left.push({ recordId: row.id, reason });
            else items.push({ day: row.day!, value, recordIds: [row.id] });
          }
          return side(range, items.sort(byDay), left);
        };
      }
    }
  }
}
