import { describe, expect, it } from 'vitest';

import { parseRelationship, RELATIONSHIP_SCHEMA } from '../relationship-contract.js';

// Every number here is synthetic test data, not a clinical value.
const inputs = ['cycles', 'symptoms.headache', 'medication-doses', 'measurements.weight', 'measurements', 'conditions.pcos'];
const of = 'symptoms.headache';
const feature = { type: 'cycle-position', of };
const parse = (analyses: unknown, extra: Record<string, unknown> = { episodeFreeDays: 2 }, required = inputs) =>
  parseRelationship(required, { schema: RELATIONSHIP_SCHEMA, features: [feature], analyses, ...extra });
const gates = { coverage: { minOutsideShare: 0.01, minOutsideToInside: 0.01 }, halves: { minCycles: 1 } };
const exposure = { type: 'exposure', of, window: { phase: 'LUTEAL', lutealDays: 12 }, alpha: 0.05, minEvents: 5, ...gates };
const baseline = { type: 'baseline', of, per: 'cycle', measure: 'count', recentPeriods: 2, spreadMultiple: 2, minSpread: 1, minHistory: 3, minRecent: 1 };

describe('declared analyses', () => {
  it('reads each kind with exactly what it was given', () => {
    const result = parse([
      { type: 'frequency', of, per: 'month' },
      exposure,
      { type: 'exposure', of, window: { daysBefore: 2, daysAfter: 2 }, alpha: 0.01, minEvents: 3, ...gates },
      { type: 'over-time', of: 'measurements.weight', per: 'month', measure: 'value' },
      { type: 'together', first: of, second: 'medication-doses', per: 'cycle', minPairs: 6 },
      baseline,
    ]);
    if (!result.ok) throw new Error(result.detail);
    expect(result.spec.analyses).toHaveLength(6);
    expect(result.spec.analyses[1]).toEqual({ ...exposure, window: { phase: 'LUTEAL', lutealDays: 12, periovulatoryDays: null } });
    expect(result.spec.episodeFreeDays).toBe(2);
  });

  it('a relationship without analyses reads as before', () => {
    const result = parseRelationship(inputs, { schema: RELATIONSHIP_SCHEMA, features: [feature] });
    expect(result.ok && [result.spec.analyses, result.spec.episodeFreeDays]).toEqual([[], null]);
  });

  it('the window-against-days test needs the free days that end an episode, and the periods', () => {
    expect(parse([exposure], {})).toMatchObject({ ok: false, problem: 'INVALID_PARAMETERS' });
    expect(parse([exposure], { episodeFreeDays: 1 }, ['symptoms.headache'])).toMatchObject({ ok: false });
    expect(parse([exposure], { episodeFreeDays: 1 }).ok).toBe(true);
    expect(parse([{ type: 'frequency', of, per: 'month' }], {}).ok).toBe(true);
  });

  it('the window test needs the periods even when nothing else in the relationship does', () => {
    const result = parseRelationship(['symptoms.headache'], {
      schema: RELATIONSHIP_SCHEMA, features: [{ type: 'series', of, per: 'month' }], episodeFreeDays: 1, analyses: [exposure],
    });
    expect(result).toMatchObject({ ok: false, problem: 'INVALID_PARAMETERS' });
    expect(!result.ok && result.detail).toContain('cycles');
  });

  it.each<[string, unknown]>([
    ['not a list', {}], ['none', []], ['eleven', Array.from({ length: 11 }, (_, i) => ({ ...exposure, minEvents: i + 1 }))], ['the same twice', [exposure, exposure]],
    ['an unknown type', [{ type: 'trend', of, per: 'month' }]], ['an inherited name', [{ type: 'constructor', of }]],
    ['a verdict asked over time', [{ type: 'over-time', of, per: 'month', measure: 'count', alpha: 0.05 }]],
    ['a level on a correlation', [{ type: 'together', first: of, second: 'medication-doses', per: 'month', minPairs: 3, alpha: 0.05 }]],
    ['one input twice', [{ type: 'together', first: of, second: of, per: 'month', minPairs: 3 }]],
    ['a span as subject', [{ type: 'frequency', of: 'conditions.pcos', per: 'month' }]],
    ['a subject that is not an input', [{ type: 'frequency', of: 'symptoms.nausea', per: 'month' }]],
    ['a period of weeks', [{ type: 'frequency', of, per: 'week' }]],
    ['the value of a symptom', [{ type: 'over-time', of, per: 'month', measure: 'value' }]],
    ['the value of every measurement at once', [{ type: 'over-time', of: 'measurements', per: 'month', measure: 'value' }]],
    ['no level', [{ ...exposure, alpha: undefined }]], ['a level above a half', [{ ...exposure, alpha: 0.6 }]], ['a level as text', [{ ...exposure, alpha: '0.05' }]],
    ['no minimum', [{ ...exposure, minEvents: 0 }]], ['no window', [{ ...exposure, window: 7 }]],
    ['an unknown phase', [{ ...exposure, window: { phase: 'OVULATION', lutealDays: 12 } }]],
    ['a phase without a length', [{ ...exposure, window: { phase: 'LUTEAL' } }]],
    ['the periovulatory phase without its length', [{ ...exposure, window: { phase: 'PERIOVULATORY', lutealDays: 12 } }]],
    ['a window of days without both', [{ ...exposure, window: { daysBefore: 2 } }]],
    ['an unknown window setting', [{ ...exposure, window: { daysBefore: 2, daysAfter: 2, weight: 1 } }]],
    ['a baseline without its multiple', [{ ...baseline, spreadMultiple: undefined }]],
    ['a baseline without its floor', [{ ...baseline, minSpread: -1 }]], ['a baseline with no recent periods', [{ ...baseline, recentPeriods: 0 }]],
    ['a baseline without its minimums', [{ ...baseline, minHistory: undefined }]],
  ])('refuses %s', (_name, analyses) => {
    expect(parse(analyses)).toMatchObject({ ok: false, problem: 'INVALID_PARAMETERS' });
  });

  it('refuses free days that are not a whole number of days', () => {
    for (const episodeFreeDays of [0, 31, 1.5, '2']) expect(parse([exposure], { episodeFreeDays }), String(episodeFreeDays)).toMatchObject({ ok: false });
  });
});
