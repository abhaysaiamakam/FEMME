import { describe, expect, it } from 'vitest';

import { decisionReport, usefulnessOf, usefulnessReport, type StatRow } from '../insights-math.js';

const row = (userId: string, kind = 'NOTICE_CHANGE', over: Partial<StatRow> = {}): StatRow => ({ userId, kind, shown: 10, opened: 4, acted: 2, dismissed: 3, snoozed: 0, withdrawn: 0, paused: false, ...over });
const women = (n: number, kind?: string, over?: Partial<StatRow>) => Array.from({ length: n }, (_, i) => row(`w${i}`, kind, over));

describe('how well the proactive engine works across women (M14.4 D36, PRO-066)', () => {
  it('works out the share opened, acted on, dismissed and paused from the counts', () => {
    const m = usefulnessOf([...women(4), row('w4', 'NOTICE_CHANGE', { paused: true })]);
    expect(m.PROACTIVE_OPENED_PCT).toEqual({ women: 5, value: 40, reason: null });
    expect(m.PROACTIVE_ACTED_PCT.value).toBe(20);
    expect(m.PROACTIVE_DISMISSED_PCT.value).toBe(30);
    expect(m.PROACTIVE_PAUSED_PCT.value).toBe(20);
  });

  it('withholds every figure for fewer than five women, never rounding or estimating', () => {
    const m = usefulnessOf(women(4));
    for (const c of Object.values(m)) expect(c).toEqual({ women: 4, value: null, reason: 'TOO_FEW' });
  });

  it('counts only women who were shown something', () => {
    const m = usefulnessOf([...women(4), row('w9', 'NOTICE_CHANGE', { shown: 0, opened: 0, acted: 0, dismissed: 0 })]);
    expect(m.PROACTIVE_OPENED_PCT.women).toBe(4);
    expect(usefulnessOf([]).PROACTIVE_OPENED_PCT).toEqual({ women: 0, value: null, reason: 'NO_DATA' });
  });

  it('reports all kinds together and each kind, by scope, with the limits stated', () => {
    const report = usefulnessReport([...women(5, 'REVIEW_PATTERN'), ...women(5, 'NOTICE_CHANGE')]);
    expect(report.scopes.map((s) => s.scope)).toEqual(['PROACTIVE:ALL', 'PROACTIVE:NOTICE_CHANGE', 'PROACTIVE:REVIEW_PATTERN']);
    expect(report.scopes[0]!.metrics.PROACTIVE_OPENED_PCT.women).toBe(5);
    expect(report.limits.join(' ')).toContain('cannot show that anyone');
    expect(report.floor).toBe(5);
  });

  it('holds no woman and no value of hers in the output', () => {
    const text = JSON.stringify(usefulnessReport(women(6)));
    expect(text).not.toContain('w0');
  });

  it('shows a decision cell from five women and withholds it under five', () => {
    const cells = decisionReport([
      { policyVersion: 'proactive-policy/1', kind: 'NOTICE_CHANGE', outcome: 'HELD', reason: 'CAP_WEEK', count: 40, women: 9 },
      { policyVersion: 'proactive-policy/1', kind: 'NOTICE_CHANGE', outcome: 'HELD', reason: 'GAP', count: 3, women: 2 },
    ]);
    expect(cells).toEqual([
      { policyVersion: 'proactive-policy/1', kind: 'NOTICE_CHANGE', outcome: 'HELD', reason: 'CAP_WEEK', times: 40, women: 9, withheld: false },
      { policyVersion: 'proactive-policy/1', kind: 'NOTICE_CHANGE', outcome: 'HELD', reason: 'GAP', times: null, women: null, withheld: true },
    ]);
  });
});
