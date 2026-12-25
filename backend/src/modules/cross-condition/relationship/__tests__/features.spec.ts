import { describe, expect, it } from 'vitest';

import { align } from '../../alignment.js';
import type { ExtractedDomain } from '../../cross-condition-data-layer.service.js';
import type { CxiDataset, SourceRow } from '../../dataset.types.js';
import { READABLE_DOMAINS } from '../../domain-registry.js';
import { normaliseRow } from '../../record-normalisation.js';
import { computeFeatures, type CycleItem, type FeatureSet, type MonthItem, type PhaseItem, type PositionItem, type WindowItem } from '../features.js';
import { parseRelationship, RELATIONSHIP_SCHEMA, type RelationshipSpec } from '../relationship-contract.js';

// Every phase length, window and minimum here is synthetic test data, not a clinical value.
const TODAY = '2026-03-20';
const WINDOW = { from: '2026-01-01', to: '2026-03-31' };
const trust = (id: string) => ({ id, revision: 1, source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' });

function dataset(rows: Record<string, SourceRow[]>, denied: string[] = [], to = TODAY): CxiDataset {
  const domains: ExtractedDomain[] = READABLE_DOMAINS.map((domain) => {
    const own = denied.includes(domain.key) ? [] : (rows[domain.key] ?? []).map((row, i) => ({ ...trust(typeof row.id === 'string' ? row.id : `${domain.key}-${i}`), ...row }));
    return {
      report: { domain: domain.key, table: domain.table, scopes: [...domain.scopes], status: denied.includes(domain.key) ? ('DENIED' as const) : ('READ' as const), reason: null, read: own.length, kept: own.length, excluded: {} },
      rows: own,
      records: own.map((row) => normaliseRow(domain, row)),
    };
  });
  return align({ header: { contract: 'cxi-dataset/1', layerVersion: 1, window: { from: '1900-01-01', to }, evaluationDate: TODAY, versions: { layer: 1, unitRegistry: 2, vocabularies: {} }, fingerprint: null }, domains });
}

const cycle = (id: string, periodStart: string, periodEnd: string | null): SourceRow => ({ id, periodStart, periodEnd });
const headache = (on: string, extra: SourceRow = {}): SourceRow => ({ id: `h-${on}`, name: 'Headache', termMapping: 'MAPPED', termVocabulary: 'symptom', termCode: 'HEADACHE', termVersion: 1, startedOn: on, startedPrecision: 'DAY', ...extra });
// cycle 1: 3 Jan, 28 days; cycle 2: 31 Jan, 30 days; cycle 3: from 2 Mar, still open
const CYCLES = [cycle('c1', '2026-01-03', '2026-01-07'), cycle('c2', '2026-01-31', '2026-02-04'), cycle('c3', '2026-03-02', null)];
const DAYS = ['2026-01-01', '2026-01-03', '2026-01-05', '2026-01-10', '2026-01-17', '2026-01-20', '2026-01-30', '2026-02-15', '2026-03-02', '2026-03-10', '2026-03-19'];
const history = () => dataset({ cycles: CYCLES, symptoms: DAYS.map((on) => headache(on)) });

function spec(features: unknown[], extra: Record<string, unknown> = {}, inputs = ['cycles', 'symptoms.headache']): RelationshipSpec {
  const parsed = parseRelationship(inputs, { schema: RELATIONSHIP_SCHEMA, features, ...extra });
  if (!parsed.ok) throw new Error(parsed.detail);
  return parsed.spec;
}
const items = <T>(result: FeatureSet, index = 0): T[] => (result.features[index] as unknown as { items: T[] }).items;
const run = (features: unknown[], data = history(), window = WINDOW, extra: Record<string, unknown> = {}) => computeFeatures(spec(features, extra), data, window, TODAY);
const byDay = <T extends { day: string }>(list: T[]) => Object.fromEntries(list.map((item) => [item.day, item]));

const POSITION = { type: 'cycle-position', of: 'symptoms.headache' };
const PHASE = { type: 'cycle-phase', of: 'symptoms.headache', lutealDays: 12, periovulatoryDays: 3 };
const AROUND = { type: 'event-window', of: 'symptoms.headache', around: 'period-start', daysBefore: 2, daysAfter: 1 };

describe('cycle position, hand-counted', () => {
  it('gives each event its cycle day, the days to the next period and the cycle length, and nothing it cannot know', () => {
    const at = byDay(items<PositionItem>(run([POSITION])));
    const row = (day: string) => [at[day].cycleDay, at[day].daysBeforeNext, at[day].cycleLength, at[day].reason];
    expect(row('2026-01-01')).toEqual([null, null, null, 'BEFORE_FIRST_RECORDED_PERIOD']);
    expect(row('2026-01-03')).toEqual([1, 28, 28, null]);
    expect(row('2026-01-10')).toEqual([8, 21, 28, null]);
    expect(row('2026-01-30')).toEqual([28, 1, 28, null]);
    expect(row('2026-02-15')).toEqual([16, 15, 30, null]);
    expect(row('2026-03-02')).toEqual([1, null, null, null]);
    expect(row('2026-03-19')).toEqual([18, null, null, null]);
    expect(at['2026-01-10'].periodStart).toBe('2026-01-03');
  });

  it('counts from a period before the window, and names events only inside it', () => {
    const out = run([POSITION], history(), { from: '2026-02-01', to: '2026-02-28' });
    expect(items<PositionItem>(out).map((item) => [item.day, item.cycleDay])).toEqual([['2026-02-15', 16]]);
  });

  it('never uses a date after the evaluation date, for events or for periods', () => {
    const data = dataset({ cycles: [...CYCLES, cycle('future', '2026-03-28', null)], symptoms: [headache('2026-03-19'), headache('2026-03-25')] });
    expect(items<PositionItem>(run([POSITION], data))).toEqual([expect.objectContaining({ day: '2026-03-19', daysBeforeNext: null })]);
  });

  it('an ongoing pregnancy stops the open cycle; an unread pregnancy record does the same, and says why', () => {
    const pregnant = dataset({ cycles: CYCLES, symptoms: [headache('2026-01-10'), headache('2026-03-10')], pregnancy: [{ id: 'p', status: 'ONGOING', startedOn: '2026-03-05', startedPrecision: 'DAY' }] });
    const at = byDay(items<PositionItem>(run([POSITION], pregnant)));
    expect(at['2026-03-10']).toMatchObject({ cycleDay: null, reason: 'PREGNANCY_ONGOING' });
    expect(at['2026-01-10'].cycleDay).toBe(8);
    const unread = dataset({ cycles: CYCLES, symptoms: [headache('2026-01-10'), headache('2026-03-10')] }, ['pregnancy']);
    const other = byDay(items<PositionItem>(run([POSITION], unread)));
    expect(other['2026-03-10']).toMatchObject({ cycleDay: null, reason: 'PREGNANCY_STATUS_UNKNOWN' });
    expect(other['2026-01-10'].cycleDay).toBe(8);
  });

  it('names contraception recorded as in use that day', () => {
    const data = dataset({
      cycles: CYCLES, symptoms: [headache('2026-01-10'), headache('2026-02-15')],
      contraception: [{ id: 'k', method: 'COMBINED_PILL', isCurrent: false, startedOn: '2026-02-01', startedPrecision: 'DAY', endedOn: '2026-02-28', endedPrecision: 'DAY' }],
    });
    const at = byDay(items<PositionItem>(run([POSITION], data)));
    expect(at['2026-01-10'].contraception).toBeNull();
    expect(at['2026-02-15'].contraception).toBe('COMBINED_PILL');
  });
});

describe('cycle phase, from the lengths the relationship gives', () => {
  it('menstrual from recorded bleeding, then counted back from the next recorded period', () => {
    const at = byDay(items<PhaseItem>(run([PHASE])));
    const row = (day: string) => [at[day].phase, at[day].noPhase];
    expect(row('2026-01-01')).toEqual([null, 'NO_CYCLE_DAY']);
    expect(row('2026-01-03')).toEqual(['MENSTRUAL', null]);
    expect(row('2026-01-05')).toEqual(['MENSTRUAL', null]);
    expect(row('2026-01-10')).toEqual(['FOLLICULAR', null]);
    expect(row('2026-01-17')).toEqual(['PERIOVULATORY', null]); // 14 days before the next
    expect(row('2026-01-20')).toEqual(['LUTEAL', null]); // 11 days before
    expect(row('2026-02-15')).toEqual(['PERIOVULATORY', null]); // 15 days before: the edge of 12 + 3
    expect(row('2026-03-02')).toEqual(['MENSTRUAL', null]);
    expect(row('2026-03-10')).toEqual([null, 'CYCLE_NOT_COMPLETE']);
  });

  it('a different approved length gives a different answer, and without a periovulatory length there is none', () => {
    const at = byDay(items<PhaseItem>(run([{ type: 'cycle-phase', of: 'symptoms.headache', lutealDays: 14 }])));
    expect(at['2026-01-17'].phase).toBe('LUTEAL');
    expect(at['2026-02-15'].phase).toBe('FOLLICULAR');
  });

  it('without a recorded period end, a day after the start is not called follicular', () => {
    const data = dataset({ cycles: [cycle('c1', '2026-01-03', null), cycle('c2', '2026-01-31', null)], symptoms: [headache('2026-01-03'), headache('2026-01-05'), headache('2026-01-25')] });
    const at = byDay(items<PhaseItem>(run([PHASE], data)));
    expect(at['2026-01-03'].phase).toBe('MENSTRUAL');
    expect(at['2026-01-05']).toMatchObject({ phase: null, noPhase: 'PERIOD_END_NOT_RECORDED' });
    expect(at['2026-01-25'].phase).toBe('LUTEAL');
  });

  it('a cycle that contains a recorded pregnancy gets no phase', () => {
    const data = dataset({
      cycles: CYCLES, symptoms: [headache('2026-01-20'), headache('2026-02-15')],
      pregnancy: [{ id: 'p', status: 'ENDED', startedOn: '2026-01-15', startedPrecision: 'DAY', endedOn: '2026-01-25', endedPrecision: 'DAY' }],
    });
    const at = byDay(items<PhaseItem>(run([PHASE], data)));
    expect(at['2026-01-20']).toMatchObject({ phase: null, noPhase: 'CYCLE_SPANS_PREGNANCY', spansPregnancy: true });
    expect(at['2026-02-15']).toMatchObject({ phase: 'PERIOVULATORY', spansPregnancy: false });
  });
});

describe('event windows', () => {
  it('says within or not around each recorded period start, with the offset', () => {
    const at = byDay(items<WindowItem>(run([AROUND])));
    const row = (day: string) => [at[day].proximity, at[day].offset, at[day].reason];
    expect(row('2026-01-01')).toEqual(['WITHIN', -2, null]);
    expect(row('2026-01-03')).toEqual(['WITHIN', 0, null]);
    expect(row('2026-01-05')).toEqual(['NOT_WITHIN', 2, null]);
    expect(row('2026-01-30')).toEqual(['WITHIN', -1, null]);
    expect(row('2026-02-15')).toEqual(['NOT_WITHIN', 15, null]);
    expect(row('2026-03-02')).toEqual(['WITHIN', 0, null]);
    expect(row('2026-03-19')).toEqual(['UNKNOWN', 17, 'ANCHOR_MAY_NOT_HAVE_HAPPENED_YET']);
    expect(at['2026-01-30'].anchorId).toBe('c2');
  });

  it('cannot say "not near" before her first recorded period, or with no period at all', () => {
    const before = dataset({ cycles: CYCLES, symptoms: [headache('2025-12-20')] });
    const window = { from: '2025-12-01', to: '2026-03-31' };
    expect(items<WindowItem>(run([AROUND], before, window))[0]).toMatchObject({ proximity: 'UNKNOWN', reason: 'BEFORE_FIRST_RECORDED_PERIOD' });
    // her only period record is dated after the day of evaluation: there is nothing to anchor to yet
    const onlyLater = dataset({ cycles: [cycle('later', '2026-03-28', null)], symptoms: [headache('2026-01-10')] }, [], '2026-12-31');
    expect(items<WindowItem>(run([AROUND], onlyLater))[0]).toMatchObject({ proximity: 'UNKNOWN', reason: 'NO_ANCHOR', offset: null, anchorId: null });
  });

  it('works around another input, takes the nearest qualifying anchor, and of two equally near the earlier', () => {
    const around = { type: 'event-window', of: 'medication-doses', around: 'symptoms.headache', daysBefore: 2, daysAfter: 2 };
    const data = dataset({
      symptoms: [headache('2026-01-08'), headache('2026-01-12'), headache('2026-02-01')],
      'medication-doses': [
        { id: 'd1', medicationId: 'm', status: 'TAKEN', takenAt: '2026-01-10T09:00:00' },
        { id: 'd2', medicationId: 'm', status: 'TAKEN', takenAt: '2026-01-20T09:00:00' },
      ],
    });
    const out = computeFeatures(spec([around], {}, ['symptoms.headache', 'medication-doses']), data, WINDOW, TODAY);
    expect(items<WindowItem>(out).map((item) => [item.id, item.proximity, item.offset, item.anchorId])).toEqual([
      ['d1', 'WITHIN', 2, 'h-2026-01-08'],
      ['d2', 'NOT_WITHIN', 8, 'h-2026-01-12'],
    ]);
    expect(out.inputs.find((input) => input.name === 'medication-doses')).toMatchObject({ zoneNotCaptured: 2 });
  });
});

describe('series, with their denominators and gaps', () => {
  it('counts per month, zeros included, and marks a month only partly covered', () => {
    const out = run([{ type: 'series', of: 'symptoms.headache', per: 'month' }]);
    const months = (out.features[0] as { months: MonthItem[] }).months;
    expect(months.map((item) => [item.month, item.count, item.partial, item.anyRecords])).toEqual([['2026-01', 7, false, true], ['2026-02', 1, false, true], ['2026-03', 3, true, true]]);
    const gap = computeFeatures(spec([{ type: 'series', of: 'symptoms.headache', per: 'month' }], {}, ['symptoms.headache']), dataset({ symptoms: [headache('2026-01-02'), headache('2026-03-02')] }), WINDOW, TODAY);
    expect((gap.features[0] as { months: MonthItem[] }).months[1]).toMatchObject({ month: '2026-02', count: 0, anyRecords: false, ids: [] });
  });

  it('a month-only date counts in its month, never on a day', () => {
    const data = dataset({ cycles: CYCLES, symptoms: [headache('2026-02-01', { id: 'coarse', startedPrecision: 'MONTH' })] });
    const out = run([{ type: 'series', of: 'symptoms.headache', per: 'month' }, POSITION], data);
    expect((out.features[0] as { months: MonthItem[] }).months[1]).toMatchObject({ count: 1, ids: ['coarse'] });
    expect(items<PositionItem>(out, 1)).toEqual([]);
    expect(out.inputs.find((input) => input.name === 'symptoms.headache')).toMatchObject({ inWindow: 1, withDay: 0, coarseDate: 1 });
  });

  it('counts per cycle with each length, and leaves the open cycle open', () => {
    const out = run([{ type: 'series', of: 'symptoms.headache', per: 'cycle' }]);
    const cycles = (out.features[0] as { cycles: CycleItem[] }).cycles;
    expect(cycles.map((item) => [item.periodStart, item.length, item.count, item.complete])).toEqual([['2026-01-03', 28, 6, true], ['2026-01-31', 30, 1, true], ['2026-03-02', null, 3, false]]);
    expect(out.completeCycles).toBe(2);
    expect(cycles.map((item) => item.partial)).toEqual([false, false, false]);
  });

  it('marks a cycle cut by the window, on either side, and leaves out one wholly outside', () => {
    const series = [{ type: 'series', of: 'symptoms.headache', per: 'cycle' }];
    const cyclesFor = (window: { from: string; to: string }) => (run(series, history(), window).features[0] as { cycles: CycleItem[] }).cycles.map((item) => [item.periodStart, item.partial, item.count]);
    expect(cyclesFor({ from: '2026-01-10', to: '2026-02-10' })).toEqual([['2026-01-03', true, 4], ['2026-01-31', true, 0]]);
    // the day the next period starts is outside the cycle before it
    expect(cyclesFor({ from: '2026-01-31', to: '2026-03-01' })).toEqual([['2026-01-31', false, 1]]);
    expect(cyclesFor({ from: '2026-01-03', to: '2026-01-30' })).toEqual([['2026-01-03', false, 6]]);
  });
});

describe('inputs, sufficiency and determinism', () => {
  it('a narrowed input matches by code only, and counts what has no code', () => {
    const data = dataset({ cycles: CYCLES, symptoms: [headache('2026-01-10'), { id: 'n', name: 'Nausea', termMapping: 'MAPPED', termVocabulary: 'symptom', termCode: 'NAUSEA', termVersion: 1, startedOn: '2026-01-11', startedPrecision: 'DAY' }, { id: 'u', name: 'head thing', termMapping: 'UNMAPPED', startedOn: '2026-01-12', startedPrecision: 'DAY' }] });
    const out = run([POSITION], data);
    expect(items<PositionItem>(out).map((item) => item.id)).toEqual(['h-2026-01-10']);
    expect(out.inputs.find((input) => input.name === 'symptoms.headache')).toMatchObject({ inWindow: 1, uncoded: 1 });
  });

  it('narrows measurements by their type', () => {
    const weight = (id: string, type: string): SourceRow => ({ id, type, value: 60, unit: 'kg', unitCode: 'kg', unitMapping: 'EXACT', measuredOn: '2026-01-10', measuredPrecision: 'DAY' });
    const out = computeFeatures(spec([{ type: 'series', of: 'measurements.weight', per: 'month' }], {}, ['measurements.weight']), dataset({ measurements: [weight('w', 'WEIGHT'), weight('o', 'OTHER')] }), WINDOW, TODAY);
    expect((out.features[0] as { months: MonthItem[] }).months[0].ids).toEqual(['w']);
  });

  it('below a stated minimum it computes nothing and says what is short', () => {
    const out = run([POSITION], history(), WINDOW, { minimumEvents: 12, minimumCycles: 3 });
    expect(out).toMatchObject({ status: 'INSUFFICIENT_DATA', features: [] });
    expect(out.shortfall).toEqual([{ of: 'events', input: 'symptoms.headache', needed: 12, have: 11 }, { of: 'cycles', input: null, needed: 3, have: 2 }]);
    expect(run([POSITION], history(), WINDOW, { minimumEvents: 11, minimumCycles: 2 }).status).toBe('COMPUTED');
  });

  it('is the same whatever order the records arrive in, and uses no causal or advisory words', () => {
    const features = [PHASE, AROUND, { type: 'series', of: 'symptoms.headache', per: 'cycle' }];
    const forward = run(features);
    const backward = run(features, dataset({ cycles: [...CYCLES].reverse(), symptoms: [...DAYS].reverse().map((on) => headache(on)) }));
    expect(backward).toEqual(forward);
    expect(JSON.stringify(forward).toLowerCase()).not.toMatch(/caus|trigger|because|due to|should|risk|likely|normal/);
  });
});

describe('edges', () => {
  it('the last recorded day of bleeding is still menstrual', () => {
    const data = dataset({ cycles: CYCLES, symptoms: [headache('2026-01-07'), headache('2026-01-08')] });
    expect(items<PhaseItem>(run([PHASE], data)).map((item) => item.phase)).toEqual(['MENSTRUAL', 'FOLLICULAR']);
  });

  it('uses nothing dated after the evaluation date even if the dataset holds it: no event, period or anchor', () => {
    const data = dataset(
      { cycles: [...CYCLES, cycle('future', '2026-03-28', null)], symptoms: [headache('2026-03-19'), headache('2026-03-25')], 'medication-doses': [{ id: 'd', medicationId: 'm', status: 'TAKEN', takenAt: '2026-03-18T09:00:00' }] },
      [], '2026-12-31',
    );
    const out = run([POSITION, AROUND], data);
    expect(items<PositionItem>(out)).toEqual([expect.objectContaining({ day: '2026-03-19', daysBeforeNext: null, cycleLength: null })]);
    expect(items<WindowItem>(out, 1)[0]).toMatchObject({ proximity: 'UNKNOWN', anchorId: 'c3' });
    const around = { type: 'event-window', of: 'medication-doses', around: 'symptoms.headache', daysBefore: 0, daysAfter: 10 };
    const late = dataset({ symptoms: [headache('2026-03-25')], 'medication-doses': [{ id: 'd', medicationId: 'm', status: 'TAKEN', takenAt: '2026-03-18T09:00:00' }] }, [], '2026-12-31');
    expect(items<WindowItem>(computeFeatures(spec([around], {}, ['symptoms.headache', 'medication-doses']), late, WINDOW, TODAY))[0]).toMatchObject({ proximity: 'UNKNOWN', reason: 'NO_ANCHOR' });
  });

  it('two recordings of one period start are one cycle', () => {
    const data = dataset({ cycles: [...CYCLES, cycle('c2b', '2026-01-31', '2026-02-04')], symptoms: [headache('2026-02-15')] });
    const out = run([{ type: 'series', of: 'symptoms.headache', per: 'cycle' }], data);
    expect((out.features[0] as { cycles: CycleItem[] }).cycles.map((item) => item.periodStart)).toEqual(['2026-01-03', '2026-01-31', '2026-03-02']);
  });

  it('an event is never its own anchor where the two inputs overlap', () => {
    const around = { type: 'event-window', of: 'symptoms', around: 'symptoms.headache', daysBefore: 1, daysAfter: 1 };
    const out = computeFeatures(spec([around], {}, ['symptoms', 'symptoms.headache']), dataset({ symptoms: [headache('2026-01-10'), headache('2026-02-10')] }), WINDOW, TODAY);
    expect(items<WindowItem>(out).map((item) => [item.proximity, item.offset])).toEqual([['NOT_WITHIN', -31], ['NOT_WITHIN', 31]]);
  });

  it('of two anchors equally near, the earlier one is named, whatever their identifiers', () => {
    const around = { type: 'event-window', of: 'medication-doses', around: 'symptoms.headache', daysBefore: 3, daysAfter: 3 };
    const data = dataset({ symptoms: [headache('2026-01-08', { id: 'z' }), headache('2026-01-12', { id: 'a' })], 'medication-doses': [{ id: 'd', medicationId: 'm', status: 'TAKEN', takenAt: '2026-01-10T09:00:00' }] });
    expect(items<WindowItem>(computeFeatures(spec([around], {}, ['symptoms.headache', 'medication-doses']), data, WINDOW, TODAY))[0]).toMatchObject({ anchorId: 'z', offset: 2 });
  });

  it('a month cut by the window counts only the part inside it', () => {
    const out = run([{ type: 'series', of: 'symptoms.headache', per: 'month' }], history(), { from: '2026-01-10', to: '2026-01-20' });
    expect((out.features[0] as { months: MonthItem[] }).months).toEqual([expect.objectContaining({ month: '2026-01', count: 3, partial: true })]);
  });
});

describe('a relationship is about all of its inputs', () => {
  const inputs = ['cycles', 'symptoms.headache', 'conditions.pcos'];
  const pcos = { id: 'k', name: 'PCOS', termMapping: 'MAPPED', termVocabulary: 'condition-module', termCode: 'PCOS', termVersion: 1, status: 'ACTIVE' };
  const about = (data: CxiDataset) => computeFeatures(spec([POSITION], {}, inputs), data, WINDOW, TODAY);

  it('computes nothing, naming the input, when she has no record of a condition it names', () => {
    expect(about(history())).toMatchObject({ status: 'INSUFFICIENT_DATA', features: [], shortfall: [{ of: 'input', input: 'conditions.pcos', needed: 1, have: 0 }] });
    // another condition, or the same words with no code, is not that condition
    const other = dataset({ cycles: CYCLES, symptoms: [headache('2026-01-10')], conditions: [{ ...pcos, termCode: 'ENDOMETRIOSIS' }, { id: 'u', name: 'PCOS maybe', termMapping: 'UNMAPPED', status: 'ACTIVE' }] });
    expect(about(other).status).toBe('INSUFFICIENT_DATA');
  });

  it('computes when she has it', () => {
    expect(about(dataset({ cycles: CYCLES, symptoms: [headache('2026-01-10')], conditions: [pcos] })).status).toBe('COMPUTED');
  });

  it('lists every missing input, periods and events included', () => {
    expect(about(dataset({})).shortfall.map((item) => item.input)).toEqual(inputs);
  });

  it('an input she has only outside the window is still hers: a zero is then a real count', () => {
    const data = dataset({ cycles: CYCLES, symptoms: [headache('2025-06-01')] });
    const out = run([{ type: 'series', of: 'symptoms.headache', per: 'month' }], data);
    expect(out.status).toBe('COMPUTED');
    expect((out.features[0] as { months: MonthItem[] }).months.map((item) => item.count)).toEqual([0, 0, 0]);
  });
});

