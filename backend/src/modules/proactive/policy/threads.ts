import type { Candidate, SupportRef } from '../candidate.js';
import { refKey } from '../candidate.js';
import type { PolicyConfig } from './config.js';

export type ThreadStatus = 'NEW' | 'SEEN' | 'OPENED' | 'DISMISSED' | 'SNOOZED' | 'WITHDRAWN' | 'EXPIRED';

export interface ThreadItem {
  dedupeKey: string;
  status: ThreadStatus;
  createdAt: Date;
  dismissedAt: Date | null;
  support: readonly SupportRef[];
  validUntil: Date;
}

export type ThreadVerdict =
  | { allowed: true; followUp: boolean; followUpNumber: number }
  | { allowed: false; reason: 'DUPLICATE' | 'THREAD_ACTIVE' | 'THREAD_CLOSED' | 'FOLLOW_UP_LIMIT' | 'FOLLOW_UP_TOO_SOON' | 'SAME_INPUT' };

const DAY = 86_400_000;
const ACTIVE: ReadonlySet<ThreadStatus> = new Set(['NEW', 'SEEN', 'OPENED', 'SNOOZED']);

/**
 * One continuing conversation, not repeated alerts (M14.4 D22, PRO-055). Items about one subject form a thread: a new one needs new
 * support, comes only after the one before has ended, waits 14 days for a first follow-up and 28 for a second, never makes a third, and a
 * thread she dismissed twice in a row stays closed for 90 days. Pure: the history is passed in.
 */
export function threadDecision(thread: readonly ThreadItem[], candidate: Candidate, now: Date, cfg: PolicyConfig): ThreadVerdict {
  if (thread.some((item) => item.dedupeKey === candidate.dedupeKey)) return { allowed: false, reason: 'DUPLICATE' };
  if (thread.length === 0) return { allowed: true, followUp: false, followUpNumber: 0 };
  const sorted = [...thread].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const last = sorted[sorted.length - 1] as ThreadItem;
  if (ACTIVE.has(last.status) && last.validUntil.getTime() > now.getTime()) return { allowed: false, reason: 'THREAD_ACTIVE' };

  const lastTwo = sorted.slice(-2);
  if (lastTwo.length === 2 && lastTwo.every((item) => item.status === 'DISMISSED')) {
    const at = (last.dismissedAt ?? last.createdAt).getTime();
    if (now.getTime() - at < cfg.threads.closeDaysAfterDismissals * DAY) return { allowed: false, reason: 'THREAD_CLOSED' };
  }
  const followUps = sorted.length; // the first item is not a follow-up; every later one is
  if (followUps > cfg.threads.maxFollowUps) return { allowed: false, reason: 'FOLLOW_UP_LIMIT' };
  const wait = followUps === 1 ? cfg.threads.firstFollowUpDays : cfg.threads.secondFollowUpDays;
  if (now.getTime() - last.createdAt.getTime() < wait * DAY) return { allowed: false, reason: 'FOLLOW_UP_TOO_SOON' };
  // a follow-up needs something new to rest on: at least one reference the earlier items did not have
  const before = new Set(sorted.flatMap((item) => item.support.map(refKey)));
  if (candidate.support.every((ref) => before.has(refKey(ref)))) return { allowed: false, reason: 'SAME_INPUT' };
  return { allowed: true, followUp: true, followUpNumber: followUps };
}

export type ChangeCode = 'MORE' | 'FEWER' | 'ABOUT_THE_SAME' | 'NOT_ENOUGH_RECORDS';

/** What changed between the last look and this one, in neutral words, never better or worse (D22). `count` of `of` days (or records). */
export function describeChange(previous: { count: number; of: number }, current: { count: number; of: number }, cfg: PolicyConfig): ChangeCode {
  if (previous.of < cfg.threads.changeMinRecords || current.of < cfg.threads.changeMinRecords) return 'NOT_ENOUGH_RECORDS';
  const before = (previous.count / previous.of) * 100;
  const after = (current.count / current.of) * 100;
  const difference = after - before;
  if (Math.abs(difference) < cfg.threads.changeMinPoints) return 'ABOUT_THE_SAME';
  return difference > 0 ? 'MORE' : 'FEWER';
}
