import { describe, expect, it } from 'vitest';

import { align } from '../../alignment.js';
import type { ExtractedDomain } from '../../cross-condition-data-layer.service.js';
import type { CxiDataset, SourceRow } from '../../dataset.types.js';
import { READABLE_DOMAINS } from '../../domain-registry.js';
import { normaliseRow } from '../../record-normalisation.js';
import { alsoRecordedOf, beforeAfterOf, changeSplits, cycleLengthsOf, onTimeOf } from '../analysis-context.js';
import type { Analysis } from '../analysis-contract.js';
import type { Occasion } from '../analysis-gates.js';
import { parseRelationship, RELATIONSHIP_SCHEMA, type RelationshipSpec } from '../relationship-contract.js';

// M11.5 stage B. Every length and setting is synthetic test data; every expected number was counted by hand.
const TODAY = '2026-06-10';
const WINDOW = { from: '2026-01-01', to: TODAY };

function dataset(rows: Record<string, SourceRow[]>, denied: string[] = []): CxiDataset {
  const domains: ExtractedDomain[] = READABLE_DOMAINS.map((domain) => {
    const own = denied.includes(domain.key) ? [] : (rows[domain.key] ?? []).map((row, i) => ({ id: `${domain.key}-${i}`, revision: 1, source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM', ...row }));
    return {
      report: { domain: domain.key, table: domain.table, scopes: [...domain.scopes], status: denied.includes(domain.key) ? ('DENIED' as const) : ('READ' as const), reason: null, read: own.length, kept: own.length, excluded: {} },
      rows: own,
      records: own.map((row) => normaliseRow(domain, row)),
    };
  });
  return align({ header: { contract: 'cxi-dataset/1', layerVersion: 1, window: { from: '1900-01-01', to: TODAY }, evaluationDate: TODAY, versions: { layer: 1, unitRegistry: 2, vocabularies: {} }, fingerprint: null }, domains });
}

const cycle = (periodStart: string): SourceRow => ({ periodStart, periodEnd: null });
const symptom = (code: string, on: string): SourceRow => ({ name: code, termMapping: 'MAPPED', termVocabulary: 'symptom', termCode: code, termVersion: 1, startedOn: on, startedPrecision: 'DAY' });
const headache = (on: string) => symptom('HEADACHE', on);
const weight = (on: string): SourceRow => ({ type: 'WEIGHT', value: 60, unit: 'kg', unitCode: 'kg', unitMapping: 'EXACT', measuredOn: on, measuredPrecision: 'DAY' });
const medicine = (on: string, precision = 'DAY'): SourceRow => ({ name: 'Synthetic', status: 'ACTIVE', startedOn: on, startedPrecision: precision });
const STARTS = ['2026-01-01', '2026-01-29', '2026-02-26', '2026-03-26'];
const of = 'symptoms.headache';

function spec(analyses: unknown[], inputs = ['cycles', of, 'medications'], extra: Record<string, unknown> = {}, features: unknown[] = [{ type: 'cycle-position', of }]): RelationshipSpec {
  const parsed = parseRelationship(inputs, { schema: RELATIONSHIP_SCHEMA, features, analyses, ...extra });
  if (!parsed.ok) throw new Error(parsed.detail);
  return parsed.spec;
}
const lengths = { type: 'cycle-lengths', shorterThan: 21, longerThan: 35 } as const;

describe('cycle lengths against stated limits (G2)', () => {
  const built = spec([lengths], ['cycles'], {}, []);
  const of4 = (rows: Record<string, SourceRow[]>) => cycleLengthsOf(built.analyses[0] as Extract<Analysis, { type: 'cycle-lengths' }>, dataset(rows), { from: '2025-01-01', to: TODAY }, TODAY);
  // 19, 28, 45 and 28 days
  const starts = ['2025-05-01', '2025-05-20', '2025-06-17', '2025-08-01', '2025-08-29'].map(cycle);

  it('counts the shorter and the longer, and the starts of the last year', () => {
    expect(of4({ cycles: starts })).toEqual({ cycles: 4, shorter: 1, longer: 1, shortest: 19, longest: 45, startsInLastYear: 3 });
  });

  it('says nothing about a year until her records reach that far back, and leaves out a pregnancy', () => {
    expect(of4({ cycles: starts.slice(2) }).startsInLastYear).toBeNull();
    const pregnancy = [{ status: 'ENDED', startedOn: '2025-07-01', startedPrecision: 'DAY', endedOn: '2025-07-20', endedPrecision: 'DAY' }];
    expect(of4({ cycles: starts, pregnancy })).toMatchObject({ cycles: 3, longer: 0, longest: 28 });
    expect(of4({ cycles: [cycle('2026-05-01')] })).toMatchObject({ cycles: 0, shortest: null, longest: null });
  });
});

describe('before and since a change she recorded (G3, G11)', () => {
  const rows = (starts: SourceRow[]) => ({ cycles: STARTS.map(cycle), symptoms: ['2026-02-20', '2026-02-22', '2026-02-25', '2026-03-05'].map(headache), measurements: ['2026-02-19', '2026-03-08', '2026-03-09'].map(weight), medications: starts });
  const compare = (starts: SourceRow[], minLoggedShare = 0.2) => {
    const built = spec([{ type: 'before-after', of, change: 'medications', days: 10, minLoggedShare }]);
    return beforeAfterOf(built.analyses[0] as Extract<Analysis, { type: 'before-after' }>, built, dataset(rows(starts)), WINDOW, TODAY);
  };

  it('counts days with the symptom in equal periods either side of each recorded start', () => {
    expect(compare([medicine('2026-03-01'), medicine('2026-03-01')])).toEqual([{ on: '2026-03-01', before: { days: 10, loggedDays: 4, eventDays: 3 }, since: { days: 10, loggedDays: 3, eventDays: 1 } }]);
  });

  it('does not compare where she was not logging on one side, or a period has not passed', () => {
    // three days of ten logged since: less than the 35 in 100 asked
    expect(compare([medicine('2026-03-01')], 0.35)).toEqual([{ on: '2026-03-01', reason: 'NOT_LOGGING_AROUND_CHANGE' }]);
    expect(compare([medicine('2026-06-05'), medicine('2026-01-05')])).toEqual([{ on: '2026-01-05', reason: 'TOO_SOON_OR_TOO_EARLY' }, { on: '2026-06-05', reason: 'TOO_SOON_OR_TOO_EARLY' }]);
    // a month is not a day to count from
    expect(compare([medicine('2026-03', 'MONTH')])).toEqual([]);
  });

  it('divides a cycle count at each change, and only where there is something on both sides', () => {
    const occasions: Occasion[] = [{ start: '2026-01-29', hit: true, logged: true }, { start: '2026-02-26', hit: true, logged: true }, { start: '2026-03-26', hit: false, logged: true }];
    const contraception = (on: string) => ({ method: 'PILL', isCurrent: true, startedOn: on, startedPrecision: 'DAY' });
    expect(changeSplits(['contraception'], occasions, dataset({ contraception: [contraception('2026-03-01')] }), TODAY)).toEqual([
      { change: 'contraception', on: '2026-03-01', before: { cycles: 2, withEvent: 2 }, since: { cycles: 1, withEvent: 0 } },
    ]);
    expect(changeSplits(['contraception'], occasions, dataset({ contraception: [contraception('2025-12-01')] }), TODAY)).toEqual([]);
  });
});

describe('what else she recorded on those days (G10)', () => {
  const window = { daysBefore: 2, daysAfter: 2 };
  const analysis = (alsoRecorded: string[]) => ({ type: 'recurrence', of, window, atLeast: { cycles: 1, of: 2 }, coverage: { minOutsideShare: 0.05, minOutsideToInside: 0.25 }, halves: { minCycles: 1 }, alsoRecorded });
  const rows = { cycles: STARTS.map(cycle), symptoms: [...['2026-01-27', '2026-01-28', '2026-02-10', '2026-03-24'].map((on) => symptom('SLEEP_DISTURBANCE', on)), symptom('NAUSEA', '2026-01-02')] };
  const read = (names: string[], denied: string[] = []) => {
    const built = spec([analysis(names)], ['cycles', of]);
    return alsoRecordedOf(built.analyses[0] as Extract<Analysis, { type: 'recurrence' }>, dataset(rows, denied), WINDOW, TODAY);
  };

  it('counts only the records named, on the window days and on the others', () => {
    // three cycles of 28 days: 1 to 3 and the last two of each are window days, 15 in all
    expect(read(['symptoms.sleep_disturbance'])).toEqual([{ name: 'symptoms.sleep_disturbance', status: 'COUNTED', inWindow: { daysWith: 3, days: 15 }, outside: { daysWith: 1, days: 69 } }]);
  });

  it('says when a record may not be read, rather than counting none', () => {
    expect(read(['symptoms.sleep_disturbance'], ['symptoms'])).toEqual([{ name: 'symptoms.sleep_disturbance', status: 'NOT_PERMITTED', inWindow: null, outside: null }]);
  });
});

describe('how much was entered at the time (G7)', () => {
  const rows = { cycles: STARTS.map(cycle), symptoms: ['2026-01-10', '2026-01-11', '2026-01-12', '2026-01-13'].map(headache) };
  const entered = new Map([['SymptomEntry:symptoms-0', '2026-01-10T20:00:00Z'], ['SymptomEntry:symptoms-1', '2026-01-20T08:00:00Z'], ['SymptomEntry:symptoms-3', '2026-01-15T23:00:00Z']]);

  it('counts entries made within the stated days, and those whose time is unknown', () => {
    const built = spec([{ type: 'frequency', of, per: 'month' }], ['cycles', of], { recordedWithinDays: 2 });
    expect(onTimeOf(built, dataset(rows), WINDOW, TODAY, entered)).toEqual([{ name: of, counted: 4, onTime: 2, unknown: 1 }]);
  });

  it('is not reported where the relationship states no number of days', () => {
    expect(onTimeOf(spec([{ type: 'frequency', of, per: 'month' }], ['cycles', of]), dataset(rows), WINDOW, TODAY, entered)).toBeNull();
  });
});

describe('the new settings are the relationship\'s, and checked', () => {
  const window = { daysBefore: 2, daysAfter: 2 };
  const gates = { coverage: { minOutsideShare: 0.1, minOutsideToInside: 0.5 }, halves: { minCycles: 2 } };
  const recurrence = (over: Record<string, unknown>) => ({ type: 'recurrence', of, window, atLeast: { cycles: 2, of: 3 }, ...gates, ...over });
  const parse = (analysis: unknown, inputs = ['cycles', of, 'medications'], extra: Record<string, unknown> = {}, features: unknown[] = [{ type: 'cycle-position', of }]) =>
    parseRelationship(inputs, { schema: RELATIONSHIP_SCHEMA, features, analyses: [analysis], ...extra });

  it.each<[string, unknown]>([
    ['six records named', recurrence({ alsoRecorded: ['symptoms.nausea', 'symptoms.acne', 'symptoms.fatigue', 'symptoms.anxiety', 'symptoms.bloating', 'medication-doses'] })],
    ['a record named twice', recurrence({ alsoRecorded: ['medication-doses', 'medication-doses'] })], ['a record not read', recurrence({ alsoRecorded: ['food'] })],
    ['a span as a record', recurrence({ alsoRecorded: ['medications'] })], ['an unknown change', recurrence({ changes: ['diet'] })],
    ['a change outside the inputs', { type: 'before-after', of, change: 'contraception', days: 30, minLoggedShare: 0.1 }],
    ['no logging share', { type: 'before-after', of, change: 'medications', days: 30, minLoggedShare: 0 }],
    ['lengths out of order', { type: 'cycle-lengths', shorterThan: 35, longerThan: 21 }],
  ])('refuses %s', (_name, analysis) => {
    expect(parse(analysis)).toMatchObject({ ok: false, problem: 'INVALID_PARAMETERS' });
  });

  it('lets only a cycle-length relationship ask no feature, and bounds the days for "on time"', () => {
    expect(parse(lengths, ['cycles'], {}, []).ok).toBe(true);
    expect(parse(recurrence({}), ['cycles', of], {}, [])).toMatchObject({ ok: false });
    expect(parse(lengths, ['cycles'], { recordedWithinDays: 31 }, [])).toMatchObject({ ok: false });
    expect(parse(recurrence({ alsoRecorded: ['medication-doses'], changes: ['medications'] })).ok).toBe(true);
  });
});
