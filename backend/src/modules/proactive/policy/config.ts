/**
 * The engine's numbers, in one versioned place (M14.4 D6, D20, D38; PRO-053). **Draft defaults for DD-033**, approved by the owner on
 * 2026-12-20 for the demonstration, not clinically reviewed, and about nothing in her health. Changing any value means a new
 * `POLICY_VERSION`: every decision records the version that made it, and the previous version stays selectable (rollback).
 */
export const POLICY_VERSION = 'proactive-policy/1';

export interface PolicyConfig {
  version: string;
  caps: { perDay: number; perWeek: number; gapHours: number; perRun: number };
  pause: { dismissStreak: number; days: number };
  holds: { safetyHours: number; crisisMoodDays: number; pregnancyEndedDays: number };
  window: { startHour: number; endHour: number };
  threads: { maxFollowUps: number; firstFollowUpDays: number; secondFollowUpDays: number; closeDaysAfterDismissals: number; changeMinPoints: number; changeMinRecords: number };
  thresholds: { episodeOpenDays: number; cycleOpenDays: number; documentReviewPendingDays: number; medicationListCheckDays: number; lookNowPerDay: number };
  /** Asking for an approved analysis when her records look enough and no current finding exists (D21): how many, how often, and the whole service's budget per day. */
  analysis: { perRun: number; repeatDays: number; dailyBudget: number };
  rank: { weights: { strength: number; novelty: number; actionability: number; recency: number }; recencyPerDay: number; minScore: number; cost: { perRecentItem: number; maxLoad: number; perDismissInRow: number; maxFatigue: number; lowOpenRate: number; noRecentOpen: number } };
}

export const POLICY: PolicyConfig = {
  version: POLICY_VERSION,
  caps: {
    /** At most this many items in her own calendar day, and in any rolling 7 days, and this many hours apart. */
    perDay: 1,
    perWeek: 2,
    gapHours: 48,
    /** Items one pass may create at most. */
    perRun: 1,
  },
  pause: {
    /** Dismissals in a row, without opening one, that pause the kind, and for how long. */
    dismissStreak: 3,
    days: 30,
  },
  holds: {
    /** After a safety notice, no engagement item for this long; after a crisis event, none about mood or behaviour for longer. */
    safetyHours: 24,
    crisisMoodDays: 7,
    /** After a pregnancy ends otherwise than in a birth, or a loss is recorded, no pregnancy, fertility, postpartum or baby item. */
    pregnancyEndedDays: 30,
  },
  window: {
    /** Her local hours in which an item may be created (D25). */
    startHour: 9,
    endHour: 12,
  },
  threads: {
    maxFollowUps: 2,
    /** Days after the previous item before a first and a second follow-up. */
    firstFollowUpDays: 14,
    secondFollowUpDays: 28,
    /** Two dismissals in a row close the thread for this long. */
    closeDaysAfterDismissals: 90,
    /** The smallest change in the share of days with an entry that is called a change, in percentage points, and the fewest records to say anything. */
    changeMinPoints: 10,
    changeMinRecords: 5,
  },
  thresholds: {
    episodeOpenDays: 3,
    cycleOpenDays: 14,
    documentReviewPendingDays: 3,
    medicationListCheckDays: 90,
    lookNowPerDay: 5,
  },
  analysis: { perRun: 2, repeatDays: 7, dailyBudget: 300 },
  rank: {
    /** Whole-number weights of the benefit, adding to 100. */
    weights: { strength: 35, novelty: 25, actionability: 25, recency: 15 },
    /** Recency falls this many points a day. */
    recencyPerDay: 5,
    /** Below this a candidate is not meaningful enough to raise (PRO-045: limited to meaningful observations). */
    minScore: 30,
    cost: { perRecentItem: 10, maxLoad: 30, perDismissInRow: 10, maxFatigue: 30, lowOpenRate: 15, noRecentOpen: 10 },
  },
};
