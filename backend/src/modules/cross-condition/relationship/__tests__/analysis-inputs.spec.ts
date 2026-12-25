import { describe, expect, it } from 'vitest';

import { align } from '../../alignment.js';
import type { ExtractedDomain } from '../../cross-condition-data-layer.service.js';
import type { CxiDataset, SourceRow } from '../../dataset.types.js';
import { READABLE_DOMAINS } from '../../domain-registry.js';
import { normaliseRow } from '../../record-normalisation.js';
import type { Analysis } from '../analysis-contract.js';
import { eventStarts, prepare, wholePeriods } from '../analysis-inputs.js';
import { parseRelationship, RELATIONSHIP_SCHEMA, type RelationshipSpec } from '../relationship-contract.js';

// Every length and setting here is synthetic test data.
const TODAY = '2026-04-20';
const WINDOW = { from: '2026-01-01', to: '2026-04-30' };

function dataset(rows: Record<string, SourceRow[]>, to = TODAY): CxiDataset {
  const domains: ExtractedDomain[] = READABLE_DOMAINS.map((domain) => {
    const own = (rows[domain.key] ?? []).map((row, i) => ({ id: `${domain.key}-${i}`, revision: 1, source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM', ...row }));
    return {
      report: { domain: domain.key, table: domain.table, scopes: [...domain.scopes], status: 'READ' as const, reason: null, read: own.length, kept: own.length, excluded: {} },
      rows: own,
      records: own.map((row) => normaliseRow(domain, row)),
    };
  });
  return align({ header: { contract: 'cxi-dataset/1', layerVersion: 1, window: { from: '1900-01-01', to }, evaluationDate: TODAY, versions: { layer: 1, unitRegistry: 2, vocabularies: {} }, fingerprint: null }, domains });
}

const cycle = (periodStart: string, periodEnd: string | null): SourceRow => ({ periodStart, periodEnd });
const headache = (on: string): SourceRow => ({ id: `h-${on}`, name: 'Headache SENTINEL', termMapping: 'MAPPED', termVocabulary: 'symptom', termCode: 'HEADACHE', termVersion: 1, startedOn: on, startedPrecision: 'DAY' });
const weight = (on: string, value: number, unit = 'kg'): SourceRow => ({ id: `w-${on}`, type: 'WEIGHT', value, unit, unitCode: unit, unitMapping: 'EXACT', measuredOn: on, measuredPrecision: 'DAY' });
// three whole cycles of 28 days: 1 to 28 Jan, 29 Jan to 25 Feb, 26 Feb to 25 Mar; the fourth is open
const CYCLES = [cycle('2026-01-01', '2026-01-05'), cycle('2026-01-29', '2026-02-02'), cycle('2026-02-26', '2026-03-02'), cycle('2026-03-26', null)];
// runs: 1-3 Jan, 25-26 Jan, 27 Feb, 10 Mar, 2 Apr
const DAYS = ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-25', '2026-01-26', '2026-02-27', '2026-03-10', '2026-04-02'];
const data = dataset({
  cycles: CYCLES, symptoms: DAYS.map(headache), measurements: [weight('2026-01-10', 60), weight('2026-02-10', 61), weight('2026-03-10', 63), { ...weight('2026-04-10', 138, '[lb_av]'), unit: 'lb' }],
});

function spec(analyses: Analysis[] | unknown[], free: number | null = 1): RelationshipSpec {
  const parsed = parseRelationship(['cycles', 'symptoms.headache', 'measurements.weight'], {
    schema: RELATIONSHIP_SCHEMA, features: [{ type: 'cycle-position', of: 'symptoms.headache' }], ...(free === null ? {} : { episodeFreeDays: free }),
    // the window test states its gates too (M11.5); what is counted for it does not depend on them
    analyses: (analyses as Array<{ type: string }>).map((analysis) => (analysis.type === 'exposure' ? { coverage: { minOutsideShare: 0.01, minOutsideToInside: 0.01 }, halves: { minCycles: 1 }, ...analysis } : analysis)),
  });
  if (!parsed.ok) throw new Error(parsed.detail);
  return parsed.spec;
}
const of = 'symptoms.headache';
const run = (analysis: unknown, free: number | null = 1, input = data) => {
  const built = spec([analysis], free);
  return prepare(built.analyses[0], built, input, WINDOW, TODAY);
};

describe('runs of event days (D11)', () => {
  it('a run counts once, by its first day; how many free days end it is given', () => {
    const starts = (free: number | null) => eventStarts(['2026-01-03', '2026-01-01', '2026-01-02', '2026-01-05', '2026-01-02'], free).map((day) => new Date(day * 86_400_000).toISOString().slice(8, 10));
    expect(starts(null)).toEqual(['01', '02', '03', '05']);
    expect(starts(1)).toEqual(['01', '05']); // one free day (the 4th) ends a run
    expect(starts(2)).toEqual(['01']); // it takes two
  });
});

describe('whole periods only', () => {
  const starts = CYCLES.map((item) => item.periodStart as string);
  it('cycles from one start to the day before the next, inside the window', () => {
    expect(wholePeriods('cycle', starts, WINDOW, TODAY)).toHaveLength(3);
    expect(wholePeriods('cycle', starts, { from: '2026-01-02', to: '2026-03-24' }, TODAY)).toHaveLength(1);
  });
  it('months that are complete inside the window and already over', () => {
    expect(wholePeriods('month', starts, WINDOW, TODAY)).toHaveLength(3); // April is not over on the 20th
    expect(wholePeriods('month', starts, { from: '2026-01-02', to: '2026-04-30' }, TODAY)).toHaveLength(2);
  });
});

describe('the numbers of each analysis, hand-counted', () => {
  it('window against days: whole cycles, event runs, days in the window', () => {
    // luteal = the 12 days before the next start, in each of 3 cycles: 36 of 84 days; run starts 1 Jan, 25 Jan, 27 Feb, 10 Mar; only 25 Jan is luteal
    expect(run({ type: 'exposure', of, window: { phase: 'LUTEAL', lutealDays: 12 }, alpha: 0.05, minEvents: 3 })).toEqual({
      test: { kind: 'exposure', days_with_event_in: 1, days_with_event: 4, days_in: 36, days: 84, alpha: 0.05, min_events: 3 }, periods: 3, excludedCycles: 0, unit: 'EPISODES',
    });
    // around a start: 1 day before to 1 day after: 3 days a cycle, but no day before the first start of a cycle is inside it (2 + 3 + 3)
    expect(run({ type: 'exposure', of, window: { daysBefore: 1, daysAfter: 1 }, alpha: 0.05, minEvents: 1 }).test).toMatchObject({ days_in: 9, days: 84, days_with_event_in: 2, days_with_event: 4 });
  });

  it('with two free days needed, the nearby runs merge', () => {
    expect(run({ type: 'exposure', of, window: { phase: 'LUTEAL', lutealDays: 12 }, alpha: 0.05, minEvents: 1 }, 30).test).toMatchObject({ days_with_event: 2 });
  });

  it('a cycle whose days cannot all be told apart is left out whole, and counted', () => {
    const noEnd = dataset({ cycles: [CYCLES[0], cycle('2026-01-29', null), CYCLES[2], CYCLES[3]], symptoms: DAYS.map(headache) });
    expect(run({ type: 'exposure', of, window: { phase: 'LUTEAL', lutealDays: 12 }, alpha: 0.05, minEvents: 1 }, 1, noEnd)).toMatchObject({ periods: 2, excludedCycles: 1, test: { days: 56 } });
    // a window around period starts needs no period end
    expect(run({ type: 'exposure', of, window: { daysBefore: 1, daysAfter: 1 }, alpha: 0.05, minEvents: 1 }, 1, noEnd)).toMatchObject({ periods: 3, excludedCycles: 0 });
  });

  it('plain counts are of days with an event, per cycle and per month, whatever the free days say', () => {
    // days: 1,2,3,25,26 Jan in the first cycle, none in the second, 27 Feb and 10 Mar in the third
    expect(run({ type: 'frequency', of, per: 'cycle' })).toMatchObject({ unit: 'DAYS', test: { kind: 'frequency', counts: [5, 0, 2] } });
    expect(run({ type: 'frequency', of, per: 'month' }).test).toEqual({ kind: 'frequency', counts: [5, 1, 1] });
    expect(run({ type: 'frequency', of, per: 'month' }, null).test).toEqual({ kind: 'frequency', counts: [5, 1, 1] });
    expect(run({ type: 'over-time', of, per: 'cycle', measure: 'count' })).toMatchObject({ unit: 'DAYS', test: { kind: 'series', values: [5, 0, 2] } });
  });

  it('the window test and the before-and-after comparison count runs (D11)', () => {
    // runs by first day: 1 and 25 Jan, none in the second cycle, 27 Feb and 10 Mar
    const baseline = { type: 'baseline', of, per: 'cycle', measure: 'count', recentPeriods: 1, spreadMultiple: 2, minSpread: 0, minHistory: 1, minRecent: 1 };
    expect(run(baseline)).toMatchObject({ unit: 'EPISODES', test: { history: [2, 0], recent: [2] } });
    expect(run(baseline, null)).toMatchObject({ unit: 'DAYS', test: { history: [5, 0], recent: [2] } });
    expect(run({ type: 'exposure', of, window: { daysBefore: 1, daysAfter: 1 }, alpha: 0.05, minEvents: 1 }).unit).toBe('EPISODES');
    expect(run({ type: 'over-time', of: 'measurements.weight', per: 'month', measure: 'value' }).unit).toBe('VALUES');
  });

  it('two series together are paired period by period', () => {
    const built = spec([{ type: 'together', first: of, second: 'measurements.weight', per: 'month', minPairs: 2 }]);
    expect(prepare(built.analyses[0], built, data, WINDOW, TODAY).test).toEqual({ kind: 'pair', first: [5, 1, 1], second: [1, 1, 1], min_pairs: 2 });
  });

  it('values are in time order, in one unit (that of the latest)', () => {
    const series = run({ type: 'over-time', of: 'measurements.weight', per: 'month', measure: 'value' }).test as { values: number[] };
    expect(series.values).toHaveLength(4);
    expect(series.values.slice(0, 3)).toEqual([60_000, 61_000, 63_000]); // grams, the canonical unit
  });

  it('a baseline splits earlier from recent', () => {
    const baseline = { type: 'baseline', of: 'measurements.weight', per: 'month', measure: 'value', recentPeriods: 1, spreadMultiple: 2, minSpread: 500, minHistory: 3, minRecent: 1 };
    expect(run(baseline).test).toMatchObject({ kind: 'baseline', history: [60_000, 61_000, 63_000], spread_multiple: 2, min_spread: 500, min_history: 3, min_recent: 1 });
    expect(run({ ...baseline, recentPeriods: 4 }).test).toBeNull();
  });

  it('nothing to send when there is no whole period', () => {
    const none = dataset({ cycles: [CYCLES[3]], symptoms: DAYS.map(headache) });
    for (const analysis of [{ type: 'frequency', of, per: 'cycle' }, { type: 'exposure', of, window: { daysBefore: 1, daysAfter: 1 }, alpha: 0.05, minEvents: 1 }]) {
      expect(run(analysis, 1, none)).toMatchObject({ test: null, periods: 0 });
    }
  });

  it('only numbers leave: no word, identifier or date (D2)', () => {
    const analyses = [
      { type: 'frequency', of, per: 'month' }, { type: 'exposure', of, window: { phase: 'LUTEAL', lutealDays: 12 }, alpha: 0.05, minEvents: 1 },
      { type: 'over-time', of: 'measurements.weight', per: 'month', measure: 'value' }, { type: 'together', first: of, second: 'measurements.weight', per: 'month', minPairs: 2 },
    ];
    for (const analysis of analyses) {
      const sent = JSON.stringify(run(analysis).test);
      expect(sent).not.toMatch(/SENTINEL|Headache|h-2026|w-2026|2026-|cycles-|symptoms-/);
      expect(sent.replace(/"(kind|[a-z_]+)":/g, '').replace(/"(exposure|frequency|series|pair|baseline)"/g, '')).not.toMatch(/"/);
    }
  });
});

describe('what is never counted', () => {
  it('an event dated after the evaluation date, even if the dataset holds it', () => {
    const later = dataset({ cycles: [...CYCLES, cycle('2026-04-23', '2026-04-27')], symptoms: [...DAYS, '2026-04-22'].map(headache) }, '2026-12-31');
    // the cycle of 26 March is not over on the 20th of April, and the event of the 22nd has not happened
    expect(run({ type: 'exposure', of, window: { daysBefore: 1, daysAfter: 1 }, alpha: 0.05, minEvents: 1 }, 1, later).test).toMatchObject({ days: 84, days_with_event: 4 });
    expect(run({ type: 'frequency', of, per: 'cycle' }, 1, later).test).toEqual({ kind: 'frequency', counts: [5, 0, 2] });
  });

  it('a value in another kind of unit than the latest one', () => {
    const lab = (on: string, value: number, unit: string): SourceRow => ({ id: `l-${on}`, testName: 'TSH', testMapping: 'EXACT', testVocabulary: 'laboratory-test', testCode: 'TSH', testLoinc: '3016-3', testVersion: 1, value, unit, unitCode: unit, unitMapping: 'EXACT', collectedOn: on, collectedPrecision: 'DAY' });
    const parsed = parseRelationship(['laboratory-results.tsh'], { schema: RELATIONSHIP_SCHEMA, features: [{ type: 'series', of: 'laboratory-results.tsh', per: 'month' }], analyses: [{ type: 'over-time', of: 'laboratory-results.tsh', per: 'month', measure: 'value' }] });
    if (!parsed.ok) throw new Error(parsed.detail);
    const mixed = dataset({ 'laboratory-results': [lab('2026-01-10', 4, '%'), lab('2026-02-10', 2, 'mg'), lab('2026-03-10', 3, 'mg')] });
    expect(prepare(parsed.spec.analyses[0], parsed.spec, mixed, WINDOW, TODAY).test).toEqual({ kind: 'series', values: [0.002, 0.003] });
  });
});

describe('a cycle with a recorded pregnancy is not a cycle', () => {
  // the pregnancy falls in the second cycle (29 January to 25 February)
  const pregnant = dataset({ cycles: CYCLES, symptoms: DAYS.map(headache), pregnancy: [{ id: 'p', status: 'ENDED', startedOn: '2026-02-05', startedPrecision: 'DAY', endedOn: '2026-02-12', endedPrecision: 'DAY' }] });

  it.each([
    ['around period starts', { daysBefore: 1, daysAfter: 1 }],
    ['by phase', { phase: 'LUTEAL', lutealDays: 12 }],
  ])('is left out of the window test %s, and counted', (_name, window) => {
    expect(run({ type: 'exposure', of, window, alpha: 0.05, minEvents: 1 }, 1, pregnant)).toMatchObject({ periods: 2, excludedCycles: 1, test: { days: 56 } });
  });

  it('is left out of every per-cycle count, and counted', () => {
    expect(run({ type: 'frequency', of, per: 'cycle' }, 1, pregnant)).toMatchObject({ periods: 2, excludedCycles: 1, test: { counts: [5, 2] } });
    expect(run({ type: 'over-time', of, per: 'cycle', measure: 'count' }, 1, pregnant)).toMatchObject({ excludedCycles: 1, test: { values: [5, 2] } });
    const together = spec([{ type: 'together', first: of, second: 'measurements.weight', per: 'cycle', minPairs: 2 }]);
    expect(prepare(together.analyses[0], together, pregnant, WINDOW, TODAY)).toMatchObject({ periods: 2, excludedCycles: 1 });
    expect(run({ type: 'frequency', of, per: 'month' }, 1, pregnant)).toMatchObject({ excludedCycles: 0, test: { counts: [5, 1, 1] } });
  });
});

