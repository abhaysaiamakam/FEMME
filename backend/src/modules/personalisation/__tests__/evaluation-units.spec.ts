import { describe, expect, it } from 'vitest';

import { HOW_OF_KIND, placedOf, placedSharePct } from '../../experience/outcome-math.js';
import { cell, FLOOR, metricsOf, recommend, RECOMMENDATION_LIMITS, type FeedbackRow, type OutcomeRow } from '../evaluation-math.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const NOW = day('2027-03-01');
let n = 0;
const row = (userId: string, how: string, over: Partial<OutcomeRow> = {}): OutcomeRow => ({ userId, changeId: `c${(n += 1)}`, key: 'quickActions', how, appliedOn: day('2027-01-01'), shareBeforePct: null, shareAfterPct: null, revertedOn: null, ...over });
const women = (count: number, make: (id: string, i: number) => OutcomeRow): OutcomeRow[] => Array.from({ length: count }, (_, i) => make(`w${i}`, i));
const verdict = (o: OutcomeRow, v: FeedbackRow['verdict']): FeedbackRow => ({ userId: o.userId, changeId: o.changeId, key: o.key, verdict: v });

describe('the floor (M14.3 D4)', () => {
  it('withholds a figure for fewer than five women, and shows it at five', () => {
    expect(cell(FLOOR - 1, 40)).toEqual({ women: 4, value: null, reason: 'TOO_FEW' });
    expect(cell(FLOOR, 40)).toEqual({ women: 5, value: 40, reason: null });
    expect(cell(0, null)).toEqual({ women: 0, value: null, reason: 'NO_DATA' });
    expect(cell(7, null).reason).toBe('NO_DATA');
  });

  it('counts women, not changes, against the floor', () => {
    // one woman with ten changes is one woman: nothing shown
    const rows = Array.from({ length: 10 }, () => row('same', 'AUTO_APPLIED'));
    expect(metricsOf(rows, [], NOW).AUTO_APPLIED).toEqual({ women: 1, value: null, reason: 'TOO_FEW' });
    const five = women(5, (id) => row(id, 'AUTO_APPLIED'));
    expect(metricsOf(five, [], NOW).AUTO_APPLIED).toEqual({ women: 5, value: 5, reason: null });
  });
});

describe('the metrics (M14.3 D3)', () => {
  it('counts how changes came about', () => {
    const rows = [...women(5, (id) => row(id, 'AUTO_APPLIED')), ...women(6, (id) => row(id, 'ACCEPTED')), ...women(5, (id) => row(id, 'REJECTED')), ...women(5, (id) => row(id, 'SET_BY_HER'))];
    const m = metricsOf(rows, [], NOW);
    expect([m.AUTO_APPLIED.value, m.ACCEPTED.value, m.REJECTED.value, m.SET_BY_HER.value]).toEqual([5, 6, 5, 5]);
  });

  it('measures reverts within 7 and 30 days, only for automatic and accepted changes', () => {
    const rows = [
      ...women(5, (id) => row(id, 'AUTO_APPLIED', { revertedOn: day('2027-01-08') })), // exactly 7 days
      ...women(5, (id, i) => row(`b${i}`, 'AUTO_APPLIED', { revertedOn: day('2027-01-09') })), // 8 days
      ...women(5, (id, i) => row(`c${i}`, 'SET_BY_HER', { revertedOn: day('2027-01-02') })), // hers: not counted
    ];
    const m = metricsOf(rows, [], NOW);
    expect(m.REVERTED_7D.value).toBe(5);
    expect(m.REVERTED_30D.value).toBe(10);
  });

  it('counts a change as kept 30 days only when it is old enough and was not undone inside them', () => {
    const old = women(5, (id) => row(id, 'AUTO_APPLIED'));
    const undone = women(5, (id, i) => row(`u${i}`, 'AUTO_APPLIED', { revertedOn: day('2027-01-20') }));
    const fresh = women(5, (id, i) => row(`f${i}`, 'AUTO_APPLIED', { appliedOn: day('2027-02-25') })); // 4 days old: not judged yet
    const m = metricsOf([...old, ...undone, ...fresh], [], NOW);
    expect(m.KEPT_30D).toEqual({ women: 10, value: 5, reason: null });
    // a change undone on day 31 was kept 30 days
    const late = women(5, (id) => row(id, 'AUTO_APPLIED', { revertedOn: day('2027-02-01') }));
    expect(metricsOf(late, [], NOW).KEPT_30D.value).toBe(5);
  });

  it('reports the helpful rate from her answers, whole percent', () => {
    const rows = women(6, (id) => row(id, 'AUTO_APPLIED'));
    const answers = rows.map((o, i) => verdict(o, i < 4 ? 'HELPFUL' : 'NOT_HELPFUL'));
    expect(metricsOf(rows, answers, NOW).HELPFUL_PCT).toEqual({ women: 6, value: 67, reason: null });
    expect(metricsOf(rows, [], NOW).HELPFUL_PCT.reason).toBe('NO_DATA');
  });

  it('reports ease as the mean change in share of use on what was placed first', () => {
    const rows = women(5, (id, i) => row(id, 'AUTO_APPLIED', { shareBeforePct: 20, shareAfterPct: 40 + i * 10 })); // +20,+30,+40,+50,+60
    expect(metricsOf(rows, [], NOW).EASE_POINTS.value).toBe(40);
    // a change with no measured share is left out, not counted as zero
    expect(metricsOf(women(5, (id) => row(id, 'AUTO_APPLIED')), [], NOW).EASE_POINTS.reason).toBe('NO_DATA');
  });

  it('reports how long a layout stood, and the preferred-input share', () => {
    const layouts = women(5, (id, i) => row(id, 'SET_BY_HER', { key: 'dashboard.layout', revertedOn: i === 0 ? day('2027-01-11') : null }));
    // one stood 10 days; four stood from 2027-01-01 to 2027-03-01 = 59 days: mean 49
    expect(metricsOf(layouts, [], NOW).LAYOUT_RETENTION_DAYS.value).toBe(49);
    const inputs = women(5, (id) => row(id, 'ACCEPTED', { key: 'input.preferred', shareAfterPct: 60 }));
    expect(metricsOf(inputs, [], NOW).PREFERRED_INPUT_SHARE_PCT.value).toBe(60);
  });

  it('never names a woman or a preference value in its output', () => {
    const rows = women(6, (id) => row(id, 'AUTO_APPLIED', { shareBeforePct: 10, shareAfterPct: 30 }));
    const text = JSON.stringify(metricsOf(rows, rows.map((o) => verdict(o, 'HELPFUL')), NOW));
    for (const r of rows) expect(text).not.toContain(r.userId);
    expect(text).not.toContain('changeId');
  });
});

describe('the recommendations (M14.3 D6)', () => {
  it('holds the approved draft limits', () => {
    expect(RECOMMENDATION_LIMITS).toEqual({ revertRaisePct: 20, revertLowerPct: 5, helpfulLowerPct: 70, notHelpfulRaisePct: 30, repeatNoRaisePct: 25 });
    expect(FLOOR).toBe(5);
  });

  it('judges the margin against the literal 20 percent', () => {
    const build = (undone: number) => [...women(undone, (id) => row(id, 'AUTO_APPLIED', { revertedOn: day('2027-01-03') })), ...women(100 - undone, (id, i) => row(`k${i}`, 'AUTO_APPLIED'))];
    expect(recommend(build(21), [], { margin: 0.15, minDays: 14, quietDays: 30 }).find((r) => r.threshold === 'margin')?.advice).toBe('RAISE');
    expect(recommend(build(20), [], { margin: 0.15, minDays: 14, quietDays: 30 }).find((r) => r.threshold === 'margin')?.advice).toBe('KEEP');
  });

  const current = { margin: 0.15, minDays: 14, quietDays: 30 };
  const find = (list: ReturnType<typeof recommend>, t: string) => list.find((r) => r.threshold === t)!;

  it('says "insufficient data" under five women, and never guesses', () => {
    const rows = women(4, (id) => row(id, 'AUTO_APPLIED', { revertedOn: day('2027-01-02') }));
    for (const r of recommend(rows, [], current)) expect(r).toMatchObject({ advice: 'INSUFFICIENT_DATA', observed: null, status: 'ADVISORY_NOTHING_CHANGED' });
  });

  it('recommends raising the margin only above the revert limit', () => {
    const limit = RECOMMENDATION_LIMITS.revertRaisePct; // 20
    const build = (undone: number) => [...women(undone, (id) => row(id, 'AUTO_APPLIED', { revertedOn: day('2027-01-03') })), ...women(100 - undone, (id, i) => row(`k${i}`, 'AUTO_APPLIED'))];
    expect(find(recommend(build(limit + 1), [], current), 'margin').advice).toBe('RAISE');
    expect(find(recommend(build(limit), [], current), 'margin').advice).toBe('KEEP'); // exactly 20% is not above
    // a revert on day 8 is outside the 7-day window
    const slow = women(10, (id) => row(id, 'AUTO_APPLIED', { revertedOn: day('2027-01-09') }));
    expect(find(recommend(slow, [], current), 'margin').observed).toBe(0);
  });

  it('suggests a person may lower the margin only when very few were undone and most said helpful', () => {
    const rows = women(40, (id) => row(id, 'AUTO_APPLIED'));
    const helpful = rows.map((o) => verdict(o, 'HELPFUL'));
    expect(find(recommend(rows, helpful, current), 'margin').advice).toBe('MAY_LOWER');
    const mixed = rows.map((o, i) => verdict(o, i % 2 ? 'HELPFUL' : 'NOT_HELPFUL'));
    expect(find(recommend(rows, mixed, current), 'margin').advice).toBe('KEEP');
  });

  it('recommends more evidence days when many say not helpful', () => {
    const rows = women(10, (id) => row(id, 'AUTO_APPLIED'));
    const answers = rows.map((o, i) => verdict(o, i < 4 ? 'NOT_HELPFUL' : 'HELPFUL')); // 40%
    expect(find(recommend(rows, answers, current), 'minDays').advice).toBe('RAISE');
    const calm = rows.map((o, i) => verdict(o, i < 3 ? 'NOT_HELPFUL' : 'HELPFUL')); // 30%: not above
    expect(find(recommend(rows, calm, current), 'minDays').advice).toBe('KEEP');
  });

  it('recommends a longer quiet period when women say no again soon after', () => {
    const again = Array.from({ length: 8 }, (_, i) => [row(`w${i}`, 'REJECTED', { appliedOn: day('2027-01-01') }), row(`w${i}`, 'REVERTED', { appliedOn: day(i < 4 ? '2027-01-20' : '2027-03-01') })]).flat();
    // 8 women said no; 4 said no again within 30 days = 50%
    expect(find(recommend(again, [], current), 'quietDays')).toMatchObject({ advice: 'RAISE', observed: 50 });
  });
});

describe('what a change becomes (M14.3 D2)', () => {
  it('stores how it came about, never a value', () => {
    expect(Object.values(HOW_OF_KIND)).not.toContain('SUGGESTED');
    expect(HOW_OF_KIND.SET).toBe('SET_BY_HER');
    expect(HOW_OF_KIND.AUTO_APPLIED).toBe('AUTO_APPLIED');
  });

  it('measures the share of use on what was placed first', () => {
    const uses = [{ key: 'log-pain', count: 6 }, { key: 'log-mood', count: 2 }, { key: 'log-sleep', count: 2 }];
    expect(placedSharePct(uses, ['log-pain'])).toBe(60);
    expect(placedSharePct(uses, ['log-pain', 'log-mood'])).toBe(80);
    expect(placedSharePct([], ['log-pain'])).toBeNull();
    expect(placedSharePct(uses, null)).toBeNull();
  });

  it('places only as many items as the key puts first', () => {
    expect(placedOf('quickActions', ['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toHaveLength(6);
    expect(placedOf('dashboard.layout', ['a', 'b', 'c', 'd'])).toHaveLength(3);
    expect(placedOf('input.preferred', 'VOICE')).toEqual(['VOICE']);
    expect(placedOf('view.density', 'COMPACT')).toBeNull();
    expect(placedOf('quickActions', null)).toBeNull();
  });
});
