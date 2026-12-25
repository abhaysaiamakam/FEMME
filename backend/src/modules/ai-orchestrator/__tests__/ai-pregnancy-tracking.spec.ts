import { describe, expect, it } from 'vitest';

import { pregnancyTrackingFacts } from '../ai-platform-journey.js';
import { identifyNeeds } from '../ai-question.js';

const input = {
  movements: [{ id: 'm1', startedAt: new Date('2026-05-03T10:00:00Z'), movements: 7, worried: true, note: 'SECRET NOTE' }],
  contractions: { data: [{ id: 'c1', startedAt: new Date('2026-05-03T11:00:00Z') }], summary: { count: 1, averageIntervalSeconds: null, averageDurationSeconds: 50, windowHours: 12 }, patternReachesLimit: false },
  plan: [
    { id: 'p1', kind: 'CHECKLIST', text: 'Toiletries', done: false },
    { id: 'p2', kind: 'CHECKLIST', text: 'MY OWN PRIVATE LINE', done: false },
    { id: 'p3', kind: 'BIRTH_PLAN', text: 'PRIVATE WISH', done: true },
  ],
  standardLines: new Set(['Toiletries']),
  feeds: [{ id: 'f1', kind: 'FORMULA', day: '2026-05-03', startTime: '09:00', durationMinutes: null, amount: 60, amountUnit: 'ML', concern: false, note: 'SECRET NOTE' }],
  today: '2026-05-03',
};

describe('what FEMME AI is told about her counting tools, lists and feeds', () => {
  const facts = pregnancyTrackingFacts(input);
  const text = facts.map((fact) => fact.text).join('\n');

  it('gives counts, times and standard list lines, all under their own category', () => {
    expect(facts.map((fact) => fact.kind)).toEqual(['MOVEMENT_COUNTS', 'CONTRACTION_TIMES', 'CHECKLIST_PROGRESS', 'BIRTH_PLAN_PROGRESS', 'FEEDING_LOG']);
    expect(facts.every((fact) => fact.category === 'PREGNANCY_TRACKING')).toBe(true);
    expect(text).toContain('Toiletries');
    expect(text).toContain('1 feed: 60 ml of formula');
  });

  it('never carries her notes or her own lines, and never judges a count or a feed', () => {
    expect(text).not.toMatch(/SECRET|PRIVATE/);
    expect(text).not.toMatch(/\bnormal\b|\bfine\b|\bsafe\b|too little|too few|too much|healthy/i);
  });

  it('says nothing when she recorded nothing', () => {
    expect(pregnancyTrackingFacts({ movements: [], contractions: null, plan: [], standardLines: new Set(), feeds: [], today: '2026-05-03' })).toEqual([]);
  });

  it('routes her questions about these to the new category', () => {
    for (const question of ['how many feeds today', 'what is left in my hospital bag', 'how far apart are my contractions', 'how many kicks did I count']) expect(identifyNeeds(question).categories, question).toContain('PREGNANCY_TRACKING');
  });
});
