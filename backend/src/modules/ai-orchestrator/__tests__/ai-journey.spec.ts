import { describe, expect, it, vi } from 'vitest';

import { AttemptsJourneyContributor, BleedingJourneyContributor, LifeStageJourneyContributor, PmddJourneyContributor } from '../ai-journey-contributors.js';
import { attemptsFact, bleedingFacts, JOURNEY_DOMAINS, lifeStageFact, longestRun, MAX_REFS, NEWEST_DAYS, pmddFacts, type PmddDayRow } from '../ai-journey.js';

const WINDOW = { from: '2026-06-22', to: '2026-12-19' };
const pmdd = (day: string, level: string, cycleDay: number | null = null, id = `p-${day}`): PmddDayRow => ({ id, day, revision: 1, source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM', cycle: { cycleDay }, irritability: level, anxiety: 'NONE', lowMood: level, dayAffected: 'A_LITTLE', lifeAffected: 'NONE' });

describe('condition-journey facts for FEMME AI (M13.9)', () => {
  it('summarises PMDD days as her own entries, names the days with an item at severe by cycle day, and never diagnoses', () => {
    const facts = pmddFacts([pmdd('2026-12-18', 'SEVERE', 22), pmdd('2026-12-10', 'A_LITTLE', 14), pmdd('2026-12-09', 'SEVERE', null)], WINDOW);
    const summary = facts.find((fact) => fact.kind === 'PMDD_SUMMARY')!;
    expect(summary).toMatchObject({ category: 'CONDITIONS', origin: 'SERIES', domain: 'journey-pmdd', ref: { table: 'PmddDay', id: 'p-2026-12-18' } });
    expect(summary.text).toContain('3 days logged');
    expect(summary.text).toContain('2 days had at least one item at severe, on cycle day 22');
    expect(summary.text).toContain('1 of them fall before any recorded period');
    expect(summary.text).toContain('not a diagnosis');
    expect(summary.text).toContain('not the same as no symptoms');
    expect(summary.alsoRefs).toHaveLength(2);
    expect(facts.filter((fact) => fact.kind === 'PMDD_DAY')).toHaveLength(3);
    for (const fact of facts) expect(fact.text).not.toMatch(/\b(?:you have|has PMDD|suffers|disorder|severity of)\b/i);
  });

  it('says nothing when nothing was logged in the window, and counts only days inside it', () => {
    expect(pmddFacts([], WINDOW)).toEqual([]);
    expect(pmddFacts([pmdd('2025-01-01', 'SEVERE')], WINDOW)).toEqual([]);
    expect(bleedingFacts([{ id: 'b1', day: '2020-01-01', intensity: 'HEAVY' }], WINDOW)).toEqual([]);
  });

  it('gives only the newest days as separate facts and names at most MAX_REFS records behind a summary', () => {
    const rows = Array.from({ length: 90 }, (_, index) => ({ id: `b${index}`, day: new Date(Date.parse('2026-12-19T00:00:00Z') - index * 86_400_000).toISOString().slice(0, 10), intensity: 'LIGHT' }));
    const facts = bleedingFacts(rows, WINDOW);
    expect(facts.filter((fact) => fact.kind === 'BLEEDING_DAY')).toHaveLength(NEWEST_DAYS);
    const summary = facts.find((fact) => fact.kind === 'BLEEDING_SUMMARY')!;
    expect(1 + (summary.alsoRefs?.length ?? 0)).toBe(MAX_REFS);
    expect(summary.text).toContain('90 days logged');
    expect(summary.text).toContain('longest run of consecutive logged days is 90');
    expect(summary.text).toContain('unknown, not days without bleeding');
  });

  it('counts the longest run of consecutive days', () => {
    expect(longestRun([])).toBe(0);
    expect(longestRun(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-05', '2026-12-06', '2026-12-06'])).toBe(3);
  });

  it('gives her stage of life in her words, never the record she gave as support', () => {
    const fact = lifeStageFact({ stage: 'CONCEIVING', entryId: 'e1', effectiveOn: '2026-11-01', confirmedAt: new Date('2026-11-02T10:00:00Z') })!;
    expect(fact.text).toContain('planning or trying for a pregnancy, from 2026-11-01');
    expect(fact.text).toContain('FEMME never sets it');
    expect(fact).toMatchObject({ category: 'PROFILE', ref: { table: 'LifeStageEntry', id: 'e1' } });
    expect(lifeStageFact({ stage: 'UNSET', entryId: null, effectiveOn: null, confirmedAt: null })).toBeNull();
  });

  it('gives the attempts log only as a count and only when it is on', () => {
    expect(attemptsFact({ userId: 'u', on: false, countLast30Days: 3 })).toBeNull();
    const fact = attemptsFact({ userId: 'u', on: true, countLast30Days: 1 })!;
    expect(fact.text).toContain('1 day logged in the last 30 days');
    expect(fact.text).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(fact.ref.table).toBe('FertilityLogSetting');
  });

  it('keeps every journey kind in the category of plan D3, with one origin each', () => {
    const declared = [PmddJourneyContributor, BleedingJourneyContributor, LifeStageJourneyContributor, AttemptsJourneyContributor].map((contributor) => {
      const instance = new (contributor as unknown as new (service: object) => { id: string; origin: string; categories: readonly string[] })({});
      return [instance.id, instance.categories.join(), instance.origin];
    });
    expect(declared).toEqual([['journey-pmdd', 'CONDITIONS', 'SERIES'], ['journey-bleeding', 'REPRODUCTIVE', 'SERIES'], ['journey-life-stage', 'PROFILE', 'RECORD'], ['journey-attempts', 'REPRODUCTIVE', 'DERIVED']]);
    expect(JOURNEY_DOMAINS).toEqual(declared.map(([id]) => id));
    const kinds = [
      ...pmddFacts([pmdd('2026-12-18', 'SEVERE', 1)], WINDOW), ...bleedingFacts([{ id: 'b', day: '2026-12-18', intensity: 'HEAVY' }], WINDOW),
      lifeStageFact({ stage: 'PREGNANT', entryId: 'e', effectiveOn: null, confirmedAt: null })!, attemptsFact({ userId: 'u', on: true, countLast30Days: 0 })!,
    ];
    for (const fact of kinds) {
      const [, category, origin] = declared.find(([id]) => id === fact.domain)!;
      expect([fact.category, fact.origin === 'RECORD' || fact.origin === 'SERIES' || fact.origin === 'DERIVED' ? fact.origin : null]).toContain(category);
      expect(origin === fact.origin || (fact.origin === 'SERIES' && origin === 'SERIES')).toBe(true);
    }
  });
});

describe('each journey contributor reads nothing unless its own kind is in use (M13.9 D3)', () => {
  const input = (used: string[]) => ({ userId: 'u', question: 'q', needs: {}, raw: { used, today: '2026-12-19', window: WINDOW, facts: [] }, wide: null, findings: {} }) as never;

  it.each([
    ['PMDD', 'CONDITIONS', (service: object) => new PmddJourneyContributor(service as never), 'list'],
    ['bleeding', 'REPRODUCTIVE', (service: object) => new BleedingJourneyContributor(service as never), 'list'],
    ['life stage', 'PROFILE', (service: object) => new LifeStageJourneyContributor(service as never), 'get'],
    ['attempts', 'REPRODUCTIVE', (service: object) => new AttemptsJourneyContributor(service as never), 'attemptLogOn'],
  ] as const)('%s: with %s not in use, no service is called and no fact is given', async (_name, _category, make, method) => {
    const service = { [method]: vi.fn(async () => ({ data: [], nextBefore: null, history: [], current: {} })) };
    const result = await make(service).contribute(input(['MEASUREMENTS']));
    expect(result.facts).toEqual([]);
    expect(service[method]).not.toHaveBeenCalled();
  });
});
