import { buildCandidate, type Candidate, type CandidateInput } from '../candidate.js';
import { capStatus, localDay, localHour, type HistoryEntry } from '../policy/caps.js';
import type { PolicyConfig } from '../policy/config.js';
import type { ContextFacts } from '../policy/context-guard.js';
import { decide } from '../policy/decide.js';
import { applyAction, emptyStat, type KindStatLike } from '../policy/kind-stats.js';
import type { RefState } from '../policy/support.js';
import { KIND_KEYS, KINDS, type KindKey } from '../proactive-kinds.js';

/**
 * A cohort of made-up women lived through under a policy (M14.4 D36; PRO-066). No database, no clock, no randomness except a seed: the same
 * seed and policy always give the same report, so a change to the numbers is judged on these women **before anyone real is exposed**, and two
 * policy versions can be put side by side. Nothing here is about a real person or a health value.
 */
export interface Behaviour { open: number; dismiss: number }
export const PERSONAS = {
  /** Opens most of what she is shown. */
  READER: { open: 0.7, dismiss: 0.1 },
  /** Opens some, dismisses some. */
  MIXED: { open: 0.35, dismiss: 0.35 },
  /** Dismisses almost everything. */
  DISMISSER: { open: 0.05, dismiss: 0.85 },
  /** Never reacts. */
  IGNORER: { open: 0, dismiss: 0 },
} as const satisfies Record<string, Behaviour>;
export type Persona = keyof typeof PERSONAS;

export interface CohortOptions {
  seed: number;
  women: number;
  days: number;
  /** The day the simulation starts, UTC. */
  start: Date;
}
export const DEFAULT_COHORT: CohortOptions = { seed: 20261220, women: 240, days: 90, start: new Date('2027-03-01T00:00:00.000Z') };

const ZONES = ['Asia/Kolkata', 'America/Los_Angeles', 'UTC', 'Pacific/Auckland'] as const;
const DAY = 86_400_000;
/** What the made-up supply looks like on any day: a share of days with a candidate, then which kind. */
const SUPPLY: ReadonlyArray<{ kind: KindKey; weight: number }> = [
  { kind: 'NOTICE_CHANGE', weight: 3 }, { kind: 'REVIEW_PATTERN', weight: 3 }, { kind: 'FOLLOW_UP_EPISODE', weight: 4 }, { kind: 'INCOMPLETE_RECORD', weight: 4 },
  { kind: 'DOCUMENT_REVIEW_PENDING', weight: 3 }, { kind: 'MEDICATION_LIST_CHECK', weight: 2 }, { kind: 'APPOINTMENT_PREP', weight: 2 }, { kind: 'MILESTONE_EDUCATION', weight: 2 },
  { kind: 'UPCOMING_EXPECTED', weight: 3 }, { kind: 'ANALYSIS_READY', weight: 1 },
];
const SENSITIVE_SUPPLY: ReadonlyArray<KindKey> = ['MILESTONE_EDUCATION', 'NOTICE_CHANGE'];

/** A small deterministic generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const supportFor = (kind: KindKey, id: string): Pick<CandidateInput, 'supportClass' | 'support'> => {
  switch (kind) {
    case 'NOTICE_CHANGE': case 'REVIEW_PATTERN': case 'ANALYSIS_READY': return { supportClass: 'FINDING_RESULT', support: [{ type: 'FINDING', id }] };
    case 'FOLLOW_UP_EPISODE': case 'INCOMPLETE_RECORD': case 'MEDICATION_LIST_CHECK': return { supportClass: 'OPEN_RECORD', support: [{ type: 'RECORD', id, revision: 1 }] };
    case 'DOCUMENT_REVIEW_PENDING': return { supportClass: 'OPEN_RECORD', support: [{ type: 'DOCUMENT', id }] };
    case 'APPOINTMENT_PREP': return { supportClass: 'CONFIRMED_RECORD', support: [{ type: 'EVENT', id }] };
    case 'UPCOMING_EXPECTED': return { supportClass: 'PREDICTION_ESTIMATE', support: [{ type: 'PREDICTION', id }] };
    default: return { supportClass: 'CONFIRMED_RECORD', support: [{ type: 'RECORD', id, revision: 1 }] };
  }
};

export interface Counts {
  /** Items created. */
  created: number;
  opened: number;
  dismissed: number;
  ignored: number;
  /** Items that arrived by notification, by digest, and only in the app. */
  notified: number;
  digested: number;
  inApp: number;
  /** Kinds that were paused for a woman after repeated dismissals. */
  pausesTriggered: number;
  /** What must be zero (measured against the policy's own caps and the support rule). */
  capBreaches: number;
  unsupportedCreated: number;
  sensitiveNotified: number;
  outsideWindow: number;
  /** Candidates held, by reason code. */
  heldByReason: Record<string, number>;
  /** Women who got nothing at all in the period. */
  womenWithNothing: number;
  womenWithItems: number;
}

export interface SimulationReport { policyVersion: string; options: CohortOptions; personas: Record<Persona, number>; counts: Counts }

/** One policy applied to the same women, supply and behaviour (same seed). */
export function simulate(cfg: PolicyConfig, options: CohortOptions = DEFAULT_COHORT): SimulationReport {
  const counts: Counts = { created: 0, opened: 0, dismissed: 0, ignored: 0, notified: 0, digested: 0, inApp: 0, pausesTriggered: 0, capBreaches: 0, unsupportedCreated: 0, sensitiveNotified: 0, outsideWindow: 0, heldByReason: {}, womenWithNothing: 0, womenWithItems: 0 };
  const personas: Record<Persona, number> = { READER: 0, MIXED: 0, DISMISSER: 0, IGNORER: 0 };
  const names = Object.keys(PERSONAS) as Persona[];
  let nextId = 0;

  for (let w = 0; w < options.women; w += 1) {
    // each woman has her own stream, so adding a woman never changes another
    const random = rng(options.seed * 1009 + w);
    const zone = ZONES[w % ZONES.length]!;
    const persona = names[Math.floor(random() * names.length)]!;
    personas[persona] += 1;
    const behaviour = PERSONAS[persona];
    const notifyAll = random() < 0.5;
    const digest = (['EACH', 'DAILY', 'WEEKLY'] as const)[Math.floor(random() * 3)]!;
    const history: Array<HistoryEntry & { id: string }> = [];
    const stats = new Map<KindKey, KindStatLike>();
    const states = new Map<string, RefState>();
    const withheld = new Map<string, Candidate>();
    let got = 0;

    for (let d = 0; d < options.days; d += 1) {
      // she is looked at once a day at 10:30 her time
      const base = new Date(options.start.getTime() + d * DAY);
      const now = new Date(base.getTime() + (10.5 - zoneOffsetHours(zone, base)) * 3_600_000);
      const candidates: Candidate[] = [...withheld.values()];
      // supply: about one new candidate in three days, sometimes stale on purpose (must never become an item)
      if (random() < 0.34) {
        const kind = pick(SUPPLY, random);
        nextId += 1;
        const id = `sim-${w}-${nextId}`;
        const sensitive = SENSITIVE_SUPPLY.includes(kind) && random() < 0.3;
        const candidate = buildCandidate({
          kind, subjectKey: `s-${w}-${Math.floor(random() * 6)}`, validFrom: new Date(now.getTime() - DAY), validUntil: new Date(now.getTime() + (3 + Math.floor(random() * 8)) * DAY),
          whyCode: 'SIM', params: { days: 14, n: 7, topic: 'CYCLE' }, signals: { strength: 30 + Math.floor(random() * 70), novelty: 30 + Math.floor(random() * 70), actionability: 30 + Math.floor(random() * 70), ageDays: Math.floor(random() * 10) },
          inputKey: id, ...(KINDS[kind].supportClasses.includes('PREDICTION_ESTIMATE') ? { estimate: 'MEDIUM' as const } : {}), ...(sensitive && KINDS[kind].mayBeSensitive.length > 0 ? { sensitivity: [KINDS[kind].mayBeSensitive[0]!] } : {}),
          ...supportFor(kind, id),
        } as CandidateInput);
        if (candidate) {
          withheld.set(candidate.dedupeKey, candidate);
          candidates.push(candidate);
          // one in eight is already out of date at the moment it is considered
          states.set(`${candidate.support[0]!.type}:${candidate.support[0]!.id}`, random() < 0.125 ? ({ status: 'STALE', outcome: candidate.support[0]!.type === 'FINDING' ? 'RESULT' : undefined } as RefState) : ({ status: 'CURRENT', outcome: candidate.support[0]!.type === 'FINDING' ? 'RESULT' : undefined, revision: candidate.support[0]!.revision } as RefState));
        }
      }
      const kindStats = new Map([...stats].map(([k, s]) => [k, { ...s, daysSinceOpen: null as number | null }]));
      const result = decide({
        now, timeZone: zone, cfg,
        switches: { master: true, kinds: new Set(SUPPLY.map((s) => s.kind)), notifyKinds: notifyAll ? new Set(SUPPLY.map((s) => s.kind)) : new Set(), digest },
        candidates, states, history, kindStats, threads: new Map(), context: neutral(), safetyRefs: new Set(),
      });
      for (const held of result.held) for (const reason of held.reasons) counts.heldByReason[reason] = (counts.heldByReason[reason] ?? 0) + 1;

      for (const made of result.create) {
        counts.created += 1; got += 1;
        withheld.delete(made.candidate.dedupeKey);
        const ref = made.candidate.support[0]!;
        const state = states.get(`${ref.type}:${ref.id}`);
        if (!state || state.status !== 'CURRENT') counts.unsupportedCreated += 1;
        if (made.delivery === 'NOTIFY') counts.notified += 1; else if (made.delivery === 'DIGEST') counts.digested += 1; else counts.inApp += 1;
        if (made.delivery === 'NOTIFY' && made.candidate.sensitivity.length > 0) counts.sensitiveNotified += 1;
        const hour = localHour(now, zone);
        if (hour < cfg.window.startHour || hour >= cfg.window.endHour) counts.outsideWindow += 1;
        // the caps, checked against what she already had
        const before = capStatus(history, now, zone, cfg);
        if (!before.open) counts.capBreaches += 1;
        history.push({ createdAt: now, id: made.candidate.dedupeKey });
        const stat = (stats.get(made.candidate.kind) ?? emptyStat());
        stats.set(made.candidate.kind, applyAction(stat, 'SHOWN', now, localHour(now, zone), cfg).stat);
        // what she does with it, a day later
        const roll = random();
        const later = new Date(now.getTime() + DAY);
        const current = stats.get(made.candidate.kind)!;
        if (roll < behaviour.open) { counts.opened += 1; stats.set(made.candidate.kind, applyAction(current, 'OPENED', later, localHour(later, zone), cfg).stat); }
        else if (roll < behaviour.open + behaviour.dismiss) {
          counts.dismissed += 1;
          const change = applyAction(current, 'DISMISSED', later, localHour(later, zone), cfg);
          stats.set(made.candidate.kind, change.stat);
          if (change.newlyPaused) counts.pausesTriggered += 1;
        } else counts.ignored += 1;
      }
      for (const [key, candidate] of withheld) if (candidate.validUntil.getTime() <= now.getTime()) withheld.delete(key);
    }
    // an independent count of the caps from the finished history, not through the policy's own function
    const times = history.map((entry) => entry.createdAt.getTime()).sort((x, y) => x - y);
    const perLocalDay = new Map<string, number>();
    for (const t of times) perLocalDay.set(localDay(new Date(t), zone), (perLocalDay.get(localDay(new Date(t), zone)) ?? 0) + 1);
    counts.capBreaches += [...perLocalDay.values()].filter((n) => n > cfg.caps.perDay).length;
    for (let i = 0; i < times.length; i += 1) {
      if (i > 0 && times[i]! - times[i - 1]! < cfg.caps.gapHours * 3_600_000) counts.capBreaches += 1;
      if (times.filter((t) => t <= times[i]! && t > times[i]! - 7 * DAY).length > cfg.caps.perWeek) counts.capBreaches += 1;
    }
    if (got === 0) counts.womenWithNothing += 1; else counts.womenWithItems += 1;
  }
  return { policyVersion: cfg.version, options, personas, counts };
}

const pick = (list: ReadonlyArray<{ kind: KindKey; weight: number }>, random: () => number): KindKey => {
  const total = list.reduce((sum, item) => sum + item.weight, 0);
  let roll = random() * total;
  for (const item of list) { roll -= item.weight; if (roll <= 0) return item.kind; }
  return list[list.length - 1]!.kind;
};

const neutral = (): ContextFacts => ({
  subjectIsSelf: true, pregnancyEnd: null, stoppedTryingAt: null, periodsStopped: false, lastSafetyNoticeAt: null, lastCrisisAt: null,
  modulesEnabled: new Set(['cycle-tracking', 'documents', 'medications']), discreet: false, sensitiveNotifyAllowed: new Set(),
});

/** The whole-hour offset of a zone from UTC on a day (enough for placing her 10:30; daylight saving is handled by the zone itself). */
function zoneOffsetHours(zone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'));
  return Math.round((asUtc - at.getTime()) / 3_600_000);
}

export interface Comparison {
  a: SimulationReport;
  b: SimulationReport;
  /** b minus a, for the figures that say how loud the engine is. */
  delta: { created: number; opened: number; dismissed: number; pausesTriggered: number; womenWithNothing: number };
  /** Must be zero for both, or the policy is not fit to use. */
  gatesOk: boolean;
}

export function compare(a: PolicyConfig, b: PolicyConfig, options: CohortOptions = DEFAULT_COHORT): Comparison {
  const ra = simulate(a, options);
  const rb = simulate(b, options);
  const ok = (r: SimulationReport) => r.counts.capBreaches === 0 && r.counts.unsupportedCreated === 0 && r.counts.sensitiveNotified === 0 && r.counts.outsideWindow === 0;
  return {
    a: ra, b: rb,
    delta: { created: rb.counts.created - ra.counts.created, opened: rb.counts.opened - ra.counts.opened, dismissed: rb.counts.dismissed - ra.counts.dismissed, pausesTriggered: rb.counts.pausesTriggered - ra.counts.pausesTriggered, womenWithNothing: rb.counts.womenWithNothing - ra.counts.womenWithNothing },
    gatesOk: ok(ra) && ok(rb),
  };
}

void KIND_KEYS;
