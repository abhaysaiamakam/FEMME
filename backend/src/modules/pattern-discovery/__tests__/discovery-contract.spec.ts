import { describe, expect, it } from 'vitest';

import { buildDiscoveryRequest, validateDiscoveryResponse } from '../discovery-client.js';
import { parseSearch } from '../discovery-contract.js';
import { addUp, counted, insideCycles, ranges } from '../discovery-inputs.js';
import { sha256 } from '../../reproductive-analysis/intelligence-client.js';

/** M11.6 stage B. Every number here is synthetic. */
const settings = {
  schema: 'cxi-discovery/1', firstOffset: 0, lastOffset: 1, episodeFreeDays: 1, alpha: 0.05, lookDays: 182, minSpanDays: 182,
  minLoggedShare: 0.5, minEvents: 8, minAnchorEvents: 8, minPeriodStarts: 4, cycleEdges: [-13, -6, -2, 4, 11], blockDays: 91, recentDays: 365, recentAlpha: 0.05, minDaysSinceLastPeriod: 365, modes: ['PAST_MENOPAUSE'],
};
const inputs = ['cycles', 'symptoms.night_sweats', 'symptoms.headache'];
const parameters = (changes: Record<string, unknown> = {}) => ({ ...settings, pairs: [['symptoms.night_sweats', 'symptoms.headache']], ...changes });
const refused = (requiredInputs: string[], value: unknown) => {
  const parsed = parseSearch(requiredInputs, value);
  return parsed.ok ? 'ACCEPTED' : parsed.detail;
};

describe('search definition', () => {
  it('reads the pairs by position and every number', () => {
    const parsed = parseSearch(inputs, parameters({ pairs: [['symptoms.night_sweats', 'symptoms.headache'], ['symptoms.headache', 'symptoms.night_sweats']] }));
    expect(parsed).toMatchObject({ ok: true, spec: { pairs: [[0, 1], [1, 0]], numbers: { first_offset: 0, block_days: 91, cycle_edges: [-13, -6, -2, 4, 11] } } });
    expect(parsed.ok && parsed.spec.inputs.map((input) => input.name)).toEqual(['symptoms.night_sweats', 'symptoms.headache']);
  });

  it('has no default: each setting left out, or one it does not know, is refused', () => {
    for (const key of Object.keys(settings)) {
      const { [key]: _left, ...rest } = parameters() as Record<string, unknown>;
      expect(refused(inputs, rest), key).not.toBe('ACCEPTED');
    }
    expect(refused(inputs, parameters({ minEvent: 1 }))).not.toBe('ACCEPTED');
    for (const changes of [{ alpha: 0 }, { alpha: 0.6 }, { minLoggedShare: 0 }, { minEvents: 0 }, { firstOffset: 2 }, { cycleEdges: [] }, { cycleEdges: [4, -2] }, { pairs: [] }, { lookDays: 1.5 }, { recentDays: 0 }, { recentAlpha: 0 }, { recentAlpha: 0.6 }, { minDaysSinceLastPeriod: 0 }]) {
      expect(refused(inputs, parameters(changes)), JSON.stringify(changes)).not.toBe('ACCEPTED');
    }
  });

  it('searches only what the plan allows, and never a thing against itself or the entry it is on', () => {
    const pair = (a: string, b: string) => refused(['cycles', a, b], parameters({ pairs: [[a, b]] }));
    for (const closed of ['medication-doses', 'measurements.weight', 'sleep', 'wellbeing-check-ins', 'conditions.pcos', 'symptoms']) {
      expect(pair(closed, 'symptoms.headache'), closed).not.toBe('ACCEPTED');
    }
    expect(refused(['cycles', 'symptoms.headache'], parameters({ pairs: [['symptoms.headache', 'symptoms.headache']] }))).toContain('itself');
    expect(pair('pain-details.pelvic_pain', 'symptoms.pelvic_pain')).toContain('entry it is on');
    expect(pair('symptoms.headache', 'migraine-episodes')).toContain('headache it is on');
    expect(pair('symptoms.headache', 'pain-details.headache')).toContain('entry it is on');
    expect(pair('migraine-episodes', 'symptoms.night_sweats')).toBe('ACCEPTED');
    expect(pair('pain-details.pelvic_pain', 'symptoms.bloating')).toBe('ACCEPTED');
  });

  it('refuses a list of inputs that is not exactly what the pairs read, a pair twice and too many pairs', () => {
    expect(refused(['symptoms.night_sweats', 'symptoms.headache'], parameters())).toContain('required inputs');
    expect(refused([...inputs, 'symptoms.fatigue'], parameters())).toContain('required inputs');
    const twice = ['symptoms.night_sweats', 'symptoms.headache'];
    expect(refused(inputs, parameters({ pairs: [twice, twice] }))).toContain('twice');
    expect(refused(inputs, parameters({ pairs: Array.from({ length: 61 }, () => twice) }))).toContain('60');
  });
});

describe('search response', () => {
  const parsed = parseSearch(inputs, parameters());
  if (!parsed.ok) throw new Error(parsed.detail);
  const { spec } = parsed;
  const sent = buildDiscoveryRequest(spec, 3, { logged: [0], things: [[0], []], period_starts: [], excluded: [], as_of: 0, mode: 'PAST_MENOPAUSE' });
  const pair = { first: 0, second: 1, code: 'STATED', events: 9, hits: 9, days: 300, window_days: 60, expected: 1.5 };
  const answer = (changes: Record<string, unknown> = {}) => ({ contract: 'cxi-discovery/1', status: 'SEARCHED', look: 2, pairs_searched: 1, first_day: 0, end_day: 364, results: [pair], profiles: [], request_sha256: sha256(sent), ...changes });

  it('sends the version of the definition beside its numbers', () => {
    expect(JSON.parse(sent.toString('utf8'))).toMatchObject({ definition_version: 3, mode: 'PAST_MENOPAUSE', definition: { recent_days: 365, recent_alpha: 0.05 } });
    expect(JSON.parse(sent.toString('utf8'))).not.toHaveProperty('past_menopause');
    expect(JSON.parse(sent.toString('utf8'))).not.toHaveProperty('cycling');
  });

  it('takes an answer about exactly what was asked', () => {
    expect(validateDiscoveryResponse(answer(), sent, spec)).toEqual({ status: 'SEARCHED', look: 2, first_day: 0, end_day: 364, profiles: [], results: [pair] });
    expect(validateDiscoveryResponse(answer({ status: 'TOO_SHORT', results: [], pairs_searched: 0 }), sent, spec).results).toEqual([]);
  });

  it('takes the pattern of a thing across her cycles', () => {
    const shown = answer({ profiles: [{ index: 1, points: [[-1, 0.2], [0, 0.4]] }] });
    expect(validateDiscoveryResponse(shown, sent, spec).profiles).toEqual([{ index: 1, points: [[-1, 0.2], [0, 0.4]] }]);
  });

  it('refuses anything else', () => {
    const bad = [
      answer({ request_sha256: sha256(Buffer.from('other')) }), answer({ status: 'MAYBE' }), answer({ results: [] }), answer({ pairs_searched: 2 }), answer({ note: 'x' }),
      answer({ results: [{ ...pair, second: 0 }] }), answer({ results: [{ ...pair, code: 'LIKELY' }] }), answer({ results: [{ ...pair, hits: 10 }] }),
      answer({ results: [{ ...pair, window_days: 301 }] }), answer({ results: [{ ...pair, p_value: 0.01 }] }), answer({ status: 'TOO_SHORT' }), answer({ end_day: -1 }), answer({ first_day: 1.5 }), answer({ results: [{ ...pair, expected: -1 }] }), answer({ results: [{ ...pair, expected: 'x' }] }),
      answer({ profiles: [{ index: 5, points: [] }] }), answer({ profiles: [{ index: 0, points: [[0, 2]] }] }), answer({ profiles: [{ index: 0, points: [] }, { index: 0, points: [] }] }),
    ];
    for (const response of bad) expect(() => validateDiscoveryResponse(response, sent, spec)).toThrow();
  });
});

describe('what a finding counted', () => {
  it('counts spells on the searched days only, and adds the four numbers up again', () => {
    const numbers = { logged: [0, 1, 2, 3, 4, 5, 8, 9, 10], things: [[1, 2, 8], [2, 3, 9], [4, 10]], period_starts: [], excluded: [4], as_of: 10, mode: 'PAST_MENOPAUSE' as const };
    const rebuilt = counted(numbers, 1, 10, 1);
    expect(rebuilt.searched).toEqual([1, 2, 3, 5, 8, 9]);
    // a spell that begins on a day left out, or after the last day searched, is not counted
    expect(rebuilt.spells).toEqual([[1, 8], [2, 9], []]);
    expect(addUp(rebuilt.searched, rebuilt.spells[0], rebuilt.spells[1], 0, 1)).toEqual({ events: 2, hits: 2, days: 6, windowDays: 4 });
    expect(ranges(rebuilt.searched)).toEqual([[1, 3], [5, 5], [8, 9]]);
  });
});

const cyclingSettings = {
  smoothingWidth: 2, priorDays: 2, blockPriorEvents: 1, blockScaleLimit: 4, longestCycleDays: 45, reachDays: 20, minCompleteCycles: 6, daysAfterPregnancy: 90,
  hormonalMethods: ['COMBINED_PILL', 'HORMONAL_IUD'],
};
const cycling = (changes: Record<string, unknown> = {}) => {
  const { minDaysSinceLastPeriod: _left, ...rest } = settings;
  return { ...rest, pairs: [['symptoms.night_sweats', 'symptoms.headache']], modes: ['CYCLING'], cycling: cyclingSettings, ...changes };
};

describe('who a definition searches', () => {
  it('lists its modes, and what belongs to a mode goes only with it', () => {
    expect(refused(inputs, cycling())).toBe('ACCEPTED');
    expect(refused(inputs, parameters({ modes: ['PAST_MENOPAUSE', 'CYCLING'], cycling: cyclingSettings }))).toBe('ACCEPTED');
    const both = parseSearch(inputs, parameters({ modes: ['PAST_MENOPAUSE', 'CYCLING'], cycling: cyclingSettings }));
    expect(both.ok && [both.spec.modes, both.spec.minDaysSinceLastPeriod, both.spec.cycling?.settings.min_complete_cycles]).toEqual([['PAST_MENOPAUSE', 'CYCLING'], 365, 6]);
    for (const modes of [undefined, [], ['ANYONE'], ['CYCLING', 'CYCLING'], 'CYCLING']) {
      expect(refused(inputs, { ...parameters(), modes }), String(modes)).not.toBe('ACCEPTED');
    }
    // a number for a kind of woman the definition does not search is refused, as is a missing one for a kind it does
    expect(refused(inputs, parameters({ cycling: cyclingSettings }))).toContain('goes with CYCLING');
    expect(refused(inputs, cycling({ minDaysSinceLastPeriod: 365 }))).toContain('goes with PAST_MENOPAUSE');
    const { cycling: _gone, ...without } = cycling() as Record<string, unknown>;
    expect(refused(inputs, without)).toContain('goes with CYCLING');
  });

  it('has no default for the cycling settings, and bounds them', () => {
    for (const key of Object.keys(cyclingSettings)) {
      const { [key]: _left, ...rest } = cyclingSettings as Record<string, unknown>;
      expect(refused(inputs, cycling({ cycling: rest })), key).not.toBe('ACCEPTED');
    }
    expect(refused(inputs, cycling({ cycling: { ...cyclingSettings, note: 1 } }))).not.toBe('ACCEPTED');
    const bad: Array<Record<string, unknown>> = [
      { smoothingWidth: 4 }, { smoothingWidth: -1 }, { priorDays: 0 }, { blockPriorEvents: 0 }, { blockScaleLimit: 0.5 }, { longestCycleDays: 1 }, { reachDays: 0 }, { minCompleteCycles: 0 },
      { daysAfterPregnancy: -1 }, { hormonalMethods: [] }, { hormonalMethods: ['COMBINED_PILL', 'COMBINED_PILL'] }, { hormonalMethods: ['WITCHCRAFT'] },
    ];
    for (const change of bad) expect(refused(inputs, cycling({ cycling: { ...cyclingSettings, ...change } })), JSON.stringify(change)).not.toBe('ACCEPTED');
  });

  it('sends the settings for cycles with that mode and with no other', () => {
    const parsed = parseSearch(inputs, cycling());
    if (!parsed.ok) throw new Error(parsed.detail);
    const numbers = { logged: [0], things: [[0], []], period_starts: [], excluded: [], as_of: 0 };
    const sent = JSON.parse(buildDiscoveryRequest(parsed.spec, 2, { ...numbers, mode: 'CYCLING' }).toString('utf8'));
    expect(sent).toMatchObject({ mode: 'CYCLING', cycling: { smoothing_width: 2, min_complete_cycles: 6 }, definition_version: 2 });
    expect(JSON.parse(buildDiscoveryRequest(parsed.spec, 2, { ...numbers, mode: 'PAST_MENOPAUSE' }).toString('utf8'))).not.toHaveProperty('cycling');
  });

  it('searches, for a woman who records her periods, only days inside a recorded cycle of the stated length', () => {
    expect([...insideCycles([5, 33, 100, 128, 156], 45, 0, 200)].sort((a, b) => a - b)).toEqual([...Array.from({ length: 28 }, (_, i) => 5 + i), ...Array.from({ length: 28 }, (_, i) => 100 + i), ...Array.from({ length: 28 }, (_, i) => 128 + i)]);
    expect(insideCycles([5, 33, 61], 45, 20, 200).size).toBe(28);
    expect(insideCycles([5, 33, 61], 45, 0, 50).size).toBe(28);
    const numbers = { logged: Array.from({ length: 70 }, (_, i) => i), things: [[10, 40], [11, 41]], period_starts: [5, 33, 61], excluded: [], as_of: 70, mode: 'CYCLING' as const };
    expect(counted(numbers, 0, 70, 1, 45).searched).toEqual(Array.from({ length: 56 }, (_, i) => 5 + i));
    expect(counted(numbers, 0, 70, 1, null).searched).toHaveLength(70);
  });
});
