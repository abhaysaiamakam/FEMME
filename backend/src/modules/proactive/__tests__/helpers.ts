import { buildCandidate, type Candidate, type CandidateInput, type SupportRef } from '../candidate.js';
import type { ContextFacts } from '../policy/context-guard.js';
import { POLICY } from '../policy/config.js';
import type { DecideInput } from '../policy/decide.js';
import type { RefState } from '../policy/support.js';
import type { KindKey } from '../proactive-kinds.js';

/** 2027-03-10 10:30 in Kolkata is 05:00 UTC: inside the 09:00 to 12:00 window for an Indian woman. */
export const NOW = new Date('2027-03-10T05:00:00.000Z');
export const ZONE = 'Asia/Kolkata';
export const DAY = 86_400_000;
export const HOUR = 3_600_000;
export const ago = (ms: number, from = NOW) => new Date(from.getTime() - ms);

export const finding = (id = 'f1', revision?: number): SupportRef => ({ type: 'FINDING', id, ...(revision !== undefined ? { revision } : {}) });
export const record = (id = 'r1', revision = 1): SupportRef => ({ type: 'RECORD', id, revision });

let counter = 0;
export function candidate(over: Partial<CandidateInput> & { kind?: KindKey } = {}): Candidate {
  counter += 1;
  const kind = over.kind ?? 'NOTICE_CHANGE';
  const base: Record<KindKey, Partial<CandidateInput>> = {
    NOTICE_CHANGE: { supportClass: 'FINDING_RESULT', support: [finding(`f${counter}`)] },
    REVIEW_PATTERN: { supportClass: 'FINDING_RESULT', support: [finding(`f${counter}`)] },
    ANALYSIS_READY: { supportClass: 'FINDING_RESULT', support: [finding(`f${counter}`)] },
    FOLLOW_UP_EPISODE: { supportClass: 'OPEN_RECORD', support: [record(`r${counter}`)] },
    INCOMPLETE_RECORD: { supportClass: 'OPEN_RECORD', support: [record(`r${counter}`)] },
    DOCUMENT_REVIEW_PENDING: { supportClass: 'OPEN_RECORD', support: [{ type: 'DOCUMENT', id: `d${counter}` }] },
    MEDICATION_LIST_CHECK: { supportClass: 'OPEN_RECORD', support: [record(`r${counter}`)] },
    MILESTONE_EDUCATION: { supportClass: 'CONFIRMED_RECORD', support: [record(`r${counter}`)] },
    GOAL_PROGRESS: { supportClass: 'CONFIRMED_RECORD', support: [{ type: 'GOAL', id: `g${counter}` }] },
    APPOINTMENT_PREP: { supportClass: 'CONFIRMED_RECORD', support: [{ type: 'EVENT', id: `e${counter}` }] },
    PERIODIC_SUMMARY: { supportClass: 'USER_REQUEST', support: [{ type: 'SCHEDULE', id: `s${counter}` }] },
    MORE_NEEDED: { supportClass: 'OPEN_RECORD', support: [{ type: 'READINESS', id: `k${counter}` }] },
    PATTERN_HEADS_UP: { supportClass: 'PREDICTION_ESTIMATE', support: [finding(`f${counter}`), { type: 'PREDICTION', id: `p${counter}` }], estimate: 'MEDIUM' },
    ROUTINE_CHANGE: { supportClass: 'CONFIRMED_RECORD', support: [{ type: 'BEHAVIOUR_SIGNAL', id: `b${counter}` }] },
    UPCOMING_EXPECTED: { supportClass: 'PREDICTION_ESTIMATE', support: [{ type: 'PREDICTION', id: `p${counter}` }], estimate: 'MEDIUM' },
  };
  return buildCandidate({
    kind,
    subjectKey: `subject-${counter}`,
    validFrom: ago(DAY),
    validUntil: new Date(NOW.getTime() + 7 * DAY),
    whyCode: 'TEST',
    params: { days: 14, n: 7, topic: 'CYCLE' },
    signals: { strength: 80, novelty: 80, actionability: 70, ageDays: 1 },
    inputKey: `in-${counter}`,
    ...base[kind],
    ...over,
  } as CandidateInput);
}

export const currentFor = (c: Candidate, over: Partial<RefState> = {}): Map<string, RefState> =>
  new Map(c.support.map((ref) => [`${ref.type}:${ref.id}`, { status: 'CURRENT', outcome: ref.type === 'FINDING' ? 'RESULT' : undefined, revision: ref.revision, ...over } as RefState]));

export const facts = (over: Partial<ContextFacts> = {}): ContextFacts => ({
  subjectIsSelf: true, pregnancyEnd: null, stoppedTryingAt: null, periodsStopped: false, lastSafetyNoticeAt: null, lastCrisisAt: null,
  modulesEnabled: new Set(['cycle-tracking', 'documents']), discreet: false, sensitiveNotifyAllowed: new Set(), ...over,
});

export function input(candidates: Candidate[], over: Partial<DecideInput> = {}): DecideInput {
  const states = new Map<string, RefState>();
  for (const c of candidates) for (const [k, v] of currentFor(c)) states.set(k, v);
  return {
    now: NOW, timeZone: ZONE, cfg: POLICY,
    switches: { master: true, kinds: new Set(['NOTICE_CHANGE', 'REVIEW_PATTERN', 'FOLLOW_UP_EPISODE', 'INCOMPLETE_RECORD', 'MILESTONE_EDUCATION', 'PERIODIC_SUMMARY', 'UPCOMING_EXPECTED', 'DOCUMENT_REVIEW_PENDING', 'MEDICATION_LIST_CHECK', 'GOAL_PROGRESS', 'APPOINTMENT_PREP', 'ANALYSIS_READY']), notifyKinds: new Set(), digest: 'WEEKLY' },
    candidates, states, history: [], kindStats: new Map(), threads: new Map(), context: facts(), safetyRefs: new Set(), ...over,
  };
}
