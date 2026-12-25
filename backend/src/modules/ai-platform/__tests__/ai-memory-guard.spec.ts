import { describe, expect, it } from 'vitest';

import { AI_CATEGORY_CATALOGUE, DEFAULT_AI_CATEGORIES } from '../ai-categories.js';
import { memoryProblem } from '../ai-memory-guard.js';

describe('what FEMME AI may remember (M13.1, D4, AC5)', () => {
  it.each([
    'Keep your answers short and kind',
    'Please call me Asha',
    'I prefer Hindi when we talk about food',
    'Explain things in simple words',
    'Remind me gently, not in the morning',
    'My mother lives with me and I like to hear about walks',
  ])('may remember: %s', (text) => {
    expect(memoryProblem(text)).toBeNull();
  });

  it.each([
    ['I take 500 mg of metformin', 'HEALTH_VALUE'],
    ['my blood pressure is 140/90', 'HEALTH_VALUE'],
    ['I weigh 62 kg', 'HEALTH_VALUE'],
    ['my cycle is 35 days', 'HEALTH_VALUE'],
    ['I have PCOS', 'HEALTH_TERM'],
    ['I get migraines before my period', 'HEALTH_TERM'],
    ['I am pregnant', 'HEALTH_TERM'],
    ['my TSH was high', 'HEALTH_TERM'],
    ['I have cramps and bleeding', 'HEALTH_TERM'],
    ['I am allergic to penicillin', 'HEALTH_TERM'],
    ['I am on the pill', 'HEALTH_TERM'],
    ['I had surgery last year', 'HEALTH_TERM'],
  ])('refuses health details: %s', (text, why) => {
    expect(memoryProblem(text)).toBe(why);
  });

  it('is case-insensitive and sees through spacing of a unit', () => {
    expect(memoryProblem('MY MIGRAINE IS BACK')).not.toBeNull();
    expect(memoryProblem('took 20 MG')).toBe('HEALTH_VALUE');
  });
});

describe('the kinds of her records FEMME AI may be given (D8, amended in M13.2)', () => {
  it('lists twelve kinds: eleven FEMME AI can use (the values read from her reports, wellness and phone patterns off unless she turns them on), one withheld, the journal off unless she chooses it, and never photographs or voice', () => {
    expect(AI_CATEGORY_CATALOGUE.map((entry) => entry.category).sort()).toEqual(['BEHAVIOUR', 'CONDITIONS', 'DOCUMENT_EXTRACTS', 'JOURNAL', 'LABS_AND_DOCUMENTS', 'LIFESTYLE', 'MEASUREMENTS', 'MEDICATIONS', 'PREGNANCY', 'PREGNANCY_TRACKING', 'PROFILE', 'REPRODUCTIVE']);
    expect(AI_CATEGORY_CATALOGUE.filter((entry) => !entry.available).map((entry) => entry.category).sort()).toEqual(['JOURNAL']);
    expect(DEFAULT_AI_CATEGORIES).not.toContain('LIFESTYLE'); // M14.5 D5: wellness is off unless she turns it on
    expect(DEFAULT_AI_CATEGORIES).not.toContain('BEHAVIOUR'); // M17.2: off unless she turns it on
    expect(DEFAULT_AI_CATEGORIES).not.toContain('PREGNANCY_TRACKING'); // off unless she turns it on
    expect(DEFAULT_AI_CATEGORIES).not.toContain('JOURNAL');
    expect(DEFAULT_AI_CATEGORIES).not.toContain('DOCUMENT_EXTRACTS'); // M13.4 D19: off unless she turns it on
    expect(DEFAULT_AI_CATEGORIES).toHaveLength(7);
    for (const entry of AI_CATEGORY_CATALOGUE) expect(`${entry.title} ${entry.description}`.toLowerCase(), entry.category).not.toMatch(/voice|photograph.*(use|available)/);
    expect(AI_CATEGORY_CATALOGUE.find((entry) => entry.category === 'PREGNANCY')!.description).toContain('never photographs');
  });

  it('says plainly that a withheld kind is not available, so she is promised nothing the system will not do', () => {
    for (const entry of AI_CATEGORY_CATALOGUE.filter((e) => !e.available)) expect(entry.description.toLowerCase(), entry.category).toMatch(/not yet available|reserved for later/);
  });
});
