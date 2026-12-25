import { describe, expect, it } from 'vitest';

import { ACCESS_PURPOSES } from '../../access-control/constants/access-purposes.js';
import { DATA_USE_POLICY, isDataUsePermitted } from '../../access-control/constants/data-use-policy.js';
import { CONSENT_PURPOSES } from '../../consent/consent-purposes.js';
import type { CxiDataset } from '../dataset.types.js';
import { LIFESTYLE_PURPOSE, LIFESTYLE_SCOPES, READABLE_DOMAINS, READABLE_SCOPES, UNAVAILABLE_DOMAINS } from '../domain-registry.js';
import { normaliseRow } from '../record-normalisation.js';
import { eventsOf } from '../relationship/features.js';
import { parseInput, parseRelationship } from '../relationship/relationship-contract.js';

/** H1 (ADR-117): her sleep, activity and wellbeing records in the cross-condition engine, only under her own separate choice. */
const LIFESTYLE = READABLE_DOMAINS.filter((domain) => domain.purpose === LIFESTYLE_PURPOSE);
const domain = (key: string) => READABLE_DOMAINS.find((item) => item.key === key)!;
const trust = { id: 'r1', revision: 1, source: 'USER_REPORTED', verification: 'USER_REPORTED', inputChannel: 'FORM' };

describe('the data-use rule for her lifestyle records (H1, ADR-117)', () => {
  it('lets only her own LIFESTYLE_INSIGHTS choice read them to state an association, and no other processing purpose', () => {
    for (const scope of ['LIFESTYLE', 'WELLBEING'] as const) {
      for (const purpose of Object.keys(ACCESS_PURPOSES) as Array<keyof typeof ACCESS_PURPOSES>) {
        const viaCrossCondition = purpose === 'CROSS_CONDITION_INTELLIGENCE' || purpose === 'CYCLE_INSIGHTS' || purpose === 'CYCLE_PREDICTION' || purpose === 'ANALYTICS';
        if (viaCrossCondition) expect(isDataUsePermitted([scope], purpose), `${scope} ${purpose}`).toBe(false);
      }
      expect(isDataUsePermitted([scope], LIFESTYLE_PURPOSE)).toBe(true);
      expect(DATA_USE_POLICY[scope]!.usesAllowedFor).toEqual({ LIFESTYLE_INSIGHTS: ['FINDING_GENERATION'] });
      // diagnosis and changing a condition are never allowed, for any purpose
      expect(DATA_USE_POLICY[scope]!.forbiddenUses).toEqual(expect.arrayContaining(['DIAGNOSTIC_EVIDENCE', 'CONDITION_CREATION', 'CONDITION_CHANGE']));
      for (const forbidden of ['DIAGNOSTIC_EVIDENCE', 'CONDITION_CREATION', 'CONDITION_CHANGE']) expect(DATA_USE_POLICY[scope]!.usesAllowedFor?.LIFESTYLE_INSIGHTS ?? []).not.toContain(forbidden);
    }
  });

  it('is a purpose that needs her consent, is not yet legally reviewed text, and is separate from the cross-condition consent', () => {
    expect(ACCESS_PURPOSES.LIFESTYLE_INSIGHTS.requiresOwnerConsent).toBe(true);
    expect(CONSENT_PURPOSES.LIFESTYLE_INSIGHTS.gatesAccess).toBe(true);
    expect(CONSENT_PURPOSES.LIFESTYLE_INSIGHTS.key).not.toBe(CONSENT_PURPOSES.CROSS_CONDITION_INTELLIGENCE.key);
  });

  it('keeps the cross-condition purpose from ever reading them: the base scopes stay without lifestyle and wellbeing', () => {
    expect(READABLE_SCOPES).not.toContain('LIFESTYLE');
    expect(READABLE_SCOPES).not.toContain('WELLBEING');
    expect([...LIFESTYLE_SCOPES]).toEqual(['LIFESTYLE', 'WELLBEING']);
  });
});

describe('the lifestyle domains (H1, ADR-117)', () => {
  it('are exactly sleep, activity, drinks and wellbeing check-ins, each under her own choice, and nothing else of the lifestyle records', () => {
    expect(LIFESTYLE.map((item) => item.key).sort()).toEqual(['activity', 'hydration', 'sleep', 'wellbeing-check-ins']);
    expect(UNAVAILABLE_DOMAINS.map((item) => item.key).sort()).toEqual(['bleeding-days', 'food', 'journal', 'lifestyle-profile']);
  });

  it('read no note, name, description or other free text', () => {
    for (const item of LIFESTYLE) {
      for (const column of item.columns) expect(column, `${item.key}.${column}`).not.toMatch(/^(note|notes|name|description|content|title|drink|instructions)$/i);
    }
  });

  it('turn a row into a kind that says only what an enumerated column says, with the recorded number as a quantity and no threshold of their own', () => {
    const sleep = normaliseRow(domain('sleep'), { ...trust, durationMinutes: 330, quality: 'POOR', startedOn: '2026-03-01', startedPrecision: 'DAY' });
    expect(sleep).toMatchObject({ domain: 'sleep', kind: 'sleep.poor', category: 'POOR', quantity: { original: { value: '330', unit: 'min' } } });
    expect(normaliseRow(domain('sleep'), { ...trust, durationMinutes: 400, quality: null }).kind).toBe('sleep.unrated');
    expect(normaliseRow(domain('activity'), { ...trust, durationMinutes: 40, effort: 'VIGOROUS', termMapping: 'UNMAPPED' })).toMatchObject({ kind: 'activity.vigorous', category: 'VIGOROUS' });
    expect(normaliseRow(domain('wellbeing-check-ins'), { ...trust, kind: 'MOOD', rating: 2, stressLevel: null })).toMatchObject({ kind: 'wellbeing.mood', quantity: { original: { value: '2' } } });
    expect(normaliseRow(domain('wellbeing-check-ins'), { ...trust, kind: 'STRESS', rating: null, stressLevel: 'HIGH' })).toMatchObject({ kind: 'wellbeing.stress-high', category: 'HIGH' });
  });
});

describe('inputs of a relationship that name her lifestyle records (H1, ADR-117)', () => {
  it('can be narrowed by what an enumerated column says, and by a number that is the relationship\'s own', () => {
    expect(parseInput('sleep.poor')).toEqual({ name: 'sleep.poor', domain: 'sleep', code: 'poor' });
    expect(parseInput('sleep__lt360')).toEqual({ name: 'sleep__lt360', domain: 'sleep', code: null, threshold: { op: 'lt', value: 360 } });
    expect(parseInput('wellbeing-check-ins.mood__lte2')).toMatchObject({ domain: 'wellbeing-check-ins', code: 'mood', threshold: { op: 'lte', value: 2 } });
    expect(parseInput('wellbeing-check-ins.stress-high')).toMatchObject({ code: 'stress-high' });
  });

  it('refuse an unknown code, a threshold on anything else, a malformed threshold, and a record that is still withheld', () => {
    expect(parseInput('sleep.excellent')).toMatchObject({ problem: 'UNKNOWN_CODE' });
    expect(parseInput('symptoms.headache__lt3')).toMatchObject({ problem: 'INVALID_INPUT' });
    expect(parseInput('sleep__lt')).toMatchObject({ problem: 'INVALID_INPUT' });
    expect(parseInput('sleep__lt3__lt4')).toMatchObject({ problem: 'INVALID_INPUT' });
    expect(parseInput('sleep__approx360')).toMatchObject({ problem: 'INVALID_INPUT' });
    for (const withheld of ['food', 'journal', 'lifestyle-profile']) expect(parseInput(withheld), withheld).toMatchObject({ problem: 'INPUT_NOT_READ' });
  });

  it('are events the engine can ask a feature about', () => {
    const parsed = parseRelationship(['symptoms.headache', 'sleep__lt360'], {
      schema: 'cxi-relationship/1', features: [{ type: 'event-window', of: 'symptoms.headache', around: 'sleep__lt360', daysBefore: 1, daysAfter: 0 }],
      analyses: [{ type: 'together', first: 'symptoms.headache', second: 'sleep__lt360', per: 'month', minPairs: 3 }],
    });
    expect(parsed.ok).toBe(true);
  });

  it('match a record only when its recorded number passes the limit, and never a record with no number', () => {
    const record = (id: string, kind: string, value: string | null) => ({
      domain: 'sleep', kind, label: 'Sleep', code: null, category: null, qualifiers: {}, links: {}, flags: [],
      quantity: value === null ? null : { original: { value, unit: 'min' }, canonical: { value, unit: 'min' } },
      source: { table: 'SleepEntry', id, revision: 1 }, time: { precision: 'DAY', day: '2026-03-01' },
    });
    const dataset = { observations: [record('a', 'sleep.poor', '300'), record('b', 'sleep.good', '480'), record('c', 'sleep.poor', '360'), record('d', 'sleep.unrated', null)] } as unknown as CxiDataset;
    const input = parseInput('sleep__lt360');
    if ('problem' in input) throw new Error('unreachable');
    expect(eventsOf(input, dataset).map((event) => event.id)).toEqual(['a']);
    const poor = parseInput('sleep.poor');
    if ('problem' in poor) throw new Error('unreachable');
    expect(eventsOf(poor, dataset).map((event) => event.id)).toEqual(['a', 'c']);
  });
});
