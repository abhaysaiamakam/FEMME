import { describe, expect, it } from 'vitest';

import { activityConsistencyFact, goalProgressFacts, recordingDaysFacts, GOAL_COUNT_CATEGORY } from '../ai-lifestyle-summary-facts.js';

const consistency = {
  period: { from: '2026-11-22', to: '2026-12-21', days: 30 },
  activeDays: 12, entries: 14, minutesRecorded: 480, entriesWithoutMinutes: 2,
  weeks: [{ activeDays: 3 }, { activeDays: 4 }, { activeDays: 2 }, { activeDays: 3 }, { activeDays: 0 }],
  previous: { from: '2026-10-23', to: '2026-11-21', activeDays: 9, entries: 10, minutesRecorded: 300 },
  undatedEntries: 1, incomplete: false,
};
const refs = [{ id: 'a1', revision: 1 }, { id: 'a2', revision: 2 }];
const BANNED = /\b(should|must|goal met|behind|ahead|failed|streak|good|bad|poor|great|well done|missed|only\b.*days|too (few|many)|healthy|unhealthy|improv\w+|worse)\b/i;

describe('the activity consistency fact (H5 E3)', () => {
  it('says what she logged, set beside the period before, week by week, with her own lengths', () => {
    const fact = activityConsistencyFact(consistency, refs)!;
    expect(fact).toMatchObject({ category: 'LIFESTYLE', origin: 'DERIVED', domain: 'journey-lifestyle-summary', kind: 'ACTIVITY_CONSISTENCY', ref: { table: 'ActivityEntry', id: 'a1', revision: 1 } });
    expect(fact.alsoRefs).toEqual([{ table: 'ActivityEntry', id: 'a2', revision: 2 }]);
    expect(fact.text).toContain('on 12 days, 14 entries, 480 minutes in the entries that gave a length (2 entries gave no length)');
    expect(fact.text).toContain('on 9 days, 10 entries');
    expect(fact.text).toContain('week by week: 3, 4, 2, 3, 0');
    expect(fact.text).toContain('1 entry has no known date');
  });

  it('sets no target, makes no judgement and says a day with nothing is not a missed day', () => {
    const fact = activityConsistencyFact(consistency, refs)!;
    expect(fact.text).toContain('a day with nothing recorded is not a missed day');
    expect(fact.text.replace(/a day with nothing recorded is not a missed day/, '')).not.toMatch(BANNED);
  });

  it('is not made without a record to point at, and says when only her latest entries could be read', () => {
    expect(activityConsistencyFact(consistency, [])).toBeNull();
    expect(activityConsistencyFact({ ...consistency, incomplete: true }, refs)!.text).toContain('Only her most recent entries could be read');
  });
});

describe('the recording-days facts (H5 E3)', () => {
  const summary = {
    period: { from: '2026-11-22', to: '2026-12-21', days: 30 }, previousPeriod: { from: '2026-10-23', to: '2026-11-21' },
    logs: {
      sleep: { recordedDays: 20, entries: 21, previousRecordedDays: 15, undatedEntries: 0, incomplete: false, averageMinutes: 420 },
      food: { recordedDays: 0, entries: 0, previousRecordedDays: 0, undatedEntries: 0, incomplete: false },
      checkIns: { recordedDays: 5, entries: 6, previousRecordedDays: 8, undatedEntries: 2, incomplete: true },
      other: { recordedDays: 1, entries: 1, previousRecordedDays: 0, undatedEntries: 0, incomplete: false },
    },
  };
  const all = { sleep: [{ id: 's1', revision: 1 }], food: [], checkIns: [{ id: 'c1', revision: null }], other: [{ id: 'x', revision: 1 }] };

  it('makes one fact per log she kept, each pointing at its own table, and none for a log she never kept or one it does not know', () => {
    const facts = recordingDaysFacts(summary, all);
    expect(facts.map((fact) => [fact.kind, fact.ref.table])).toEqual([['RECORDING_DAYS_SLEEP', 'SleepEntry'], ['RECORDING_DAYS_CHECK_INS', 'WellbeingCheckIn']]);
  });

  it('gives a sleep length only as she wrote it, and states undated entries and a short read', () => {
    const [sleep, checkIns] = recordingDaysFacts(summary, all);
    expect(sleep!.text).toContain('20 days, 21 entries');
    expect(sleep!.text).toContain('before (2026-10-23 to 2026-11-21): 15 days');
    expect(sleep!.text).toContain('averaged 7 hours, as she wrote them');
    expect(checkIns!.text).toContain('2 entries have no known date');
    expect(checkIns!.text).toContain('Only her most recent entries could be read');
    for (const fact of [sleep!, checkIns!]) expect(fact.text.replace(/a day with nothing recorded is not a missed day/, '')).not.toMatch(BANNED);
  });
});

describe('the goal progress facts (H5 E3)', () => {
  const goals = {
    period: { days: 30 },
    goals: [
      { goalId: 'g1', goalKey: 'STAY_ACTIVE', setOn: '2026-11-02', revision: 3, records: { about: 'activity', recordedInPeriod: 5 } },
      { goalId: 'g2', goalKey: 'UNDERSTAND_MY_CYCLE', setOn: '2026-11-03', revision: 1, records: { about: 'cycles', recordedInPeriod: 1 } },
      { goalId: 'g3', goalKey: 'PREPARE_FOR_APPOINTMENTS', setOn: '2026-11-04', revision: 1, records: { about: 'appointments', recordedInPeriod: 2 } },
      { goalId: 'g4', goalKey: 'PLAN_PREGNANCY', setOn: '2026-11-05', revision: 1, records: null },
      { goalId: 'g5', goalKey: 'MEDICATION_ROUTINE', setOn: '2026-11-06', revision: 1, records: { about: 'medicineDoses', recordedInPeriod: 0 } },
    ],
  } as const;

  it('counts only goals whose records are in use, and carries the category of the records counted, pointing at the goal itself', () => {
    const facts = goalProgressFacts(goals, ['PROFILE', 'LIFESTYLE', 'REPRODUCTIVE', 'MEDICATIONS']);
    expect(facts.map((fact) => [fact.category, fact.ref.id])).toEqual([['LIFESTYLE', 'g1'], ['REPRODUCTIVE', 'g2'], ['MEDICATIONS', 'g5']]);
    expect(facts[0]!.ref).toEqual({ table: 'HealthGoal', id: 'g1', revision: 3 });
    expect(facts[0]!.text).toContain('she added 5 activity entries that relate to it');
    expect(facts[1]!.text).toContain('she added 1 cycle record that relates to it');
    expect(facts[2]!.text).toContain('she added 0 medicine doses');
  });

  it('makes nothing for a kind she has not allowed, and nothing at all without her profile', () => {
    expect(goalProgressFacts(goals, ['PROFILE', 'LIFESTYLE']).map((fact) => fact.ref.id)).toEqual(['g1']);
    expect(goalProgressFacts(goals, ['LIFESTYLE', 'REPRODUCTIVE', 'MEDICATIONS'])).toEqual([]);
    expect(goalProgressFacts(goals, ['PROFILE'])).toEqual([]);
  });
  it('ranks a goal with what describes her, so a long list of findings never crowds it out of a request (found when the intelligence service was reachable)', () => {
    const facts = goalProgressFacts(goals, ['PROFILE', 'LIFESTYLE', 'REPRODUCTIVE', 'MEDICATIONS']);
    expect(facts.length).toBeGreaterThan(0);
    for (const fact of facts) expect(fact).toMatchObject({ rank: 0, when: null });
  });


  it('never reads visits, never counts her own goal or the goal to plan a pregnancy, and judges nothing', () => {
    const facts = goalProgressFacts(goals, ['PROFILE', 'LIFESTYLE', 'REPRODUCTIVE', 'MEDICATIONS', 'CONDITIONS', 'LABS_AND_DOCUMENTS']);
    expect(facts.map((fact) => fact.ref.id)).not.toContain('g3');
    expect(facts.map((fact) => fact.ref.id)).not.toContain('g4');
    expect(GOAL_COUNT_CATEGORY.appointments).toBeNull();
    for (const fact of facts) {
      expect(fact.text).toContain('a quiet month is not a failure');
      expect(fact.text.replace(/a quiet month is not a failure/, '')).not.toMatch(BANNED);
    }
  });
});
