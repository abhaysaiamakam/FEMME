import { describe, expect, it } from 'vitest';

import { orderCards, showsCycle, showsPregnancy, type Card } from '../today-cards.js';

const cards = (...keys: Card['key'][]): Card[] => keys.map((key) => ({ key, data: {} }));
const keys = (list: Card[]) => list.map((card) => card.key);

describe('what may be on her Today view', () => {
  it('never puts a cycle or a period in front of a woman who is pregnant, lost a pregnancy, gave birth or reached menopause', () => {
    for (const stage of ['PREGNANT', 'PREGNANCY_ENDED', 'POSTPARTUM', 'MENOPAUSE']) expect(showsCycle(stage, ['cycle-tracking'], false), stage).toBe(false);
    expect(showsCycle('TRACKING', ['cycle-tracking'], true)).toBe(false);
    expect(showsCycle('TRACKING', ['cycle-tracking'], false)).toBe(true);
    expect(showsCycle('TRACKING', ['migraine'], false)).toBe(false);
  });
  it('never shows a pregnancy after it ended', () => {
    expect(showsPregnancy('PREGNANT', true)).toBe(true);
    expect(showsPregnancy('PREGNANCY_ENDED', true)).toBe(false);
    expect(showsPregnancy('UNSET', false)).toBe(false);
  });
  it('puts what is timely first, then follows the order of her own home screen', () => {
    const all = cards('to-review', 'cycle', 'coming-up', 'noticed');
    expect(keys(orderCards(all, ['today', 'cycle', 'documents']))).toEqual(['noticed', 'coming-up', 'cycle', 'to-review']);
    expect(keys(orderCards(all, ['today', 'documents', 'cycle']))).toEqual(['noticed', 'coming-up', 'to-review', 'cycle']);
  });
});
