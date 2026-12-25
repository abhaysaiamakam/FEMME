import { describe, expect, it } from 'vitest';

import { align } from '../../alignment.js';
import type { ExtractedDomain } from '../../cross-condition-data-layer.service.js';
import type { CxiDataset, SourceRow } from '../../dataset.types.js';
import { READABLE_DOMAINS } from '../../domain-registry.js';
import { normaliseRow } from '../../record-normalisation.js';
import { cycleTallies, halvesOf, inBothHalves, occasionsOf, recurrenceOf, seenInBothHalves, shortfallOf, type CycleTally, type WindowAnalysis } from '../analysis-gates.js';
import { parseRelationship, RELATIONSHIP_SCHEMA } from '../relationship-contract.js';

// M11.5 stage A. Every length and setting here is synthetic test data; every expected number was counted by hand.
const TODAY = '2026-06-10';
const WINDOW = { from: '2026-01-01', to: TODAY };

function dataset(rows: Record<string, SourceRow[]>): CxiDataset {
  const domains: ExtractedDomain[] = READABLE_DOMAINS.map((domain) => {
    const own = (rows[domain.key] ?? []).map((row, i) => ({ id: `${domain.key}-${i}`, revision: 1, source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM', ...row }));
    return {
      report: { domain: domain.key, table: domain.table, scopes: [...domain.scopes], status: 'READ' as const, reason: null, read: own.length, kept: own.length, excluded: {} },
      rows: own,
      records: own.map((row) => normaliseRow(domain, row)),
    };
  });
  return align({ header: { contract: 'cxi-dataset/1', layerVersion: 1, window: { from: '1900-01-01', to: TODAY }, evaluationDate: TODAY, versions: { layer: 1, unitRegistry: 2, vocabularies: {} }, fingerprint: null }, domains });
}

const cycle = (periodStart: string, periodEnd: string | null = null): SourceRow => ({ periodStart, periodEnd });
const headache = (on: string): SourceRow => ({ name: 'Headache', termMapping: 'MAPPED', termVocabulary: 'symptom', termCode: 'HEADACHE', termVersion: 1, startedOn: on, startedPrecision: 'DAY' });
const weight = (on: string): SourceRow => ({ type: 'WEIGHT', value: 60, unit: 'kg', unitCode: 'kg', unitMapping: 'EXACT', measuredOn: on, measuredPrecision: 'DAY' });
// periods every 28 days; five whole cycles, the sixth open
const STARTS = ['2026-01-01', '2026-01-29', '2026-02-26', '2026-03-26', '2026-04-23', '2026-05-21'];
const CYCLES = STARTS.map((start) => cycle(start));
// two around the second period (one before it, one in it), then around the fourth, fifth and sixth; none around the third
const HEADACHES = ['2026-01-27', '2026-01-30', '2026-03-26', '2026-04-22', '2026-05-21'];
// entries on days well away from any period
const ELSEWHERE = ['2026-01-10', '2026-01-17', '2026-02-07', '2026-02-14', '2026-03-07', '2026-03-14', '2026-04-04', '2026-04-11', '2026-05-02', '2026-05-09'];
const data = (over: { headaches?: string[]; elsewhere?: string[]; cycles?: SourceRow[]; more?: Record<string, SourceRow[]> } = {}) =>
  dataset({ cycles: over.cycles ?? CYCLES, symptoms: (over.headaches ?? HEADACHES).map(headache), measurements: (over.elsewhere ?? ELSEWHERE).map(weight), ...over.more });

const of = 'symptoms.headache';
const around = { daysBefore: 2, daysAfter: 2 };
const gates = (over: Record<string, unknown> = {}) => ({ coverage: { minOutsideShare: 0.05, minOutsideToInside: 0.25 }, halves: { minCycles: 2 }, ...over });
function spec(analysis: Record<string, unknown>) {
  const parsed = parseRelationship(['cycles', of, 'measurements.weight'], { schema: RELATIONSHIP_SCHEMA, features: [{ type: 'cycle-position', of }], episodeFreeDays: 1, analyses: [analysis] });
  if (!parsed.ok) throw new Error(parsed.detail);
  return parsed.spec;
}
const recurrence = (over: Record<string, unknown> = {}) => ({ type: 'recurrence', of, window: around, atLeast: { cycles: 2, of: 3 }, ...gates(), ...over });
const exposure = (over: Record<string, unknown> = {}) => ({ type: 'exposure', of, window: around, alpha: 0.05, minEvents: 3, ...gates(), ...over });

function read(analysis: Record<string, unknown>, input = data(), today = TODAY) {
  const built = spec(analysis);
  const declared = built.analyses[0] as WindowAnalysis;
  const window = { from: WINDOW.from, to: today };
  const tallies = cycleTallies(declared, built, input, window, today);
  const occasions = occasionsOf(declared, built, input, window, today);
  return { declared, tallies, occasions, shortfall: shortfallOf(declared, tallies, declared.type === 'recurrence' ? occasions.length : tallies.length) };
}
const counted = (analysis: Record<string, unknown>, input = data(), today = TODAY) => {
  const { declared, occasions } = read(analysis, input, today);
  return recurrenceOf(declared as Extract<WindowAnalysis, { type: 'recurrence' }>, occasions);
};

describe('the count of menstruations with an event around them (G1)', () => {
  it('counts each period once, the days before it with its first days', () => {
    // five periods have an earlier one before them: all but the third have a headache; the two around the second count once
    expect(counted(recurrence())).toEqual({ cycles: 5, withEvent: 4, earlier: { cycles: 2, withEvent: 1 }, later: { cycles: 3, withEvent: 3 }, nothingLogged: 1, stated: false });
  });

  it('does not count the first recorded period, whose days before were not yet being recorded, however early the view starts', () => {
    const built = spec(recurrence());
    const occasions = occasionsOf(built.analyses[0] as WindowAnalysis, built, data(), { from: '2025-11-01', to: TODAY }, TODAY);
    expect(occasions).toHaveLength(5);
  });

  it('leaves out a window that has not passed, and one a pregnancy touches', () => {
    expect(counted(recurrence(), data(), '2026-05-22')).toMatchObject({ cycles: 4, withEvent: 3 });
    const pregnancy = [{ status: 'ENDED', startedOn: '2026-02-25', startedPrecision: 'DAY', endedOn: '2026-03-02', endedPrecision: 'DAY' }];
    // the third period is within it: four windows are left, all with a headache
    expect(counted(recurrence(), data({ more: { pregnancy } }))).toMatchObject({ cycles: 4, withEvent: 4, nothingLogged: 0 });
  });

  it('for a phase, counts whole cycles, leaving out one whose days cannot be told', () => {
    const ENDS = ['2026-01-05', '2026-02-02', '2026-03-02', '2026-03-30', '2026-04-27', '2026-05-25'];
    // the second period's end was not recorded
    const ended = STARTS.map((start, i) => cycle(start, i === 1 ? null : ENDS[i]));
    const follicular = recurrence({ window: { phase: 'FOLLICULAR', lutealDays: 14 } });
    expect(read(follicular, data({ cycles: ended })).occasions).toHaveLength(4);
  });
});

describe('a pattern is stated only if both halves show it (G9)', () => {
  it('not when only her later cycles do', () => {
    // 1 of 2 earlier is less than 2 in 3; with 1 in 2 asked, both halves reach it
    expect(counted(recurrence()).stated).toBe(false);
    expect(counted(recurrence({ atLeast: { cycles: 1, of: 2 } })).stated).toBe(true);
  });

  it('and not before there are as many times as the rule counts out of', () => {
    expect(counted(recurrence({ atLeast: { cycles: 4, of: 8 } })).stated).toBe(false);
  });

  it('says there are too few cycles in each half rather than counting', () => {
    expect(read(recurrence({ halves: { minCycles: 3 } })).shortfall).toBe('TOO_FEW_CYCLES_PER_HALF');
    expect(read(recurrence()).shortfall).toBeNull();
  });

  it('halves the cycles oldest first, the later one the longer', () => {
    expect(halvesOf([1, 2, 3, 4, 5])).toEqual([[1, 2], [3, 4, 5]]);
  });

  it('withdraws a verdict that one half does not show, and leaves every other answer alone', () => {
    const tally = (eventsIn: number): CycleTally => ({ start: '', days: 28, daysIn: 5, loggedIn: 0, loggedOut: 0, events: 2, eventsIn });
    const one = [tally(2), tally(0)];
    const both = [tally(2), tally(1)];
    expect(inBothHalves({ verdict: 'MORE_THAN_EXPECTED', p_value: 0.01 }, one)).toEqual({ verdict: 'NOT_SEEN_IN_BOTH_HALVES', p_value: 0.01 });
    expect(inBothHalves({ verdict: 'MORE_THAN_EXPECTED' }, both)).toEqual({ verdict: 'MORE_THAN_EXPECTED' });
    expect(inBothHalves({ verdict: 'LESS_THAN_EXPECTED' }, both)).toEqual({ verdict: 'NOT_SEEN_IN_BOTH_HALVES' });
    expect(inBothHalves({ verdict: 'NO_CLEAR_DIFFERENCE' }, one)).toEqual({ verdict: 'NO_CLEAR_DIFFERENCE' });
  });

  it('asks each half to lean the same way as the whole', () => {
    const tally = (events: number, eventsIn: number): CycleTally => ({ start: '', days: 28, daysIn: 5, loggedIn: 0, loggedOut: 0, events, eventsIn });
    // share of days in the window: 5 of 28
    expect(seenInBothHalves([tally(2, 2), tally(2, 1)], 1)).toBe(true);
    expect(seenInBothHalves([tally(2, 2), tally(4, 0)], 1)).toBe(false);
    expect(seenInBothHalves([tally(4, 0), tally(4, 0)], -1)).toBe(true);
    // a half with no event at all shows nothing either way
    expect(seenInBothHalves([tally(0, 0), tally(4, 0)], -1)).toBe(false);
  });
});

describe('nothing is said unless she was logging away from the window too (G4)', () => {
  it('entries only around her period give no statement, whatever they look like', () => {
    const only = data({ elsewhere: [] });
    expect(read(recurrence(), only).shortfall).toBe('LOGGING_NOT_SHOWN_OUTSIDE_WINDOW');
    expect(read(exposure(), only).shortfall).toBe('LOGGING_NOT_SHOWN_OUTSIDE_WINDOW');
  });

  it('compares how often she logged outside with how often inside', () => {
    // five cycles of 28 days, 5 window days each; 10 entries on the 115 other days
    const { tallies } = read(exposure());
    const sum = (field: Exclude<keyof CycleTally, 'start'>) => tallies.reduce((total, tally) => total + tally[field], 0);
    expect([sum('days'), sum('daysIn'), sum('loggedOut')]).toEqual([140, 25, 10]);
    expect(read(exposure({ coverage: { minOutsideShare: 0.05, minOutsideToInside: 0.9 } })).shortfall).toBe('LOGGING_NOT_SHOWN_OUTSIDE_WINDOW');
    expect(read(exposure({ coverage: { minOutsideShare: 0.2, minOutsideToInside: 0.01 } })).shortfall).toBe('LOGGING_NOT_SHOWN_OUTSIDE_WINDOW');
    expect(read(exposure()).shortfall).toBeNull();
  });

  it('does not take a laboratory report for a day she was logging', () => {
    const lab = ELSEWHERE.map((on) => ({ testName: 'TSH', testMapping: 'EXACT', testVocabulary: 'laboratory-test', testCode: 'TSH', testLoinc: '3016-3', testVersion: 1, value: 2, unit: 'mIU/L', unitCode: 'm[IU]/L', unitMapping: 'EXACT', collectedOn: on, collectedPrecision: 'DAY' }));
    expect(read(exposure(), data({ elsewhere: [], more: { 'laboratory-results': lab } })).shortfall).toBe('LOGGING_NOT_SHOWN_OUTSIDE_WINDOW');
  });
});

describe('every number is the relationship\'s', () => {
  const of3 = (analysis: unknown) => parseRelationship(['cycles', of], { schema: RELATIONSHIP_SCHEMA, features: [{ type: 'cycle-position', of }], episodeFreeDays: 1, analyses: [analysis] });

  it.each<[string, Record<string, unknown>]>([
    ['no coverage', { coverage: undefined }], ['no outside share', { coverage: { minOutsideShare: 0, minOutsideToInside: 0.5 } }], ['no ratio', { coverage: { minOutsideShare: 0.1 } }],
    ['no halves', { halves: undefined }], ['no cycles per half', { halves: { minCycles: 0 } }], ['an unknown setting', { halves: { minCycles: 2, other: 1 } }],
  ])('refuses a window analysis with %s', (_name, over) => {
    for (const analysis of [recurrence(over), exposure(over)]) expect(of3(JSON.parse(JSON.stringify(analysis)))).toMatchObject({ ok: false, problem: 'INVALID_PARAMETERS' });
  });

  it('refuses a count out of fewer than it asks for, and reads a whole one', () => {
    expect(of3(recurrence({ atLeast: { cycles: 3, of: 2 } }))).toMatchObject({ ok: false });
    expect(of3(recurrence({ atLeast: undefined }))).toMatchObject({ ok: false });
    expect(of3(recurrence()).ok).toBe(true);
  });
});
