import { describe, expect, it } from 'vitest';

import { learn, shareByWindow, LEARNING, type LearningInput } from '../learning-math.js';

const NOW = new Date('2027-03-10T05:00:00.000Z');
const DAY = 86_400_000;
const hours = (at: Record<number, number>) => Array.from({ length: 24 }, (_, h) => at[h] ?? 0);
const base = (over: Partial<LearningInput> = {}): LearningInput => ({
  stats: [{ openHours: hours({ 19: 6, 20: 4 }), createdAt: new Date(NOW.getTime() - 20 * DAY) }],
  currentWindow: 'MORNING', windowIsExplicit: false, autoAllowed: true, now: NOW, lastAutoChangeAt: null, lastHerNoAt: null, ...over,
});

describe('learning from when she reads (M14.4 D28, PRO-060)', () => {
  it('moves the window to where most opens are, with enough days, opens and margin', () => {
    expect(learn(base())).toEqual({ change: { key: 'proactive.window', value: 'EVENING', evidenceDays: 20, evidenceShare: 1 } });
  });

  it('counts opens by window and ignores hours outside every window', () => {
    const { shares, opens } = shareByWindow([{ openHours: hours({ 10: 2, 14: 1, 19: 1, 3: 4 }), createdAt: NOW }]);
    expect(opens).toBe(8);
    expect(shares).toEqual({ MORNING: 0.25, AFTERNOON: 0.125, EVENING: 0.125 });
  });

  it('adds the counts of every kind', () => {
    const stats = [{ openHours: hours({ 19: 4 }), createdAt: NOW }, { openHours: hours({ 19: 4, 20: 2 }), createdAt: NOW }];
    expect(shareByWindow(stats).opens).toBe(10);
  });

  it.each([
    ['she did not choose automatic adaptation, or did not consent, or paused', { autoAllowed: false }, 'NOT_AUTO'],
    ['she chose the window herself', { windowIsExplicit: true }, 'EXPLICIT_CHOICE'],
    ['she said no to it in the last 30 days', { lastHerNoAt: new Date(NOW.getTime() - 29 * DAY) }, 'QUIET_PERIOD'],
    ['anything was changed by the engine in the last 14 days', { lastAutoChangeAt: new Date(NOW.getTime() - 13 * DAY) }, 'PERIOD_LIMIT'],
    ['the engine has watched for fewer than 14 days', { stats: [{ openHours: hours({ 19: 10 }), createdAt: new Date(NOW.getTime() - 13 * DAY) }] }, 'TOO_LITTLE_EVIDENCE'],
    [`fewer than ${LEARNING.minOpens} opens`, { stats: [{ openHours: hours({ 19: 7 }), createdAt: new Date(NOW.getTime() - 20 * DAY) }] }, 'TOO_LITTLE_EVIDENCE'],
    ['the best window is the one she already has', { currentWindow: 'EVENING' as const }, 'NOTHING_TO_LEARN'],
    ['the margin over her current window is too small', { stats: [{ openHours: hours({ 10: 5, 19: 5 }), createdAt: new Date(NOW.getTime() - 20 * DAY) }] }, 'NO_MARGIN'],
    ['two windows tie', { stats: [{ openHours: hours({ 14: 5, 19: 5 }), createdAt: new Date(NOW.getTime() - 20 * DAY) }] }, 'NO_MARGIN'],
  ] as const)('changes nothing when %s', (_, over, reason) => {
    expect(learn(base(over as Partial<LearningInput>))).toEqual({ change: null, reason });
  });

  it('applies again once the quiet period and the period limit have passed', () => {
    expect(learn(base({ lastHerNoAt: new Date(NOW.getTime() - 31 * DAY), lastAutoChangeAt: new Date(NOW.getTime() - 15 * DAY) })).change).not.toBeNull();
  });

  it('is deterministic, and only ever proposes the window key', () => {
    const a = learn(base()); const b = learn(base());
    expect(a).toEqual(b);
    expect((a as { change: { key: string } }).change.key).toBe('proactive.window');
  });

  it('never reads anything about her health: the input holds opens by hour and dates only', () => {
    expect(Object.keys(base())).toEqual(['stats', 'currentWindow', 'windowIsExplicit', 'autoAllowed', 'now', 'lastAutoChangeAt', 'lastHerNoAt']);
    expect(Object.keys(base().stats[0]!)).toEqual(['openHours', 'createdAt']);
  });
});
