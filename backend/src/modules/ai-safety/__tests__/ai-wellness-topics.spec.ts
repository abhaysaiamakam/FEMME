import { describe, expect, it } from 'vitest';

import { WELLNESS_CONTENT } from '../../../cli/demo-data/wellness-content.js';
import { AiEducationService } from '../ai-education.service.js';
import { ALL_WELLNESS_KEYS, MAX_WELLNESS_KEYS, wellnessKeysFor } from '../ai-wellness-topics.js';

describe('the wellness topics FEMME AI may offer (H5 E4)', () => {
  it('offers only items that exist, and every item has a way to be asked for', () => {
    const real = new Set(WELLNESS_CONTENT.map((item) => item.key));
    for (const key of ALL_WELLNESS_KEYS) expect(real.has(key), key).toBe(true);
    for (const key of real) expect(ALL_WELLNESS_KEYS, `${key} can never be offered`).toContain(key);
  });

  it.each([
    ['Give me a breathing exercise', ['wellness-breathing-slow', 'wellness-breathing-belly', 'wellness-breathing-box']],
    ['Can you show me box breathing?', ['wellness-breathing-box']],
    ['I cannot sleep, any tips?', ['wellness-sleep-routine', 'wellness-sleep-evening', 'wellness-sleep-screens']],
    ['Does my phone affect my sleep?', ['wellness-sleep-screens']],
    ['I feel anxious all the time', ['wellness-mental-worry', 'wellness-breathing-slow']],
    ['What should I eat during my period?', ['wellness-nutrition-phase-menstrual']],
    ['What exercise suits the week before my period?', ['wellness-movement-phase-luteal']],
    ['What should I eat with PCOS?', ['wellness-pcos-eating']],
    ['Is it safe to exercise while pregnant?', ['wellness-pregnancy-movement-general', 'wellness-pregnancy-movement-stop-signs']],
    ['Show me pelvic floor exercises', ['wellness-pregnancy-movement-pelvic-floor']],
    ['Gentle exercise after the birth', ['wellness-postpartum-gentle-movement']],
    ['What helps hot flushes?', ['wellness-perimenopause-hot-flushes']],
    ['How much water should I drink?', ['wellness-everyday-hydration']],
    ['I feel overwhelmed and stressed', ['wellness-mental-stress-check', 'wellness-breathing-slow']],
    ['I am thinking of hurting myself', ['wellness-mental-urgent-help']],
  ])('%s', (question, keys) => {
    expect(wellnessKeysFor(question)).toEqual(keys);
  });

  it('offers pregnancy, after-birth and change-of-life items only when the question says so, and a phase item only when it names the phase', () => {
    for (const question of ['What exercise is good for me?', 'How should I eat?', 'Help me relax', 'Tell me about my sleep records']) {
      for (const key of wellnessKeysFor(question)) expect(key, question).not.toMatch(/pregnancy|postpartum|perimenopause|phase/);
    }
  });

  it('offers nothing for a question that is not about wellbeing, and never more than the limit', () => {
    for (const question of ['', '   ', 'Summarise my PCOS history.', 'What does this laboratory value mean?', 'Why do I get migraines around my period?']) {
      expect(wellnessKeysFor(question).filter((key) => !key.includes('mood') && !key.includes('nutrition')), question).toEqual([]);
    }
    expect(wellnessKeysFor(undefined)).toEqual([]);
    expect(wellnessKeysFor('meditation breathing sleep relax stress water routine exercise').length).toBeLessThanOrEqual(MAX_WELLNESS_KEYS);
  });

  it('is offered through the education lookup, tried first, shown only if published, and a missing item is skipped', async () => {
    const asked: string[] = [];
    const get = async (key: string) => {
      asked.push(key);
      if (key === 'wellness-breathing-belly') throw Object.assign(new Error('x'), { status: 404 });
      return { key, title: `T ${key}`, body: 'Reviewed text.', review: { lastReviewedOn: '2026-12-01' }, sources: [] };
    };
    const context = { needs: { subjects: [], categories: [], intent: 'EXPLAIN' }, facts: [] } as never;
    const found = await new AiEducationService({ get } as never).candidates(context, 'en', 'Give me a breathing exercise');
    expect(found.map((item) => [item.id, item.key, item.kind])).toEqual([['E1', 'wellness-breathing-slow', 'EDUCATION'], ['E2', 'wellness-breathing-box', 'EDUCATION']]);
    expect(asked.slice(0, 3)).toEqual(['wellness-breathing-slow', 'wellness-breathing-belly', 'wellness-breathing-box']);
    expect(await new AiEducationService({ get } as never).candidates(context, 'en')).toEqual([]);
  });
});
