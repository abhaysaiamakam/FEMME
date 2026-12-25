import { describe, expect, it } from 'vitest';

import { LAB_TEST_TERMS } from '../../../vocabularies/laboratory-tests.js';
import { UNAVAILABLE_DOMAINS } from '../../domain-registry.js';
import { parseRelationship, RELATIONSHIP_SCHEMA, type ParsedRelationship } from '../relationship-contract.js';

// Every number here is synthetic test data, not a clinical value.
const inputs = ['cycles', 'symptoms.headache', 'medication-doses'];
const params = (features: unknown[], extra: Record<string, unknown> = {}) => ({ schema: RELATIONSHIP_SCHEMA, features, ...extra });
const position = { type: 'cycle-position', of: 'symptoms.headache' };
const run = (features: unknown[], required: string[] = inputs, extra: Record<string, unknown> = {}): ParsedRelationship => parseRelationship(required, params(features, extra));
const problem = (result: ParsedRelationship) => (result.ok ? 'OK' : result.problem);

describe('relationship inputs (cxi-relationship/1)', () => {
  it('reads a domain, and a domain narrowed by one code', () => {
    const result = run([position]);
    if (!result.ok) throw new Error(result.detail);
    expect(result.spec.inputs).toEqual([
      { name: 'cycles', domain: 'cycles', code: null },
      { name: 'symptoms.headache', domain: 'symptoms', code: 'HEADACHE' },
      { name: 'medication-doses', domain: 'medication-doses', code: null },
    ]);
  });

  it.each([
    ['conditions.pcos', 'PCOS'], ['laboratory-results.tsh', 'TSH'], ['laboratory-results.t4_free', 'T4_FREE'], ['measurements.weight', 'WEIGHT'],
    ['reproductive-observations.basal_body_temperature', 'BASAL_BODY_TEMPERATURE'], ['health-events.appointment', 'APPOINTMENT'],
  ])('narrows %s to %s', (name, code) => {
    const result = parseRelationship(['cycles', 'symptoms', name], params([{ type: 'cycle-position', of: 'symptoms' }]));
    if (!result.ok) throw new Error(result.detail);
    expect(result.spec.inputs.at(-1)).toMatchObject({ name, code });
  });

  it('every laboratory test can be named', () => {
    for (const term of LAB_TEST_TERMS) expect(problem(parseRelationship([`laboratory-results.${term.code.toLowerCase()}`], params([{ type: 'series', of: `laboratory-results.${term.code.toLowerCase()}`, per: 'month' }]))), term.code).toBe('OK');
  });

  it.each(UNAVAILABLE_DOMAINS.map((domain) => domain.key))('an input not read in this version (%s) stops the relationship', (domain) => {
    expect(run([position], ['cycles', 'symptoms.headache', domain])).toMatchObject({ ok: false, problem: 'INPUT_NOT_READ', detail: domain });
    expect(problem(run([position], ['cycles', 'symptoms.headache', `${domain}.anything`]))).toBe('INPUT_NOT_READ');
  });

  it('refuses an unknown domain, an unknown code, a code where a domain cannot be narrowed, and no inputs', () => {
    expect(problem(run([position], ['cycles', 'symptoms.headache', 'astrology']))).toBe('INVALID_INPUT');
    expect(problem(run([position], ['cycles', 'symptoms.migraine_aura_unknown']))).toBe('UNKNOWN_CODE');
    expect(problem(run([position], ['cycles', 'symptoms.headache', 'medications.metformin']))).toBe('UNKNOWN_CODE');
    expect(problem(run([position], ['cycles', 'symptoms.headache', 'health-events.lifestyle']))).toBe('UNKNOWN_CODE');
    expect(problem(run([position], []))).toBe('INVALID_INPUT');
  });
});

describe('relationship parameters', () => {
  it('reads each feature, with the numbers it was given and nothing filled in', () => {
    const result = run([
      position,
      { type: 'cycle-phase', of: 'symptoms.headache', lutealDays: 11 },
      { type: 'event-window', of: 'symptoms.headache', around: 'period-start', daysBefore: 3, daysAfter: 0 },
      { type: 'event-window', of: 'medication-doses', around: 'symptoms.headache', daysBefore: 0, daysAfter: 1 },
      { type: 'series', of: 'symptoms.headache', per: 'cycle' },
      { type: 'series', of: 'symptoms.headache', per: 'month' },
    ], inputs, { minimumEvents: 4, minimumCycles: 2 });
    if (!result.ok) throw new Error(result.detail);
    expect(result.spec.features[1]).toEqual({ type: 'cycle-phase', of: 'symptoms.headache', lutealDays: 11, periovulatoryDays: null });
    expect(result.spec.features).toHaveLength(6);
    expect(result.spec).toMatchObject({ minimumEvents: 4, minimumCycles: 2 });
    const bare = run([position]);
    expect(bare.ok && bare.spec.minimumEvents).toBeNull();
    expect(bare.ok && bare.spec.minimumCycles).toBeNull();
  });

  it.each<[string, unknown]>([
    ['not an object', 7], ['no schema', { features: [position] }], ['another schema', { schema: 'cxi-relationship/2', features: [position] }],
    ['an unknown setting', params([position], { threshold: 3 })], ['no features', params([])], ['features not a list', { schema: RELATIONSHIP_SCHEMA, features: position }],
    ['eleven features', params(Array.from({ length: 11 }, (_, i) => ({ type: 'cycle-phase', of: 'symptoms.headache', lutealDays: i + 1 })))],
    ['the same feature twice', params([position, position])], ['a minimum of zero', params([position], { minimumEvents: 0 })],
    ['a fractional minimum', params([position], { minimumCycles: 1.5 })],
    ['an unknown feature', params([{ type: 'correlation', of: 'symptoms.headache' }])], ['an inherited name as a type', params([{ type: 'toString', of: 'symptoms.headache' }])],
    ['an unknown setting in a feature', params([{ ...position, weight: 2 }])], ['a subject that is not an input', params([{ type: 'cycle-position', of: 'symptoms.nausea' }])],
    ['a span as the subject', params([{ type: 'cycle-position', of: 'cycles' }])],
    ['a phase without a length', params([{ type: 'cycle-phase', of: 'symptoms.headache' }])],
    ['a phase of no days', params([{ type: 'cycle-phase', of: 'symptoms.headache', lutealDays: 0 }])],
    ['a phase longer than the bound', params([{ type: 'cycle-phase', of: 'symptoms.headache', lutealDays: 61 }])],
    ['a phase given as text', params([{ type: 'cycle-phase', of: 'symptoms.headache', lutealDays: '12' }])],
    ['a bad periovulatory length', params([{ type: 'cycle-phase', of: 'symptoms.headache', lutealDays: 12, periovulatoryDays: 31 }])],
    ['a window without its days', params([{ type: 'event-window', of: 'symptoms.headache', around: 'period-start', daysBefore: 2 }])],
    ['a negative window', params([{ type: 'event-window', of: 'symptoms.headache', around: 'period-start', daysBefore: -1, daysAfter: 2 }])],
    ['a window around itself', params([{ type: 'event-window', of: 'symptoms.headache', around: 'symptoms.headache', daysBefore: 1, daysAfter: 1 }])],
    ['a window around a span', params([{ type: 'event-window', of: 'symptoms.headache', around: 'cycles', daysBefore: 1, daysAfter: 1 }])],
    ['a series per week', params([{ type: 'series', of: 'symptoms.headache', per: 'week' }])],
  ])('refuses %s', (_name, parameters) => {
    expect(parseRelationship(inputs, parameters)).toMatchObject({ ok: false, problem: 'INVALID_PARAMETERS' });
  });

  it.each<[string, unknown]>([
    ['cycle position', position], ['cycle phase', { type: 'cycle-phase', of: 'symptoms.headache', lutealDays: 12 }],
    ['a window around period starts', { type: 'event-window', of: 'symptoms.headache', around: 'period-start', daysBefore: 1, daysAfter: 1 }],
    ['a series per cycle', { type: 'series', of: 'symptoms.headache', per: 'cycle' }],
  ])('%s needs "cycles" among the inputs', (_name, feature) => {
    expect(run([feature], ['symptoms.headache'])).toMatchObject({ ok: false, problem: 'INVALID_PARAMETERS' });
    expect(problem(run([feature], ['cycles', 'symptoms.headache']))).toBe('OK');
  });

  it('a series per month and a window around another event need no cycles', () => {
    expect(problem(run([{ type: 'series', of: 'symptoms.headache', per: 'month' }], ['symptoms.headache']))).toBe('OK');
    expect(problem(run([{ type: 'event-window', of: 'medication-doses', around: 'symptoms.headache', daysBefore: 1, daysAfter: 1 }], ['symptoms.headache', 'medication-doses']))).toBe('OK');
  });
});
