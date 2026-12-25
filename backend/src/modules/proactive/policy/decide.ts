import type { Candidate } from '../candidate.js';

import { KINDS, type KindKey } from '../proactive-kinds.js';
import { selectWithinBudget } from './budget.js';
import { capStatus, inWindow, type HistoryEntry } from './caps.js';
import type { PolicyConfig } from './config.js';
import { chooseDelivery, guard, type ContextFacts, type Delivery } from './context-guard.js';
import { isPaused, type KindStatLike } from './kind-stats.js';
import { byRank, isMeaningful, rank, type Ranked } from './ranking.js';
import { touchesSafety } from './safety-handoff.js';
import { checkSupport, type RefState, type SupportFailure } from './support.js';
import { threadDecision, type ThreadItem } from './threads.js';

/** Her switches (D5, D27, D30), read from the preference store by the engine and passed in. */
export interface Switches {
  master: boolean;
  kinds: ReadonlySet<KindKey>;
  /** Kinds for which she wants a notification as well as the inbox. */
  notifyKinds: ReadonlySet<KindKey>;
  digest: 'EACH' | 'DAILY' | 'WEEKLY';
  window?: { startHour: number; endHour: number };
}

export interface DecideInput {
  now: Date;
  timeZone: string;
  cfg: PolicyConfig;
  switches: Switches;
  candidates: readonly Candidate[];
  states: ReadonlyMap<string, RefState>;
  /** Items created for her, newest or oldest, any status: the caps count them all. */
  history: readonly HistoryEntry[];
  kindStats: ReadonlyMap<KindKey, KindStatLike & { daysSinceOpen: number | null }>;
  /** Her earlier items by thread key. */
  threads: ReadonlyMap<string, readonly ThreadItem[]>;
  context: ContextFacts;
  /** `type:id` keys that a current safety notice names. */
  safetyRefs: ReadonlySet<string>;
  /** She asked FEMME to look now: the window and the passive caps do not apply (D24); an item is never notified. */
  lookNow?: boolean;
}

export interface Created {
  candidate: Candidate;
  ranked: Ranked;
  delivery: Delivery;
  reasonCodes: string[];
  followUp: boolean;
}

export interface Held {
  kind: KindKey;
  subjectKey: string;
  reasons: string[];
}

export interface DecideResult {
  create: Created[];
  held: Held[];
  /** Whole-pass suppression (nothing was considered), as codes. */
  passReasons: string[];
}

/**
 * The decision of the Proactive Intelligence Engine for one woman (M14.4 D3 to D6, D19 to D22, D29 to D31), as a pure function: the same
 * input always gives the same decision and the same reason codes. Order of the gates: her master switch, her kind switch, the support rule,
 * the validity window, the context guard, safety hand-off, a paused kind, the thread, then meaningfulness, and only then the budget under
 * the caps. Every candidate that does not become an item leaves a **reason code** (PRO-061).
 */
export function decide(input: DecideInput): DecideResult {
  const { cfg, now, candidates } = input;
  const held: Held[] = [];
  const hold = (candidate: Candidate, reasons: string[]) => held.push({ kind: candidate.kind, subjectKey: candidate.subjectKey, reasons });

  if (!input.switches.master) {
    for (const candidate of candidates) hold(candidate, ['MASTER_OFF']);
    return { create: [], held, passReasons: ['MASTER_OFF'] };
  }
  if (!input.lookNow && !inWindow(now, input.timeZone, cfg, input.switches.window)) {
    for (const candidate of candidates) hold(candidate, ['OUTSIDE_WINDOW']);
    return { create: [], held, passReasons: ['OUTSIDE_WINDOW'] };
  }

  const ctx = {
    recentItems: input.history.filter((entry) => entry.createdAt.getTime() > now.getTime() - 7 * 86_400_000).length,
    kinds: new Map([...input.kindStats].map(([key, stat]) => [key, { dismissStreak: stat.dismissStreak, shown: stat.shown, opened: stat.opened, daysSinceOpen: stat.daysSinceOpen }])),
  };

  const survivors: Ranked[] = [];
  const followUps = new Map<string, boolean>();
  for (const candidate of candidates) {
    if (!input.switches.kinds.has(candidate.kind)) { hold(candidate, ['KIND_OFF']); continue; }
    const support = checkSupport(candidate.support, candidate.supportClass, input.states);
    if (!support.valid) { hold(candidate, [supportCode(support.reason)]); continue; }
    if (candidate.validUntil.getTime() <= now.getTime()) { hold(candidate, ['EXPIRED']); continue; }
    if (candidate.validFrom.getTime() > now.getTime()) { hold(candidate, ['NOT_YET_VALID']); continue; }
    const guardReasons = guard(candidate, input.context, now, cfg);
    if (guardReasons.length > 0) { hold(candidate, guardReasons); continue; }
    if (touchesSafety(candidate, input.safetyRefs)) { hold(candidate, ['SAFETY_HANDOFF']); continue; }
    if (isPaused(input.kindStats.get(candidate.kind), now)) { hold(candidate, ['KIND_PAUSED']); continue; }
    if (KINDS[candidate.kind].threadable) {
      const verdict = threadDecision(input.threads.get(candidate.threadKey) ?? [], candidate, now, cfg);
      if (!verdict.allowed) { hold(candidate, [verdict.reason]); continue; }
      followUps.set(candidate.dedupeKey, verdict.followUp);
    } else if ((input.threads.get(candidate.threadKey) ?? []).some((item) => item.dedupeKey === candidate.dedupeKey)) {
      hold(candidate, ['DUPLICATE']);
      continue;
    }
    const ranked = rank(candidate, ctx, cfg);
    if (!isMeaningful(ranked, cfg)) { hold(candidate, ['LOW_VALUE']); continue; }
    survivors.push(ranked);
  }

  survivors.sort(byRank);
  const caps = input.lookNow
    ? { open: true, reasons: [] as never[], remainingToday: cfg.thresholds.lookNowPerDay, remainingThisWeek: cfg.thresholds.lookNowPerDay }
    : capStatus(input.history, now, input.timeZone, cfg);
  const selection = selectWithinBudget(survivors, caps, input.lookNow ? { ...cfg, caps: { ...cfg.caps, perRun: cfg.thresholds.lookNowPerDay } } as PolicyConfig : cfg);
  for (const item of selection.notChosen) hold(item.ranked.candidate, item.reasons);

  const create: Created[] = selection.chosen.map((ranked) => ({
    candidate: ranked.candidate,
    ranked,
    delivery: input.lookNow ? 'IN_APP' : chooseDelivery(ranked.candidate, input.context, input.switches.notifyKinds, input.switches.digest),
    reasonCodes: ranked.reasons,
    followUp: followUps.get(ranked.candidate.dedupeKey) ?? false,
  }));
  return { create, held, passReasons: [] };
}

const supportCode = (reason: SupportFailure): string => reason;

/** Why an item already shown must be taken back, or null when it stands (D4, D26). Asked at the daily pass, on an event, and when she opens it. */
export function shouldWithdraw(
  item: { support: Candidate['support']; supportClass: Candidate['supportClass']; validUntil: Date; kind: KindKey; sensitivity: Candidate['sensitivity']; domain: Candidate['domain']; tone: Candidate['tone']; needsDomains: Candidate['needsDomains'] },
  states: ReadonlyMap<string, RefState>,
  context: ContextFacts,
  safetyRefs: ReadonlySet<string>,
  now: Date,
  cfg: PolicyConfig,
): string | null {
  const support = checkSupport(item.support, item.supportClass, states);
  if (!support.valid) return support.reason;
  if (item.validUntil.getTime() <= now.getTime()) return 'EXPIRED';
  if (touchesSafety(item, safetyRefs)) return 'SAFETY_HANDOFF';
  const reasons = guard(item as unknown as Candidate, context, now, cfg).filter((reason) => reason !== 'SAFETY_HOLD' && reason !== 'CRISIS_HOLD');
  if (reasons.length > 0) return reasons[0] as string;
  return null;
}
