import { describe, expect, it } from 'vitest';

import type { AiCategory } from '../../../generated/prisma/client.js';
import type { Observation, Span } from '../../cross-condition/dataset.types.js';
import type { EstimateRow } from '../../cycle-calendar/calendar-assembly.js';
import type { FindingView } from '../../findings/findings-read.service.js';
import { cyclePositionFact } from '../ai-cycle-position.js';
import { estimatesOf } from '../ai-findings-context.service.js';
import { MAX_SERIES, numberText, seriesFacts } from '../ai-series.js';

const USED = (...categories: AiCategory[]) => new Set<AiCategory>(categories);
const provenance = { source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' };
let counter = 0;
const lab = (label: string, value: string, day: string, over: Partial<Observation> = {}): Observation => ({
  domain: 'laboratory-results', kind: 'laboratory-result', label, code: null, quantity: { original: { value, unit: 'mIU/L' }, canonical: null }, category: null, qualifiers: {}, links: {},
  time: { precision: 'DAY', day }, source: { table: 'LaboratoryResult', id: `l${String(++counter).padStart(4, '0')}`, revision: 1 }, provenance, flags: [], ...over,
});
const weight = (value: string, day: string, over: Partial<Observation> = {}): Observation => ({
  domain: 'measurements', kind: 'measurement.weight', label: 'Weight', code: null, quantity: { original: { value, unit: 'kg' }, canonical: { value, unit: 'kg' } }, category: null, qualifiers: {}, links: {},
  time: { precision: 'DAY', day }, source: { table: 'Measurement', id: `m${String(++counter).padStart(4, '0')}`, revision: 1 }, provenance, flags: [], ...over,
});
const cycle = (day: string, id: string, end: string | null = null): Span => ({
  domain: 'cycles', kind: 'cycle', label: 'Menstrual cycle', code: null, category: null, qualifiers: {}, links: {}, start: { precision: 'DAY', day }, end: end ? { precision: 'DAY', day: end } : null,
  source: { table: 'CycleRecord', id, revision: 1 }, provenance, flags: end ? [] : ['OPEN_ENDED'],
});
const JUDGING = /\b(high|low|normal|abnormal|rising|falling|improv\w*|worsen\w*|increas\w*|decreas\w*|elevated|trend\w*|better|worse|good|bad|concern\w*)\b/i;

describe('series facts: arithmetic and nothing else (amendment 1, D18)', () => {
  const tsh = [lab('TSH', '2.1', '2024-03-01'), lab('TSH', '3.4', '2025-06-10'), lab('TSH', '4.2', '2026-11-20')];

  it('states the count, first, latest, previous, difference, lowest and highest, with references to the first and latest records', () => {
    const [fact] = seriesFacts({ observations: tsh, spans: [], used: USED('LABS_AND_DOCUMENTS'), question: 'hello' });
    expect(fact.text).toBe('Series: \'TSH\' (mIU/L), 3 values from 2024-03-01 to 2026-11-20: first 2.1, latest 4.2, previous 3.4, difference +0.8, lowest 2.1, highest 4.2 (descriptive: not an interpretation)');
    expect(fact).toMatchObject({ origin: 'SERIES', category: 'LABS_AND_DOCUMENTS', rank: 1, when: '2026-11-20', ref: tsh[2].source, alsoRefs: [tsh[0].source] });
  });
  it('orders by time whatever order the records arrive in, and shows a fall as a negative difference', () => {
    const shuffled = [tsh[2], tsh[0], tsh[1]].map((o) => ({ ...o }));
    expect(seriesFacts({ observations: shuffled, spans: [], used: USED('LABS_AND_DOCUMENTS'), question: '' })[0].text).toContain('first 2.1, latest 4.2');
    const down = [lab('Ferritin', '30', '2025-01-01', { quantity: { original: { value: '30', unit: 'ng/mL' }, canonical: null } }), lab('Ferritin', '22.5', '2025-06-01', { quantity: { original: { value: '22.5', unit: 'ng/mL' }, canonical: null } })];
    expect(seriesFacts({ observations: down, spans: [], used: USED('LABS_AND_DOCUMENTS'), question: '' })[0].text).toContain('difference -7.5');
  });
  it('needs two values, and skips values that are not numbers or have no usable date', () => {
    expect(seriesFacts({ observations: [tsh[0]], spans: [], used: USED('LABS_AND_DOCUMENTS'), question: '' })).toEqual([]);
    const messy = [tsh[0], lab('TSH', 'positive', '2025-01-01'), lab('TSH', '3.0', '2025-02-01', { time: null }), tsh[1]];
    expect(seriesFacts({ observations: messy, spans: [], used: USED('LABS_AND_DOCUMENTS'), question: '' })[0].text).toContain('2 values');
  });
  it('uses the canonical unit where the conversion was exact, and the printed range of the latest result as printed', () => {
    const converted = [weight('150', '2025-01-01', { quantity: { original: { value: '150', unit: 'lb' }, canonical: { value: '68.04', unit: 'kg' } } }), weight('67', '2025-06-01')];
    expect(seriesFacts({ observations: converted, spans: [], used: USED('MEASUREMENTS'), question: '' })[0].text).toContain("'Weight' (kg), 2 values from 2025-01-01 to 2025-06-01: first 68.04, latest 67");
    const ranged = [tsh[0], { ...tsh[1], quantity: { original: { value: '3.4', unit: 'mIU/L' }, canonical: null, printedRange: '0.4-4.0' } }];
    expect(seriesFacts({ observations: ranged, spans: [], used: USED('LABS_AND_DOCUMENTS'), question: '' })[0].text).toContain('latest printed range 0.4-4.0');
  });
  it('never mixes units: results in another unit are counted and said, and form their own series when there are enough', () => {
    const mixed = [...tsh, lab('TSH', '2.0', '2025-01-01', { quantity: { original: { value: '2.0', unit: 'uIU/mL' }, canonical: null } })];
    const facts = seriesFacts({ observations: mixed, spans: [], used: USED('LABS_AND_DOCUMENTS'), question: '' });
    expect(facts).toHaveLength(1);
    expect(facts[0].text).toContain('3 values');
    expect(facts[0].text).toContain('1 results in another unit were not compared');
    const both = seriesFacts({ observations: [...mixed, lab('TSH', '2.5', '2026-01-01', { quantity: { original: { value: '2.5', unit: 'uIU/mL' }, canonical: null } })], spans: [], used: USED('LABS_AND_DOCUMENTS'), question: '' });
    expect(both.map((fact) => fact.text.match(/\(([^)]+)\)/)![1]).sort()).toEqual(['mIU/L', 'uIU/mL']);
  });
  it('makes no series of a kind that is not in use', () => {
    const observations = [...tsh, weight('60', '2025-01-01'), weight('61', '2025-02-01')];
    expect(seriesFacts({ observations, spans: [], used: USED('CONDITIONS'), question: '' })).toEqual([]);
    expect(seriesFacts({ observations, spans: [], used: USED('MEASUREMENTS'), question: '' }).map((fact) => fact.category)).toEqual(['MEASUREMENTS']);
  });
  it('keeps to eight series, the ones the question names first, then the longest', () => {
    const many = Array.from({ length: 12 }, (_, i) => [lab(`Test${String.fromCharCode(65 + i)}${String.fromCharCode(65 + i)}${String.fromCharCode(65 + i)}`, '1', '2025-01-01'), lab(`Test${String.fromCharCode(65 + i)}${String.fromCharCode(65 + i)}${String.fromCharCode(65 + i)}`, '2', '2025-02-01')]).flat();
    const facts = seriesFacts({ observations: many, spans: [], used: USED('LABS_AND_DOCUMENTS'), question: 'what about my testlll results' });
    expect(facts).toHaveLength(MAX_SERIES);
    expect(facts[0].text).toContain("Series: 'TestLLL");
    // a word of the title in the question, or a word of the question in the title, both name a series
    const byTitleWord = seriesFacts({ observations: [lab('TSH', '1', '2025-01-01'), lab('TSH', '2', '2025-02-01'), lab('Ferritin', '1', '2025-01-01'), lab('Ferritin', '2', '2025-02-01'), lab('Ferritin', '3', '2025-03-01')], spans: [], used: USED('LABS_AND_DOCUMENTS'), question: 'is my tsh ok' });
    expect(byTitleWord[0].text).toContain("Series: 'TSH'");
    expect(byTitleWord).toHaveLength(2);
  });
  it('uses no word that judges a value or a change, whatever the numbers', () => {
    for (const values of [['1', '9'], ['9', '1'], ['5', '5'], ['0.1', '100']]) {
      const text = seriesFacts({ observations: [lab('Marker', values[0], '2025-01-01'), lab('Marker', values[1], '2025-02-01')], spans: [], used: USED('LABS_AND_DOCUMENTS'), question: '' })[0].text;
      expect(text).not.toMatch(JUDGING);
    }
  });
  it('writes numbers plainly', () => {
    expect([numberText(2), numberText(2.5), numberText(0.1 + 0.2), numberText(1234.56789), numberText(-0.00004), numberText(100)]).toEqual(['2', '2.5', '0.3', '1234.5679', '0', '100']);
  });
});

describe('cycle length as a series (D18)', () => {
  const starts = ['2026-07-01', '2026-07-29', '2026-08-28', '2026-09-24', '2026-10-23'];
  const cycles = starts.map((day, i) => cycle(day, `c${i}`));
  it('counts the days between consecutive recorded period starts, only for the reproductive kind', () => {
    const [fact] = seriesFacts({ observations: [], spans: cycles, used: USED('REPRODUCTIVE'), question: '' });
    expect(fact.text).toBe('Series: \'Cycle length\' (days), 4 values from 2026-07-29 to 2026-10-23: first 28, latest 29, previous 27, difference +2, lowest 27, highest 30 (descriptive: not an interpretation)');
    expect(fact).toMatchObject({ category: 'REPRODUCTIVE', ref: { table: 'CycleRecord', id: 'c4' }, alsoRefs: [{ id: 'c1' }] });
    expect(seriesFacts({ observations: [], spans: cycles, used: USED('CONDITIONS'), question: '' })).toEqual([]);
  });
  it('does not count a gap in what she recorded as a cycle, nor two records on one day', () => {
    const gappy = [cycle('2026-01-01', 'a'), cycle('2026-01-29', 'b'), cycle('2026-01-29', 'b2'), cycle('2026-06-01', 'c'), cycle('2026-06-30', 'd')];
    const [fact] = seriesFacts({ observations: [], spans: gappy, used: USED('REPRODUCTIVE'), question: '' });
    expect(fact.text).toContain('2 values');
    expect(fact.text).toContain('lowest 28, highest 29');
  });
  it('makes none from fewer than three recorded starts', () => {
    expect(seriesFacts({ observations: [], spans: cycles.slice(0, 2), used: USED('REPRODUCTIVE'), question: '' })).toEqual([]);
  });
});

describe("where she is in her cycle (D19): the calendar's own rules", () => {
  const today = '2026-12-18';
  const base = { today, cycles: [cycle('2026-12-01', 'c1', '2026-12-05')], pregnancyOngoing: false as boolean | null, estimates: [] as EstimateRow[] };
  const estimate = (type: EstimateRow['type'], date: string): EstimateRow => ({ type, date, lower: null, upper: null, findingId: `f-${type}`, findingStatus: 'CURRENT', engineVersion: 'e1', staleSince: null });

  it('counts the cycle day from the latest recorded period start, and says the phase is not known without current estimates', () => {
    const fact = cyclePositionFact(base)!;
    expect(fact.text).toMatch(/^Cycle position today: cycle day 18 of the cycle that began 2026-12-01; phase not known: .+ \(an estimate, not a guarantee and not contraception; cycle-phase-mapping-1\.0\.0\)$/);
    expect(fact).toMatchObject({ origin: 'DERIVED', category: 'REPRODUCTIVE', rank: 0, ref: { table: 'CycleRecord', id: 'c1' }, rules: ['cycle-phase-mapping-1.0.0'] });
  });
  it('infers nothing from a fixed cycle day: day 14 with no estimates is not ovulation', () => {
    const fact = cyclePositionFact({ ...base, today: '2026-12-14' })!;
    expect(fact.text).toContain('cycle day 14');
    expect(fact.text).toContain('phase not known');
    expect(fact.text).not.toContain('estimated phase');
    expect(fact.text).not.toMatch(/phase: (luteal|follicular|ovulatory)/i);
  });
  it('calls a recorded period day a recorded period day', () => {
    expect(cyclePositionFact({ ...base, today: '2026-12-03' })!.text).toContain('cycle day 3 of the cycle that began 2026-12-01; a recorded period day');
  });
  it('gives an estimated phase only while a current ovulation estimate and a current next-period estimate exist', () => {
    const both = [estimate('OVULATION', '2026-12-14'), estimate('NEXT_PERIOD', '2026-12-29')];
    expect(cyclePositionFact({ ...base, estimates: both })!.text).toContain('estimated phase: luteal, resting on a current ovulation estimate and a current next-period estimate; no phase length is assumed');
    expect(cyclePositionFact({ ...base, estimates: [both[0]] })!.text).toContain('phase not known');
    expect(cyclePositionFact({ ...base, estimates: [{ ...both[0], findingStatus: 'STALE' }, both[1]] })!.text).toContain('phase not known');
  });
  it('gives none while a pregnancy is ongoing, and says it cannot tell when pregnancy records are not available', () => {
    expect(cyclePositionFact({ ...base, pregnancyOngoing: true, pregnancyRef: { table: 'Pregnancy', id: 'p1', revision: 1 } })).toMatchObject({ text: 'Cycle position today: not given while a pregnancy is recorded as ongoing', ref: { table: 'Pregnancy', id: 'p1' } });
    const unknown = cyclePositionFact({ ...base, pregnancyOngoing: null })!;
    expect(unknown.text).toMatch(/^Cycle position today: not given, because pregnancy records are not available/);
    expect(unknown.text).not.toMatch(/cycle day/);
  });
  it('says nothing when no period is recorded, and ignores one dated after today', () => {
    expect(cyclePositionFact({ ...base, cycles: [] })).toBeNull();
    expect(cyclePositionFact({ ...base, cycles: [cycle('2027-01-01', 'future')] })).toBeNull();
  });
});

describe('the estimates a finding states, as the calendar reads them (D19)', () => {
  const view = (analysisKey: string, result: unknown): FindingView => ({ id: 'f1', analysisKey, analysisVersion: 1, findingType: 'x', subjectKey: '', contentClass: 'VALIDATED_CALCULATION', outcome: 'RESULT', insufficientReasons: [], result, dataQuality: {}, missingInformation: [], limitations: [], uncertainty: {}, provenance: { source: 'SYSTEM', verification: 'UNVERIFIED', inputChannel: 'SYSTEM' }, inputHash: 'h', consentPurpose: 'CYCLE_PREDICTION', computedAt: '2026-12-01T00:00:00.000Z', status: 'CURRENT', current: true, staleSince: null, supersededAt: null, supersededById: null, inputs: [], rules: [] });
  it('reads the next-period estimate and the fertility estimates, and nothing from anything else', () => {
    expect(estimatesOf(view('cycle-prediction', { predictedDate: '2026-12-29', intervals: [{ level: 80, lower: '2026-12-27', upper: '2027-01-01' }], engineVersion: 'v1' }))).toEqual([{ type: 'NEXT_PERIOD', date: '2026-12-29', lower: '2026-12-27', upper: '2027-01-01', findingId: 'f1', findingStatus: 'CURRENT', engineVersion: 'v1', staleSince: null }]);
    expect(estimatesOf(view('fertility-estimate', { ovulation: { date: '2026-12-14' }, fertileWindow: { start: { date: '2026-12-10' }, end: { date: '2026-12-15' } } })).map((row) => [row.type, row.date])).toEqual([['OVULATION', '2026-12-14'], ['FERTILE_WINDOW_START', '2026-12-10'], ['FERTILE_WINDOW_END', '2026-12-15']]);
    expect(estimatesOf(view('something-else', { predictedDate: '2026-12-29' }))).toEqual([]);
  });
  it('skips anything that is not a real date', () => {
    expect(estimatesOf(view('cycle-prediction', { predictedDate: 'soon' }))).toEqual([]);
    expect(estimatesOf(view('fertility-estimate', { ovulation: { date: 5 }, fertileWindow: null }))).toEqual([]);
    expect(estimatesOf(view('cycle-prediction', null))).toEqual([]);
  });
});
