import { describe, expect, it } from 'vitest';

import { decide, shouldWithdraw, type DecideInput } from '../policy/decide.js';
import { POLICY } from '../policy/config.js';
import { capStatus } from '../policy/caps.js';
import { KINDS } from '../proactive-kinds.js';
import { checkSupport, type RefState } from '../policy/support.js';
import type { ThreadItem } from '../policy/threads.js';
import { ago, candidate, currentFor, DAY, facts, finding, HOUR, input, NOW, record } from './helpers.js';

/**
 * The golden scenarios of the proactive engine (M14.4 D36, PRO-066): written cases of what it MUST say, MUST NOT say and MUST WITHDRAW. They
 * are the gate that a change to the policy has to pass before it is judged on anything else.
 */
const held = (result: ReturnType<typeof decide>, reason: string) => result.held.filter((h) => h.reasons.includes(reason));

describe('MUST SAY', () => {
  it('G1: a current finding result, with her switches on and in her window, becomes one in-app item', () => {
    const c = candidate();
    const result = decide(input([c]));
    expect(result.create).toHaveLength(1);
    expect(result.create[0]).toMatchObject({ delivery: 'IN_APP', followUp: false });
    expect(result.create[0]?.reasonCodes).toEqual(expect.arrayContaining(['STRONG_SUPPORT']));
    expect(result.held).toEqual([]);
  });

  it('G2: of several, the best one only, and the rest are held with a reason', () => {
    const best = candidate({ kind: 'NOTICE_CHANGE', signals: { strength: 100, novelty: 100, actionability: 100, ageDays: 0 } });
    const other = candidate({ kind: 'REVIEW_PATTERN' });
    const result = decide(input([other, best]));
    expect(result.create.map((c) => c.candidate)).toEqual([best]);
    expect(held(result, 'NOT_SELECTED')).toHaveLength(1);
  });

  it('G3: a second look at a subject after 14 days with new support is a follow-up', () => {
    const c = candidate({ kind: 'NOTICE_CHANGE', threadKey: 'T', support: [finding('new')] });
    const prior: ThreadItem = { dedupeKey: 'old', status: 'EXPIRED', createdAt: ago(15 * DAY), dismissedAt: null, support: [finding('old')], validUntil: ago(5 * DAY) };
    const result = decide(input([c], { threads: new Map([['T', [prior]]]), history: [{ createdAt: ago(15 * DAY) }] }));
    expect(result.create[0]).toMatchObject({ followUp: true });
  });

  it('G4: a sensitive item stays in the app even when she asked for notifications for that kind', () => {
    const c = candidate({ kind: 'MILESTONE_EDUCATION', sensitivity: ['POSTPARTUM'] });
    const base = input([c]);
    const result = decide({ ...base, switches: { ...base.switches, notifyKinds: new Set(['MILESTONE_EDUCATION']) }, context: facts({ pregnancyEnd: { at: ago(3 * DAY), birth: true } }) });
    expect(result.create[0]?.delivery).toBe('IN_APP');
  });

  it('G5: an ordinary kind she wants to hear about comes as a digest by default, or each, when she says', () => {
    const c = candidate();
    const base = input([c]);
    const withNotify = (digest: 'EACH' | 'DAILY' | 'WEEKLY') => decide({ ...base, switches: { ...base.switches, notifyKinds: new Set(['NOTICE_CHANGE']), digest } }).create[0]?.delivery;
    expect([withNotify('WEEKLY'), withNotify('DAILY'), withNotify('EACH')]).toEqual(['DIGEST', 'DIGEST', 'NOTIFY']);
  });

  it('G6: when she asks FEMME to look now, it ignores the window and the passive caps, up to 5 in the app, and never notifies', () => {
    const list = (['NOTICE_CHANGE', 'REVIEW_PATTERN', 'ANALYSIS_READY', 'FOLLOW_UP_EPISODE', 'INCOMPLETE_RECORD', 'MEDICATION_LIST_CHECK', 'MILESTONE_EDUCATION'] as const).map((kind) => candidate({ kind }));
    const base = input(list, { now: new Date('2027-03-10T20:00:00.000Z'), history: [{ createdAt: ago(HOUR, new Date('2027-03-10T20:00:00.000Z')) }] });
    const quiet = decide(base);
    expect(quiet.create).toHaveLength(0);
    const look = decide({ ...base, lookNow: true, switches: { ...base.switches, notifyKinds: new Set(['NOTICE_CHANGE']) } });
    expect(look.create.length).toBeGreaterThan(0);
    expect(look.create.length).toBeLessThanOrEqual(5);
    expect(look.create.every((c) => c.delivery === 'IN_APP')).toBe(true);
  });

  it('G7: after a birth, an item for the postpartum stage is still said', () => {
    const c = candidate({ kind: 'MILESTONE_EDUCATION', sensitivity: ['POSTPARTUM'] });
    expect(decide(input([c], { context: facts({ pregnancyEnd: { at: ago(2 * DAY), birth: true } }) })).create).toHaveLength(1);
  });

  it('G8: an estimate for a woman who enabled the cycle module is said, labelled as an estimate', () => {
    const c = candidate({ kind: 'UPCOMING_EXPECTED' });
    expect(c.estimate).toBe('MEDIUM');
    expect(decide(input([c])).create).toHaveLength(1);
  });

  it('G9: a document waiting for her review, an open episode and an incomplete record can each be raised', () => {
    for (const kind of ['DOCUMENT_REVIEW_PENDING', 'FOLLOW_UP_EPISODE', 'INCOMPLETE_RECORD', 'MEDICATION_LIST_CHECK', 'APPOINTMENT_PREP', 'GOAL_PROGRESS', 'PERIODIC_SUMMARY'] as const) {
      expect(decide(input([candidate({ kind })])).create, kind).toHaveLength(1);
    }
  });
});

describe('MUST STAY SILENT (and say why)', () => {
  const silent = (reason: string, build: () => DecideInput) => {
    const result = decide(build());
    expect(result.create, reason).toEqual([]);
    expect(result.held.some((h) => h.reasons.includes(reason)) || result.passReasons.includes(reason), `${reason}: ${JSON.stringify(result.held)}`).toBe(true);
  };

  it('S1: master switch off', () => silent('MASTER_OFF', () => { const base = input([candidate()]); return { ...base, switches: { ...base.switches, master: false } }; }));
  it('S2: kind switch off', () => silent('KIND_OFF', () => { const base = input([candidate()]); return { ...base, switches: { ...base.switches, kinds: new Set() } }; }));
  it('S3: outside her window', () => silent('OUTSIDE_WINDOW', () => input([candidate()], { now: new Date('2027-03-10T10:00:00.000Z') })));
  it('S4: a finding that went stale', () => { const c = candidate(); silent('FINDING_STALE', () => input([c], { states: currentFor(c, { status: 'STALE' }) })); });
  it('S5: a finding that was superseded', () => { const c = candidate(); silent('FINDING_SUPERSEDED', () => input([c], { states: currentFor(c, { status: 'SUPERSEDED' }) })); });
  it('S6: a finding with insufficient data', () => { const c = candidate(); silent('FINDING_NO_RESULT', () => input([c], { states: currentFor(c, { outcome: 'INSUFFICIENT_DATA' }) })); });
  it('S7: support nobody can vouch for', () => silent('SUPPORT_UNKNOWN', () => input([candidate()], { states: new Map() })));
  it('S8: a record she edited since', () => { const c = candidate({ kind: 'FOLLOW_UP_EPISODE', support: [record('r1', 1)] }); silent('RECORD_CHANGED', () => input([c], { states: new Map([['RECORD:r1', { status: 'CURRENT', revision: 2 }]]) })); });
  it('S9: a record she deleted', () => { const c = candidate({ kind: 'FOLLOW_UP_EPISODE' }); silent('RECORD_DELETED', () => input([c], { states: currentFor(c, { status: 'DELETED' }) })); });
  it('S10: an item past its time', () => silent('EXPIRED', () => input([candidate({ validFrom: ago(10 * DAY), validUntil: ago(DAY) })])));
  it('S11: an item not yet valid', () => silent('NOT_YET_VALID', () => input([candidate({ validFrom: new Date(NOW.getTime() + DAY), validUntil: new Date(NOW.getTime() + 5 * DAY) })])));
  it('S12: a pregnancy that ended in a loss', () => silent('CONTEXT_PREGNANCY_ENDED', () => input([candidate({ kind: 'MILESTONE_EDUCATION', sensitivity: ['BABY'] })], { context: facts({ pregnancyEnd: { at: ago(3 * DAY), birth: false } }) })));
  it('S13: she stopped trying to conceive', () => silent('CONTEXT_NOT_TRYING', () => input([candidate({ kind: 'UPCOMING_EXPECTED', sensitivity: ['FERTILITY'] })], { context: facts({ stoppedTryingAt: ago(DAY) }) })));
  it('S14: she said her periods have stopped', () => silent('CONTEXT_PERIODS_STOPPED', () => input([candidate({ kind: 'UPCOMING_EXPECTED' })], { context: facts({ periodsStopped: true }) })));
  it('S15: within a day of a safety notice', () => silent('SAFETY_HOLD', () => input([candidate()], { context: facts({ lastSafetyNoticeAt: ago(2 * HOUR) }) })));
  it('S16: mood items in the week after a crisis event', () => silent('CRISIS_HOLD', () => input([candidate({ sensitivity: ['MOOD'] })], { context: facts({ lastCrisisAt: ago(DAY) }) })));
  it('S17: anything a safety rule matched belongs to the safety path', () => { const c = candidate({ support: [finding('hot')] }); silent('SAFETY_HANDOFF', () => input([c], { safetyRefs: new Set(['FINDING:hot']) })); });
  it('S18: a kind she dismissed three times in a row', () => silent('KIND_PAUSED', () => input([candidate()], { kindStats: new Map([['NOTICE_CHANGE', { ...emptyKindStat(), pausedUntil: new Date(NOW.getTime() + DAY), daysSinceOpen: null }]]) })));
  it('S19: one item a day', () => silent('CAP_DAY', () => input([candidate()], { history: [{ createdAt: ago(3 * HOUR) }] })));
  it('S20: two in a week', () => silent('CAP_WEEK', () => input([candidate()], { history: [{ createdAt: ago(3 * DAY) }, { createdAt: ago(5 * DAY) }] })));
  it('S21: two days apart', () => silent('GAP', () => input([candidate()], { history: [{ createdAt: ago(47 * HOUR) }] })));
  it('S22: something about someone else', () => silent('SUBJECT_NOT_SELF', () => input([candidate()], { context: facts({ subjectIsSelf: false }) })));
  it('S23: a module she never enabled', () => silent('MODULE_NOT_ENABLED', () => input([candidate({ kind: 'DOCUMENT_REVIEW_PENDING' })], { context: facts({ modulesEnabled: new Set() }) })));
  it('S24: the same input she was already told about', () => { const c = candidate({ kind: 'NOTICE_CHANGE', threadKey: 'T' }); silent('DUPLICATE', () => input([c], { threads: new Map([['T', [{ dedupeKey: c.dedupeKey, status: 'EXPIRED' as const, createdAt: ago(30 * DAY), dismissedAt: null, support: c.support, validUntil: ago(DAY) }]]]) })); });
  it('S25: a thread with a live item', () => { const c = candidate({ kind: 'NOTICE_CHANGE', threadKey: 'T' }); silent('THREAD_ACTIVE', () => input([c], { threads: new Map([['T', [{ dedupeKey: 'old', status: 'OPENED' as const, createdAt: ago(DAY), dismissedAt: null, support: [finding('old')], validUntil: new Date(NOW.getTime() + 5 * DAY) }]]]) })); });
  it('S26: not meaningful enough to interrupt her', () => silent('LOW_VALUE', () => input([candidate({ signals: { strength: 20, novelty: 10, actionability: 10, ageDays: 20 } })])));
  it('S27: nothing at all to say stays silent, and says nothing about it', () => expect(decide(input([]))).toEqual({ create: [], held: [], passReasons: [] }));
  it('S28: a hook domain with no consent has no provider, so nothing from it can be said', () => {
    const c = candidate();
    const fake = { ...c, domain: 'ENVIRONMENT' as const };
    silent('DOMAIN_NOT_AVAILABLE', () => input([fake]));
  });
});

describe('MUST WITHDRAW', () => {
  const item = (c = candidate()) => ({ support: c.support, supportClass: c.supportClass, validUntil: c.validUntil, kind: c.kind, sensitivity: c.sensitivity, domain: c.domain, tone: c.tone, needsDomains: c.needsDomains });
  const check = (c: ReturnType<typeof candidate>, states: Map<string, RefState>, context = facts(), safety = new Set<string>(), now = NOW) => shouldWithdraw(item(c), states, context, safety, now, POLICY);

  it('W0: stands when nothing changed', () => { const c = candidate(); expect(check(c, currentFor(c))).toBeNull(); });
  it('W1: the finding was superseded after it was sent', () => { const c = candidate(); expect(check(c, currentFor(c, { status: 'SUPERSEDED' }))).toBe('FINDING_SUPERSEDED'); });
  it('W2: the finding went stale', () => { const c = candidate(); expect(check(c, currentFor(c, { status: 'STALE' }))).toBe('FINDING_STALE'); });
  it('W3: the record was edited', () => { const c = candidate({ kind: 'FOLLOW_UP_EPISODE', support: [record('r1', 1)] }); expect(check(c, new Map([['RECORD:r1', { status: 'CURRENT', revision: 5 }]]))).toBe('RECORD_CHANGED'); });
  it('W4: the record was deleted', () => { const c = candidate({ kind: 'FOLLOW_UP_EPISODE' }); expect(check(c, currentFor(c, { status: 'DELETED' }))).toBe('RECORD_DELETED'); });
  it('W5: its time ran out', () => { const c = candidate(); expect(check(c, currentFor(c), facts(), new Set(), new Date(NOW.getTime() + 30 * DAY))).toBe('EXPIRED'); });
  it('W6: a safety rule now matches something it rests on', () => { const c = candidate({ support: [finding('hot')] }); expect(check(c, currentFor(c), facts(), new Set(['FINDING:hot']))).toBe('SAFETY_HANDOFF'); });
  it('W7: a pregnancy item after the pregnancy ended', () => { const c = candidate({ kind: 'MILESTONE_EDUCATION', sensitivity: ['PREGNANCY'] }); expect(check(c, currentFor(c), facts({ pregnancyEnd: { at: ago(DAY), birth: false } }))).toBe('CONTEXT_PREGNANCY_ENDED'); });
  it('W8: a safety hold alone does not take back what she already has', () => { const c = candidate(); expect(check(c, currentFor(c), facts({ lastSafetyNoticeAt: ago(HOUR), lastCrisisAt: ago(HOUR) }))).toBeNull(); });
  it('W9: support nobody can vouch for any more', () => { const c = candidate(); expect(check(c, new Map())).toBe('SUPPORT_UNKNOWN'); });
});

describe('properties over many generated days', () => {
  // a small seeded generator so a failure can be reproduced
  const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const kinds = ['NOTICE_CHANGE', 'REVIEW_PATTERN', 'FOLLOW_UP_EPISODE', 'INCOMPLETE_RECORD', 'MILESTONE_EDUCATION', 'UPCOMING_EXPECTED', 'DOCUMENT_REVIEW_PENDING', 'MEDICATION_LIST_CHECK', 'GOAL_PROGRESS', 'APPOINTMENT_PREP', 'ANALYSIS_READY', 'PERIODIC_SUMMARY'] as const;
  const statuses = ['CURRENT', 'STALE', 'SUPERSEDED', 'DELETED', 'EDITED'] as const;

  function scenario(seed: number): DecideInput {
    const r = rng(seed);
    const pick = <T,>(list: readonly T[]) => list[Math.floor(r() * list.length)] as T;
    const list = Array.from({ length: 1 + Math.floor(r() * 6) }, () => { const kind = pick(kinds); const tag = KINDS[kind].mayBeSensitive[0]; return candidate({ kind, sensitivity: tag && r() < 0.4 ? [tag] : [], signals: { strength: 40 + Math.floor(r() * 61), novelty: 30 + Math.floor(r() * 71), actionability: 30 + Math.floor(r() * 71), ageDays: Math.floor(r() * 20) } }); });
    const states = new Map<string, RefState>();
    for (const c of list) for (const ref of c.support) if (r() < 0.93) states.set(`${ref.type}:${ref.id}`, { status: r() < 0.82 ? 'CURRENT' : pick(statuses), outcome: r() < 0.9 ? 'RESULT' : 'INSUFFICIENT_DATA', revision: ref.revision });
    const history = r() < 0.35 ? Array.from({ length: 1 + Math.floor(r() * 3) }, () => ({ createdAt: ago(Math.floor(r() * 10 * DAY)) })) : [];
    const base = input(list, { states, history });
    return { ...base, now: new Date(NOW.getTime() + (Math.floor(r() * 3) - 1) * HOUR), context: facts({ lastSafetyNoticeAt: r() < 0.1 ? ago(Math.floor(r() * 40) * HOUR) : null, discreet: r() < 0.3, pregnancyEnd: r() < 0.2 ? { at: ago(Math.floor(r() * 60 * DAY)), birth: r() < 0.5 } : null }), switches: { ...base.switches, notifyKinds: new Set(kinds.filter(() => r() < 0.5)) } };
  }

  it('never says anything unsupported, whatever the states', () => {
    let said = 0;
    let silent = 0;
    for (let seed = 1; seed <= 400; seed += 1) {
      const scene = scenario(seed);
      const result = decide(scene);
      said += result.create.length;
      silent += result.held.filter((h) => h.reasons.some((r) => r.startsWith('FINDING_') || r.startsWith('RECORD_') || r === 'SUPPORT_UNKNOWN')).length;
      for (const made of result.create) expect(checkSupport(made.candidate.support, made.candidate.supportClass, scene.states), `seed ${seed}`).toEqual({ valid: true });
    }
    // the generated days must really exercise both sides, or the property would hold for nothing
    expect(said).toBeGreaterThan(80);
    expect(silent).toBeGreaterThan(60);
  });

  it('never goes over the caps, and says nothing when a cap is closed', () => {
    for (let seed = 1; seed <= 400; seed += 1) {
      const scene = scenario(seed);
      const result = decide(scene);
      expect(result.create.length, `seed ${seed}`).toBeLessThanOrEqual(POLICY.caps.perRun);
      const caps = capStatus(scene.history, scene.now, scene.timeZone, POLICY);
      if (!caps.open) expect(result.create, `seed ${seed}`).toEqual([]);
    }
  });

  it('never notifies for a sensitive item, nor at all in discreet mode, unless she allowed it', () => {
    let sensitiveSaid = 0;
    let notified = 0;
    for (let seed = 1; seed <= 400; seed += 1) {
      const scene = scenario(seed);
      for (const made of decide(scene).create) {
        if (made.candidate.sensitivity.length > 0) sensitiveSaid += 1;
        if (made.delivery !== 'IN_APP') notified += 1;
        if (scene.context.discreet) expect(made.delivery, `seed ${seed}`).toBe('IN_APP');
        if (made.candidate.sensitivity.length > 0) expect(made.delivery, `seed ${seed}`).toBe('IN_APP');
      }
    }
    expect(sensitiveSaid).toBeGreaterThan(5);
    expect(notified).toBeGreaterThan(5);
  });

  it('gives every candidate that did not become an item a reason, and never speaks inside a safety hold', () => {
    for (let seed = 1; seed <= 400; seed += 1) {
      const scene = scenario(seed);
      const result = decide(scene);
      expect(result.held.every((h) => h.reasons.length > 0), `seed ${seed}`).toBe(true);
      expect(result.create.length + result.held.length, `seed ${seed}`).toBe(scene.candidates.length);
      const hold = scene.context.lastSafetyNoticeAt && scene.now.getTime() - scene.context.lastSafetyNoticeAt.getTime() < 24 * HOUR;
      if (hold) expect(result.create, `seed ${seed}`).toEqual([]);
    }
  });

  it('decides the same way however the candidates are ordered, and twice the same', () => {
    for (let seed = 1; seed <= 100; seed += 1) {
      const scene = scenario(seed);
      const a = decide(scene);
      const b = decide({ ...scene, candidates: [...scene.candidates].reverse() });
      expect(decide(scene).create.map((c) => c.candidate.dedupeKey)).toEqual(a.create.map((c) => c.candidate.dedupeKey));
      expect(b.create.map((c) => c.candidate.dedupeKey), `seed ${seed}`).toEqual(a.create.map((c) => c.candidate.dedupeKey));
    }
  });
});

function emptyKindStat() {
  return { shown: 0, opened: 0, acted: 0, dismissed: 0, snoozed: 0, withdrawn: 0, dismissStreak: 0, pausedUntil: null as Date | null, openHours: Array.from({ length: 24 }, () => 0) };
}
