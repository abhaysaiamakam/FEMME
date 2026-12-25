import type { Candidate } from '../candidate.js';
import { DOMAINS } from '../domain-registry.js';
import { KINDS, type KindKey, type SensitivityTag } from '../proactive-kinds.js';
import type { PolicyConfig } from './config.js';

/** What the engine knows about her situation, as facts about dates and states (never values). */
export interface ContextFacts {
  /** Whether the subject is she herself: nothing here is about a dependent (D30). */
  subjectIsSelf: boolean;
  /** When an ongoing pregnancy ended and whether in a birth, or when a loss was recorded. */
  pregnancyEnd: { at: Date; birth: boolean } | null;
  /** When she said she stopped trying to conceive. */
  stoppedTryingAt: Date | null;
  /** Whether she made a periods-stopped statement. */
  periodsStopped: boolean;
  lastSafetyNoticeAt: Date | null;
  lastCrisisAt: Date | null;
  /** The module keys she has enabled. */
  modulesEnabled: ReadonlySet<string>;
  /** Her discreet switch: no proactive push or email at all (D30). */
  discreet: boolean;
  /** Kinds for which she allowed a notification even though they are sensitive. */
  sensitiveNotifyAllowed: ReadonlySet<KindKey>;
}

export type GuardReason =
  | 'SUBJECT_NOT_SELF' | 'SAFETY_HOLD' | 'CRISIS_HOLD' | 'CONTEXT_PREGNANCY_ENDED' | 'CONTEXT_NOT_TRYING' | 'CONTEXT_PERIODS_STOPPED'
  | 'MODULE_NOT_ENABLED' | 'DOMAIN_NOT_AVAILABLE' | 'TONE_NOT_ALLOWED';

const HOUR = 3_600_000;
const DAY = 86_400_000;
const PREGNANCY_FAMILY: readonly SensitivityTag[] = ['PREGNANCY', 'FERTILITY', 'POSTPARTUM', 'BABY'];

/**
 * The context guard (M14.4 D30, D31; PRO-062, PRO-063). Every reason here **suppresses** the candidate and is kept as a code, so that
 * "why nothing today" can be answered. The rules protect the moments an unasked message hurts most: after a loss, when she stopped trying,
 * after a safety notice or a crisis, and for anything not about herself.
 */
export function guard(candidate: Candidate, facts: ContextFacts, now: Date, cfg: PolicyConfig): GuardReason[] {
  const out: GuardReason[] = [];
  const spec = KINDS[candidate.kind];
  if (!facts.subjectIsSelf) out.push('SUBJECT_NOT_SELF');

  if (spec.requiresModule.length > 0 && !spec.requiresModule.some((key) => facts.modulesEnabled.has(key))) out.push('MODULE_NOT_ENABLED');

  for (const key of [candidate.domain, ...candidate.needsDomains]) {
    const domain = DOMAINS[key];
    if (!domain || domain.status === 'HOOK' && domain.consentPurpose === null) out.push('DOMAIN_NOT_AVAILABLE');
  }
  const domain = DOMAINS[candidate.domain];
  if (domain && !domain.tones.includes(candidate.tone)) out.push('TONE_NOT_ALLOWED');
  if (domain && !domain.healthKindsAllowed && spec.healthTagged) out.push('TONE_NOT_ALLOWED');

  if (facts.lastSafetyNoticeAt && now.getTime() - facts.lastSafetyNoticeAt.getTime() < cfg.holds.safetyHours * HOUR) out.push('SAFETY_HOLD');
  if (facts.lastCrisisAt && now.getTime() - facts.lastCrisisAt.getTime() < cfg.holds.crisisMoodDays * DAY) {
    if (candidate.sensitivity.includes('MOOD') || candidate.domain === 'BEHAVIOUR') out.push('CRISIS_HOLD');
  }

  const inFamily = candidate.sensitivity.some((tag) => PREGNANCY_FAMILY.includes(tag));
  if (facts.pregnancyEnd && inFamily) {
    const sinceEnd = now.getTime() - facts.pregnancyEnd.at.getTime();
    if (facts.pregnancyEnd.birth) {
      // after a birth only what belongs to the pregnancy itself is over; postpartum and baby remain relevant
      if (candidate.sensitivity.includes('PREGNANCY')) out.push('CONTEXT_PREGNANCY_ENDED');
    } else if (sinceEnd < cfg.holds.pregnancyEndedDays * DAY) {
      out.push('CONTEXT_PREGNANCY_ENDED');
    }
  }
  if (facts.stoppedTryingAt && candidate.sensitivity.includes('FERTILITY')) out.push('CONTEXT_NOT_TRYING');
  if (facts.periodsStopped && candidate.kind === 'UPCOMING_EXPECTED') out.push('CONTEXT_PERIODS_STOPPED');
  return [...new Set(out)];
}

export type Delivery = 'IN_APP' | 'NOTIFY' | 'DIGEST';

/**
 * How an item reaches her (D7, D27, D30). In the inbox unless she turned on notifications for that kind; **a sensitive item is in-app only
 * unless she allowed a notification for that kind**; discreet mode removes every push and email. A digest holds several for one pointer.
 */
export function chooseDelivery(candidate: Candidate, facts: ContextFacts, notifyKinds: ReadonlySet<KindKey>, digest: 'EACH' | 'DAILY' | 'WEEKLY'): Delivery {
  if (facts.discreet) return 'IN_APP';
  if (!notifyKinds.has(candidate.kind)) return 'IN_APP';
  if (candidate.sensitivity.length > 0 && !facts.sensitiveNotifyAllowed.has(candidate.kind)) return 'IN_APP';
  return digest === 'EACH' ? 'NOTIFY' : 'DIGEST';
}
