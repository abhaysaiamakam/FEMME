import { describe, expect, it } from 'vitest';

import { selectWithinBudget } from '../policy/budget.js';
import { capStatus, inWindow, localDay, localHour } from '../policy/caps.js';
import { POLICY, POLICY_VERSION } from '../policy/config.js';
import { chooseDelivery, guard } from '../policy/context-guard.js';
import { applyAction, emptyStat, isPaused } from '../policy/kind-stats.js';
import { byRank, isMeaningful, rank, type RankContext } from '../policy/ranking.js';
import { touchesSafety } from '../policy/safety-handoff.js';
import { checkSupport, type RefState } from '../policy/support.js';
import { describeChange, threadDecision, type ThreadItem } from '../policy/threads.js';
import { ago, candidate, currentFor, DAY, facts, finding, HOUR, NOW, record, ZONE } from './helpers.js';

const noRank: RankContext = { recentItems: 0, kinds: new Map() };

describe('the policy numbers (M14.4 D6, D38; draft DD-033, approved 2026-12-20)', () => {
  it('holds exactly the approved draft defaults, under one version', () => {
    expect(POLICY_VERSION).toBe('proactive-policy/1');
    expect(POLICY.caps).toEqual({ perDay: 1, perWeek: 2, gapHours: 48, perRun: 1 });
    expect(POLICY.pause).toEqual({ dismissStreak: 3, days: 30 });
    expect(POLICY.holds).toEqual({ safetyHours: 24, crisisMoodDays: 7, pregnancyEndedDays: 30 });
    expect(POLICY.window).toEqual({ startHour: 9, endHour: 12 });
    expect(POLICY.threads).toMatchObject({ maxFollowUps: 2, firstFollowUpDays: 14, secondFollowUpDays: 28, closeDaysAfterDismissals: 90 });
    expect(POLICY.thresholds).toMatchObject({ episodeOpenDays: 3, cycleOpenDays: 14, documentReviewPendingDays: 3, medicationListCheckDays: 90, lookNowPerDay: 5 });
    const w = POLICY.rank.weights;
    expect(w.strength + w.novelty + w.actionability + w.recency).toBe(100);
  });
});

describe('the support rule (D4, PRO-043, PRO-046, PRO-058)', () => {
  const f = finding('f1');
  const states = (state: RefState) => new Map([['FINDING:f1', state]]);
  it('stands only for a current finding that holds a result', () => {
    expect(checkSupport([f], 'FINDING_RESULT', states({ status: 'CURRENT', outcome: 'RESULT' }))).toEqual({ valid: true });
  });
  it.each([
    [{ status: 'STALE', outcome: 'RESULT' }, 'FINDING_STALE'],
    [{ status: 'SUPERSEDED', outcome: 'RESULT' }, 'FINDING_SUPERSEDED'],
    [{ status: 'CURRENT', outcome: 'INSUFFICIENT_DATA' }, 'FINDING_NO_RESULT'],
    [{ status: 'CURRENT' }, 'FINDING_NO_RESULT'],
    [{ status: 'DELETED', outcome: 'RESULT' }, 'RECORD_DELETED'],
  ] as const)('does not stand for %o', (state, reason) => {
    expect(checkSupport([f], 'FINDING_RESULT', states(state as RefState))).toEqual({ valid: false, reason });
  });
  it('counts anything it knows nothing about as unsupported, never as fine', () => {
    expect(checkSupport([f], 'FINDING_RESULT', new Map())).toEqual({ valid: false, reason: 'SUPPORT_UNKNOWN' });
    expect(checkSupport([], 'OPEN_RECORD', new Map())).toEqual({ valid: false, reason: 'NO_SUPPORT' });
    expect(checkSupport([record()], 'FINDING_RESULT', new Map([['RECORD:r1', { status: 'CURRENT', revision: 1 }]]))).toEqual({ valid: false, reason: 'NO_SUPPORT' });
  });
  it('withdraws when one of several references fails', () => {
    const both = [finding('f1'), record('r1', 3)];
    const ok = new Map<string, RefState>([['FINDING:f1', { status: 'CURRENT', outcome: 'RESULT' }], ['RECORD:r1', { status: 'CURRENT', revision: 3 }]]);
    expect(checkSupport(both, 'FINDING_RESULT', ok).valid).toBe(true);
    expect(checkSupport(both, 'FINDING_RESULT', new Map(ok).set('RECORD:r1', { status: 'CURRENT', revision: 4 }))).toEqual({ valid: false, reason: 'RECORD_CHANGED' });
    expect(checkSupport(both, 'FINDING_RESULT', new Map(ok).set('RECORD:r1', { status: 'DELETED' }))).toEqual({ valid: false, reason: 'RECORD_DELETED' });
    expect(checkSupport(both, 'FINDING_RESULT', new Map(ok).set('RECORD:r1', { status: 'EDITED' }))).toEqual({ valid: false, reason: 'RECORD_CHANGED' });
  });
});

describe('the ranking (D20, PRO-053)', () => {
  it('scores benefit minus cost with whole numbers and gives the reasons as codes', () => {
    const ranked = rank(candidate({ signals: { strength: 100, novelty: 100, actionability: 100, ageDays: 0 } }), noRank, POLICY);
    expect(ranked).toMatchObject({ benefit: 100, cost: 0, score: 100 });
    expect(ranked.reasons).toEqual(['STRONG_SUPPORT', 'NEW_SINCE_LAST', 'ACTIONABLE', 'RECENT']);
  });

  it('weights strength 35, novelty 25, actionability 25 and recency 15', () => {
    const s = (strength: number, novelty: number, actionability: number, ageDays: number) => rank(candidate({ signals: { strength, novelty, actionability, ageDays } }), noRank, POLICY).benefit;
    expect(s(100, 0, 0, 20)).toBe(35);
    expect(s(0, 100, 0, 20)).toBe(25);
    expect(s(0, 0, 100, 20)).toBe(25);
    expect(s(0, 0, 0, 0)).toBe(15);
    expect(s(0, 0, 0, 10)).toBe(8); // recency 50 -> 7.5 rounds to 8
  });

  it('lets recency fall 5 points a day and stop at zero', () => {
    expect(rank(candidate({ signals: { strength: 0, novelty: 0, actionability: 0, ageDays: 20 } }), noRank, POLICY).benefit).toBe(0);
    expect(rank(candidate({ signals: { strength: 0, novelty: 0, actionability: 0, ageDays: 400 } }), noRank, POLICY).benefit).toBe(0);
  });

  it('charges for recent load, up to 30', () => {
    const c = candidate();
    const at = (recentItems: number) => rank(c, { recentItems, kinds: new Map() }, POLICY).cost;
    expect([at(0), at(1), at(2), at(3), at(9)]).toEqual([0, 10, 20, 30, 30]);
  });

  it('charges for what she did with this kind, and says so', () => {
    const c = candidate();
    const kinds = new Map([['NOTICE_CHANGE' as const, { dismissStreak: 2, shown: 6, opened: 1, daysSinceOpen: 20 }]]);
    const ranked = rank(c, { recentItems: 0, kinds }, POLICY);
    expect(ranked.cost).toBe(20 + 15 + 10);
    expect(ranked.reasons).toEqual(expect.arrayContaining(['KIND_DISMISSED_LATELY', 'LOW_OPEN_RATE']));
  });

  it('never goes below 0 and calls a score under 30 not meaningful', () => {
    const weak = rank(candidate({ signals: { strength: 10, novelty: 0, actionability: 0, ageDays: 30 } }), { recentItems: 3, kinds: new Map() }, POLICY);
    expect(weak.score).toBe(0);
    expect(isMeaningful(weak, POLICY)).toBe(false);
    const edge = { ...weak, score: 30 };
    expect(isMeaningful(edge, POLICY)).toBe(true);
    expect(isMeaningful({ ...weak, score: 29 }, POLICY)).toBe(false);
  });

  it('orders by score, then by kind priority, then by key, whatever order they arrive in', () => {
    const a = rank(candidate({ kind: 'NOTICE_CHANGE', inputKey: 'a' }), noRank, POLICY);
    const b = rank(candidate({ kind: 'REVIEW_PATTERN', inputKey: 'a' }), noRank, POLICY);
    const c = rank(candidate({ kind: 'NOTICE_CHANGE', inputKey: 'b', signals: { strength: 50, novelty: 50, actionability: 50, ageDays: 5 } }), noRank, POLICY);
    expect([a, b, c].sort(byRank).map((r) => r.candidate.kind + r.candidate.dedupeKey.split('|')[2])).toEqual([a, b, c].reverse().sort(byRank).map((r) => r.candidate.kind + r.candidate.dedupeKey.split('|')[2]));
    expect([c, b, a].sort(byRank)[0]).toBe(a);
    expect(byRank(a, b)).toBeLessThan(0);
  });
});

describe('the caps (D6, PRO-044)', () => {
  const at = (iso: string) => ({ createdAt: new Date(iso) });
  it('is open with no history', () => expect(capStatus([], NOW, ZONE, POLICY)).toEqual({ open: true, reasons: [], remainingToday: 1, remainingThisWeek: 2 }));

  it('holds a second item in her own calendar day', () => {
    expect(capStatus([{ createdAt: ago(2 * HOUR) }], NOW, ZONE, POLICY).reasons).toEqual(expect.arrayContaining(['CAP_DAY', 'GAP']));
  });

  it('counts the day in her time zone, not UTC', () => {
    // 22:00 UTC on 9 March is 03:30 on 10 March in Kolkata: the same local day as NOW (10:30 on 10 March), though 7 hours earlier
    const early = [at('2027-03-09T22:00:00.000Z')];
    expect(capStatus(early, NOW, ZONE, POLICY).reasons).toContain('CAP_DAY');
    // in New York (UTC-5 before the clocks change) NOW is just after midnight, so the earlier instant is the day before
    expect(capStatus(early, NOW, 'America/New_York', POLICY).reasons).not.toContain('CAP_DAY');
  });

  it('waits 48 hours between items, to the minute', () => {
    expect(capStatus([{ createdAt: new Date(NOW.getTime() - 48 * HOUR + 60_000) }], NOW, ZONE, POLICY).reasons).toContain('GAP');
    expect(capStatus([{ createdAt: new Date(NOW.getTime() - 48 * HOUR) }], NOW, ZONE, POLICY).reasons).not.toContain('GAP');
  });

  it('allows two in any rolling 7 days, and not a third', () => {
    const two = [{ createdAt: ago(3 * DAY) }, { createdAt: ago(6 * DAY) }];
    expect(capStatus(two, NOW, ZONE, POLICY)).toMatchObject({ open: false, reasons: ['CAP_WEEK'], remainingThisWeek: 0 });
    expect(capStatus([{ createdAt: ago(3 * DAY) }, { createdAt: ago(7 * DAY + 1000) }], NOW, ZONE, POLICY).open).toBe(true);
  });

  it('counts every item in a digest as one item', () => {
    expect(capStatus([{ createdAt: ago(3 * DAY) }, { createdAt: ago(3 * DAY) }], NOW, ZONE, POLICY).reasons).toContain('CAP_WEEK');
  });

  it('keeps the day boundary right across a daylight-saving change', () => {
    // New York moved clocks forward on 14 March 2027: 06:30 UTC on the 14th is 01:30 EST; 07:30 UTC is 03:30 EDT
    expect(localDay(new Date('2027-03-14T04:59:00.000Z'), 'America/New_York')).toBe('2027-03-13');
    expect(localDay(new Date('2027-03-14T05:00:00.000Z'), 'America/New_York')).toBe('2027-03-14');
    expect(localDay(new Date('2027-03-15T03:59:00.000Z'), 'America/New_York')).toBe('2027-03-14');
    expect(localDay(new Date('2027-03-15T04:00:00.000Z'), 'America/New_York')).toBe('2027-03-15');
    expect(localHour(new Date('2027-03-14T07:30:00.000Z'), 'America/New_York')).toBe(3);
  });

  it('falls back to UTC for a zone it does not know', () => {
    expect(localDay(NOW, 'Not/AZone')).toBe('2027-03-10');
    expect(localHour(NOW, 'Not/AZone')).toBe(5);
  });
});

describe('her window (D25)', () => {
  it('is 09:00 to 12:00 in her own time, end exclusive', () => {
    expect(inWindow(new Date('2027-03-10T03:29:00.000Z'), ZONE, POLICY)).toBe(false); // 08:59
    expect(inWindow(new Date('2027-03-10T03:30:00.000Z'), ZONE, POLICY)).toBe(true); // 09:00
    expect(inWindow(new Date('2027-03-10T06:29:00.000Z'), ZONE, POLICY)).toBe(true); // 11:59
    expect(inWindow(new Date('2027-03-10T06:30:00.000Z'), ZONE, POLICY)).toBe(false); // 12:00
  });
  it('follows a window she chose, including one over midnight', () => {
    expect(inWindow(NOW, ZONE, POLICY, { startHour: 20, endHour: 7 })).toBe(false);
    expect(inWindow(new Date('2027-03-10T18:00:00.000Z'), ZONE, POLICY, { startHour: 20, endHour: 7 })).toBe(true); // 23:30
  });
});

describe('what she does with a kind (D6, D28)', () => {
  const act = (stat = emptyStat(), action: Parameters<typeof applyAction>[1] = 'DISMISSED', hour = 10) => applyAction(stat, action, NOW, hour, POLICY);
  it('pauses a kind for 30 days after three dismissals in a row, and says so', () => {
    const one = act();
    const two = act(one.stat);
    expect([one.newlyPaused, two.newlyPaused, one.stat.dismissStreak, two.stat.dismissStreak]).toEqual([false, false, 1, 2]);
    const three = act(two.stat);
    expect(three.newlyPaused).toBe(true);
    expect(three.stat.pausedUntil?.getTime()).toBe(NOW.getTime() + 30 * DAY);
    expect(three.stat.dismissStreak).toBe(0);
    expect(three.stat.dismissed).toBe(3);
  });
  it('ends the run when she opens or acts', () => {
    const two = act(act().stat).stat;
    expect(act(two, 'OPENED').stat.dismissStreak).toBe(0);
    expect(act(two, 'ACTED').stat.dismissStreak).toBe(0);
    expect(act(two, 'SNOOZED').stat.dismissStreak).toBe(2);
    expect(act(two, 'SHOWN').stat.dismissStreak).toBe(2);
  });
  it('counts when she opens, in her local hour', () => {
    const opened = act(emptyStat(), 'OPENED', 10).stat;
    expect(opened.opened).toBe(1);
    expect(opened.openHours[10]).toBe(1);
    expect(opened.openHours.reduce((a, b) => a + b, 0)).toBe(1);
  });
  it('is paused until the day it names, not after', () => {
    expect(isPaused({ pausedUntil: new Date(NOW.getTime() + 1) }, NOW)).toBe(true);
    expect(isPaused({ pausedUntil: NOW }, NOW)).toBe(false);
    expect(isPaused({ pausedUntil: null }, NOW)).toBe(false);
    expect(isPaused(undefined, NOW)).toBe(false);
  });
  it('does not change the input', () => {
    const before = emptyStat();
    act(before, 'OPENED');
    expect(before).toEqual(emptyStat());
  });
});

describe('the budget (D20)', () => {
  const ranked = (...inputs: Array<Parameters<typeof candidate>[0]>) => inputs.map((i) => rank(candidate(i), noRank, POLICY)).sort(byRank);
  const open = capStatus([], NOW, ZONE, POLICY);
  it('takes the best one, once per run', () => {
    const list = ranked({ kind: 'NOTICE_CHANGE' }, { kind: 'REVIEW_PATTERN' }, { kind: 'ANALYSIS_READY' });
    const selection = selectWithinBudget(list, open, POLICY);
    expect(selection.chosen).toHaveLength(1);
    expect(selection.chosen[0]).toBe(list[0]);
    expect(selection.notChosen.every((n) => n.reasons[0] === 'NOT_SELECTED')).toBe(true);
  });
  it('takes nothing when a cap is closed, and names which', () => {
    const closed = capStatus([{ createdAt: ago(HOUR) }], NOW, ZONE, POLICY);
    const selection = selectWithinBudget(ranked({ kind: 'NOTICE_CHANGE' }), closed, POLICY);
    expect(selection.chosen).toHaveLength(0);
    expect(selection.notChosen[0]?.reasons).toEqual(expect.arrayContaining(['CAP_DAY', 'GAP']));
  });
  it('never takes two of one thread or kind even when more were allowed', () => {
    const wide = { ...POLICY, caps: { ...POLICY.caps, perRun: 5 } };
    const caps = { open: true, reasons: [], remainingToday: 5, remainingThisWeek: 5 } as ReturnType<typeof capStatus>;
    const list = ranked({ kind: 'NOTICE_CHANGE', threadKey: 'T' }, { kind: 'REVIEW_PATTERN', threadKey: 'T' }, { kind: 'NOTICE_CHANGE', threadKey: 'U' }, { kind: 'FOLLOW_UP_EPISODE' });
    const selection = selectWithinBudget(list, caps, wide);
    const kinds = selection.chosen.map((r) => r.candidate.kind);
    expect(new Set(selection.chosen.map((r) => r.candidate.threadKey)).size).toBe(selection.chosen.length);
    expect(new Set(kinds).size).toBe(kinds.length);
  });
  it('takes no more than what is left of the week', () => {
    const caps = capStatus([{ createdAt: ago(5 * DAY) }], NOW, ZONE, POLICY);
    expect(caps).toMatchObject({ open: true, remainingThisWeek: 1 });
    expect(selectWithinBudget(ranked({ kind: 'NOTICE_CHANGE' }), caps, { ...POLICY, caps: { ...POLICY.caps, perRun: 3 } }).chosen).toHaveLength(1);
  });
});

describe('threads (D22, PRO-055)', () => {
  const item = (over: Partial<ThreadItem> = {}): ThreadItem => ({ dedupeKey: 'old', status: 'EXPIRED', createdAt: ago(20 * DAY), dismissedAt: null, support: [finding('old')], validUntil: ago(10 * DAY), ...over });
  const c = candidate({ kind: 'NOTICE_CHANGE', support: [finding('new')], inputKey: 'new' });
  const verdict = (thread: ThreadItem[], now = NOW) => threadDecision(thread, c, now, POLICY);

  it('lets a first item through', () => expect(verdict([])).toEqual({ allowed: true, followUp: false, followUpNumber: 0 }));
  it('refuses the same input again', () => expect(verdict([item({ dedupeKey: c.dedupeKey })])).toEqual({ allowed: false, reason: 'DUPLICATE' }));
  it('holds a follow-up while an earlier item is still live', () => expect(verdict([item({ status: 'SEEN', validUntil: new Date(NOW.getTime() + DAY), createdAt: ago(DAY) })])).toEqual({ allowed: false, reason: 'THREAD_ACTIVE' }));
  it('waits 14 days for a first follow-up, to the day', () => {
    expect(verdict([item({ createdAt: ago(14 * DAY - 1000) })])).toEqual({ allowed: false, reason: 'FOLLOW_UP_TOO_SOON' });
    expect(verdict([item({ createdAt: ago(14 * DAY) })])).toEqual({ allowed: true, followUp: true, followUpNumber: 1 });
  });
  it('waits 28 days for a second, and makes no third', () => {
    const two = [item({ dedupeKey: 'a', createdAt: ago(60 * DAY), support: [finding('a')] }), item({ dedupeKey: 'b', createdAt: ago(27 * DAY), support: [finding('b')] })];
    expect(verdict(two)).toEqual({ allowed: false, reason: 'FOLLOW_UP_TOO_SOON' });
    expect(verdict([two[0] as ThreadItem, { ...(two[1] as ThreadItem), createdAt: ago(28 * DAY) }])).toEqual({ allowed: true, followUp: true, followUpNumber: 2 });
    const three = [...two, item({ dedupeKey: 'c', createdAt: ago(40 * DAY), support: [finding('c')] })];
    expect(verdict(three)).toEqual({ allowed: false, reason: 'FOLLOW_UP_LIMIT' });
  });
  it('closes a thread she dismissed twice in a row for 90 days', () => {
    const dismissed = (n: number, daysAgo: number) => item({ dedupeKey: `d${n}`, status: 'DISMISSED', createdAt: ago((daysAgo + 30) * DAY), dismissedAt: ago(daysAgo * DAY), support: [finding(`d${n}`)] });
    expect(verdict([dismissed(1, 100), dismissed(2, 89)])).toEqual({ allowed: false, reason: 'THREAD_CLOSED' });
    expect(verdict([dismissed(1, 100), dismissed(2, 90)]).allowed).toBe(true);
    // one dismissal in two is not a closed thread
    expect(verdict([item({ dedupeKey: 'x', status: 'OPENED', createdAt: ago(60 * DAY), validUntil: ago(50 * DAY), support: [finding('x')] }), dismissed(2, 20)]).allowed).toBe(true);
  });
  it('wants something new for a follow-up', () => {
    const same = candidate({ kind: 'NOTICE_CHANGE', support: [finding('old')], inputKey: 'other' });
    expect(threadDecision([item({ createdAt: ago(30 * DAY) })], same, NOW, POLICY)).toEqual({ allowed: false, reason: 'SAME_INPUT' });
  });

  describe('what changed (neutral words)', () => {
    const d = (a: [number, number], b: [number, number]) => describeChange({ count: a[0], of: a[1] }, { count: b[0], of: b[1] }, POLICY);
    it('says more, fewer or about the same, never better or worse', () => {
      expect(d([2, 20], [8, 20])).toBe('MORE');
      expect(d([8, 20], [2, 20])).toBe('FEWER');
      expect(d([5, 20], [6, 20])).toBe('ABOUT_THE_SAME');
    });
    it('treats exactly 10 points as a change and 9.9 as none', () => {
      expect(d([0, 20], [2, 20])).toBe('MORE'); // 10 points
      expect(d([10, 100], [19, 100])).toBe('ABOUT_THE_SAME'); // 9 points
    });
    it('says not enough records under 5', () => {
      expect(d([1, 4], [3, 20])).toBe('NOT_ENOUGH_RECORDS');
      expect(d([1, 20], [3, 4])).toBe('NOT_ENOUGH_RECORDS');
      expect(d([1, 5], [3, 5])).toBe('MORE');
    });
  });
});

describe('the context guard (D30, D31; PRO-062, PRO-063)', () => {
  const sensitive = (kind: 'NOTICE_CHANGE' | 'MILESTONE_EDUCATION' | 'UPCOMING_EXPECTED' = 'MILESTONE_EDUCATION', tags: Array<'PREGNANCY' | 'FERTILITY' | 'POSTPARTUM' | 'BABY' | 'MOOD'> = ['PREGNANCY']) => candidate({ kind, sensitivity: tags });
  const g = (c = candidate(), f = facts(), now = NOW) => guard(c, f, now, POLICY);

  it('lets an ordinary item through', () => expect(g()).toEqual([]));
  it('says nothing about anyone but her', () => expect(g(candidate(), facts({ subjectIsSelf: false }))).toContain('SUBJECT_NOT_SELF'));

  it('offers a module kind only to a woman who enabled that module', () => {
    expect(g(candidate({ kind: 'UPCOMING_EXPECTED' }), facts({ modulesEnabled: new Set() }))).toContain('MODULE_NOT_ENABLED');
    expect(g(candidate({ kind: 'UPCOMING_EXPECTED' }), facts({ modulesEnabled: new Set(['cycle-tracking']) }))).toEqual([]);
    expect(g(candidate({ kind: 'DOCUMENT_REVIEW_PENDING' }), facts({ modulesEnabled: new Set(['cycle-tracking']) }))).toContain('MODULE_NOT_ENABLED');
  });

  it('holds every engagement item for 24 hours after a safety notice, to the minute', () => {
    expect(g(candidate(), facts({ lastSafetyNoticeAt: new Date(NOW.getTime() - 24 * HOUR + 60_000) }))).toContain('SAFETY_HOLD');
    expect(g(candidate(), facts({ lastSafetyNoticeAt: new Date(NOW.getTime() - 24 * HOUR) }))).toEqual([]);
  });

  it('holds mood items for 7 days after a crisis event, and other items only for the safety hold', () => {
    const mood = candidate({ kind: 'NOTICE_CHANGE', sensitivity: ['MOOD'] });
    expect(g(mood, facts({ lastCrisisAt: ago(7 * DAY - 1000) }))).toContain('CRISIS_HOLD');
    expect(g(mood, facts({ lastCrisisAt: ago(7 * DAY) }))).toEqual([]);
    expect(g(candidate(), facts({ lastCrisisAt: ago(2 * DAY) }))).toEqual([]);
    expect(g(candidate(), facts({ lastCrisisAt: ago(2 * HOUR) }))).toEqual([]);
  });

  it('stops pregnancy, fertility, postpartum and baby items for 30 days after a pregnancy ends otherwise than in a birth', () => {
    for (const tag of ['PREGNANCY', 'FERTILITY', 'POSTPARTUM', 'BABY'] as const) {
      const c = candidate({ kind: 'MILESTONE_EDUCATION', sensitivity: [tag] });
      expect(g(c, facts({ pregnancyEnd: { at: ago(30 * DAY - 1000), birth: false } })), tag).toContain('CONTEXT_PREGNANCY_ENDED');
      expect(g(c, facts({ pregnancyEnd: { at: ago(30 * DAY), birth: false } })), tag).toEqual([]);
    }
    // an ordinary item is not touched
    expect(g(candidate(), facts({ pregnancyEnd: { at: ago(DAY), birth: false } }))).toEqual([]);
  });

  it('after a birth stops only what belongs to the pregnancy, and keeps postpartum and baby', () => {
    const f = facts({ pregnancyEnd: { at: ago(2 * DAY), birth: true } });
    expect(g(sensitive('MILESTONE_EDUCATION', ['PREGNANCY']), f)).toContain('CONTEXT_PREGNANCY_ENDED');
    expect(g(sensitive('MILESTONE_EDUCATION', ['PREGNANCY']), facts({ pregnancyEnd: { at: ago(400 * DAY), birth: true } }))).toContain('CONTEXT_PREGNANCY_ENDED');
    expect(g(sensitive('MILESTONE_EDUCATION', ['POSTPARTUM']), f)).toEqual([]);
    expect(g(sensitive('MILESTONE_EDUCATION', ['BABY']), f)).toEqual([]);
  });

  it('stops fertility items once she said she stopped trying, and expected-date estimates after a periods-stopped statement', () => {
    expect(g(sensitive('UPCOMING_EXPECTED', ['FERTILITY']), facts({ stoppedTryingAt: ago(DAY) }))).toContain('CONTEXT_NOT_TRYING');
    expect(g(candidate({ kind: 'UPCOMING_EXPECTED' }), facts({ periodsStopped: true }))).toContain('CONTEXT_PERIODS_STOPPED');
    expect(g(candidate({ kind: 'NOTICE_CHANGE' }), facts({ periodsStopped: true }))).toEqual([]);
  });

  it('is deterministic and lists each reason once', () => {
    const c = sensitive('MILESTONE_EDUCATION', ['PREGNANCY', 'FERTILITY']);
    const f = facts({ subjectIsSelf: false, pregnancyEnd: { at: ago(DAY), birth: false }, lastSafetyNoticeAt: ago(HOUR) });
    expect(g(c, f)).toEqual(g(c, f));
    expect(new Set(g(c, f)).size).toBe(g(c, f).length);
  });

  describe('how an item reaches her', () => {
    const notify = new Set(['NOTICE_CHANGE', 'MILESTONE_EDUCATION'] as const);
    it('is in the inbox unless she asked for a notification for that kind', () => expect(chooseDelivery(candidate(), facts(), new Set(), 'EACH')).toBe('IN_APP'));
    it('notifies for a chosen kind: each, or a digest', () => {
      expect(chooseDelivery(candidate(), facts(), notify, 'EACH')).toBe('NOTIFY');
      expect(chooseDelivery(candidate(), facts(), notify, 'WEEKLY')).toBe('DIGEST');
      expect(chooseDelivery(candidate(), facts(), notify, 'DAILY')).toBe('DIGEST');
    });
    it('keeps a sensitive item in the app even for a kind she chose, unless she allowed it for that kind', () => {
      const c = sensitive('MILESTONE_EDUCATION', ['PREGNANCY']);
      expect(chooseDelivery(c, facts(), notify, 'EACH')).toBe('IN_APP');
      expect(chooseDelivery(c, facts({ sensitiveNotifyAllowed: new Set(['MILESTONE_EDUCATION']) }), notify, 'EACH')).toBe('NOTIFY');
    });
    it('sends nothing out in discreet mode', () => {
      expect(chooseDelivery(candidate(), facts({ discreet: true }), notify, 'EACH')).toBe('IN_APP');
      expect(chooseDelivery(sensitive(), facts({ discreet: true, sensitiveNotifyAllowed: new Set(['MILESTONE_EDUCATION']) }), notify, 'EACH')).toBe('IN_APP');
    });
  });
});

describe('the hand-off to safety (D31, PRO-063)', () => {
  it('drops a candidate that rests on anything a safety rule matched', () => {
    const c = candidate({ kind: 'NOTICE_CHANGE', support: [finding('f1'), record('r9')] });
    expect(touchesSafety(c, new Set(['RECORD:r9']))).toBe(true);
    expect(touchesSafety(c, new Set(['RECORD:other']))).toBe(false);
    expect(touchesSafety(c, new Set())).toBe(false);
  });
});

describe('what a state change needs from the support (the helper)', () => {
  it('makes a current state for each reference', () => {
    const c = candidate();
    expect([...currentFor(c).values()].every((s) => s.status === 'CURRENT')).toBe(true);
  });
});
