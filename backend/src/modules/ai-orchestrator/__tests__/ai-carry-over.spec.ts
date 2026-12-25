import { describe, expect, it } from 'vitest';

import { CARRY_BACK, FOLLOW_UP_WORDS, carryOver, identifyNeeds } from '../ai-question.js';

const names = { conditions: ['PCOS'], medications: ['Metformin'] };
const next = (question: string, earlier: string[]) => carryOver(identifyNeeds(question, names), question, earlier, names);

describe('a short follow-up leans on what she asked before (M13.4 D10, AI-040, AC7)', () => {
  it('takes the topic, subjects and intent of her earlier question when the new one names none', () => {
    const out = next('And last month?', ['What did my Metformin do to my PCOS?']);
    expect(out.carried).toBe(true);
    expect(out.overview).toBe(false);
    expect(out.categories).toEqual(expect.arrayContaining(['CONDITIONS', 'MEDICATIONS']));
    expect(out.subjects.map((subject) => subject.label).sort()).toEqual(['Metformin', 'PCOS']);
    expect(out.timeScope).toEqual({ days: 30 });
  });

  it('uses the period of the new question, or the earlier one when the new names none', () => {
    expect(next('What about the last three months?', ['Tell me about my thyroid results over the last year']).timeScope).toEqual({ days: 90 });
    expect(next('And the doctor?', ['Tell me about my thyroid results over the last year']).timeScope).toEqual({ days: 365 });
  });

  it('keeps a new intent, and takes the earlier one only when the new has none', () => {
    expect(next('Why?', ['Tell me about my migraines']).intent).toBe('FIND_PATTERN');
    expect(next('Anything else?', ['Summarise my PCOS history']).intent).toBe('SUMMARISE_HISTORY');
  });

  it('never changes a question that names a topic of its own', () => {
    const own = identifyNeeds('What is my weight?', names);
    expect(carryOver(own, 'What is my weight?', ['Tell me about my PCOS'], names)).toBe(own);
    expect(own.carried).toBeUndefined();
  });

  it('does not lean on a long question, or on an earlier one that named nothing, and looks back only a few questions', () => {
    const long = 'And ' + 'could you also tell me about this other thing '.repeat(4);
    expect(long.trim().split(/\s+/).length).toBeGreaterThan(FOLLOW_UP_WORDS);
    expect(next(long, ['Tell me about my PCOS']).carried).toBeUndefined();
    expect(next('And then?', ['hello', 'ok']).carried).toBeUndefined();
    expect(next('And then?', ['Tell me about my PCOS', ...Array.from({ length: CARRY_BACK }, () => 'hmm')]).carried).toBeUndefined();
    expect(next('And then?', ['Tell me about my PCOS', 'hmm', 'ok']).carried).toBe(true);
  });

  it('skips a vague question in between and finds the last one that named a topic', () => {
    expect(next('And before that?', ['What medicines do I take?', 'and?', 'ok']).categories).toContain('MEDICATIONS');
  });

  it('leaves withheld topics of the new question alone and never carries one forward', () => {
    expect(next('And my journal?', ['Tell me about my PCOS']).withheld).toEqual(['JOURNAL']);
    expect(next('And then?', ['How is my sleep affecting my migraines?']).withheld).toEqual([]);
  });
});
