import { KEPT_DAYS, REVERT_QUICK_DAYS, dayNumber } from '../experience/outcome-math.js';

/**
 * How well personalisation works, as plain arithmetic (M14.3 D3, D4, D6). Pure: no database. Women are named only inside the input rows;
 * **nothing returned names one**, and a cell built from fewer than the floor is never shown (D4).
 */

/** Draft DD-032a: the smallest group a figure may describe. Below it the figure is withheld, never rounded or estimated. */
export const FLOOR = 5;

/** Draft recommendation limits (D6). Advisory only: nothing here changes a threshold. */
export const RECOMMENDATION_LIMITS = {
  /** More than this share of automatic changes undone within 7 days: raise the margin. */
  revertRaisePct: 20,
  /** Fewer than this share undone, and enough said helpful: the margin could be lowered by a person. */
  revertLowerPct: 5,
  helpfulLowerPct: 70,
  /** More than this share of answers "not helpful": ask for more days of evidence. */
  notHelpfulRaisePct: 30,
  /** More than this share of women who said no once said no again to the same setting within 30 days: lengthen the quiet period. */
  repeatNoRaisePct: 25,
} as const;

export interface OutcomeRow {
  userId: string;
  changeId: string;
  key: string;
  how: string;
  appliedOn: Date;
  shareBeforePct: number | null;
  shareAfterPct: number | null;
  revertedOn: Date | null;
}
export interface FeedbackRow { userId: string; changeId: string; key: string; verdict: 'HELPFUL' | 'NOT_HELPFUL' }

export type CellReason = 'TOO_FEW' | 'NO_DATA';
export interface Cell { women: number; value: number | null; reason: CellReason | null }

export const METRICS = [
  'SET_BY_HER', 'AUTO_APPLIED', 'ACCEPTED', 'REJECTED', 'REVERTED_7D', 'REVERTED_30D', 'KEPT_30D',
  'HELPFUL_PCT', 'EASE_POINTS', 'LAYOUT_RETENTION_DAYS', 'PREFERRED_INPUT_SHARE_PCT',
] as const;
export type MetricName = (typeof METRICS)[number];

/** The one place a figure is made public: with fewer than the floor of women it is withheld. */
export function cell(women: number, value: number | null): Cell {
  if (women <= 0 || value === null) return { women, value: null, reason: women > 0 && women < FLOOR ? 'TOO_FEW' : 'NO_DATA' };
  if (women < FLOOR) return { women, value: null, reason: 'TOO_FEW' };
  return { women, value, reason: null };
}

const distinct = (rows: ReadonlyArray<{ userId: string }>): number => new Set(rows.map((row) => row.userId)).size;
const mean = (values: number[]): number | null => (values.length === 0 ? null : Math.round(values.reduce((a, b) => a + b, 0) / values.length));
const pct = (part: number, whole: number): number | null => (whole <= 0 ? null : Math.round((part / whole) * 100));
const daysBetween = (from: Date, to: Date): number => dayNumber(to) - dayNumber(from);

const ENGINE_OR_SUGGESTION = new Set(['AUTO_APPLIED', 'ACCEPTED']);

/** Every metric of one scope (a key, or all of them) for outcomes already restricted to counted women and the period. */
export function metricsOf(outcomes: readonly OutcomeRow[], feedback: readonly FeedbackRow[], now: Date): Record<MetricName, Cell> {
  const by = (how: string) => outcomes.filter((row) => row.how === how);
  const applied = outcomes.filter((row) => ENGINE_OR_SUGGESTION.has(row.how));
  const count = (rows: readonly OutcomeRow[]): Cell => cell(distinct(rows), rows.length);

  const revertedWithin = (days: number) => applied.filter((row) => row.revertedOn && daysBetween(row.appliedOn, row.revertedOn) <= days);
  // only changes old enough to have been judged against the window are counted in "kept"
  const aged = applied.filter((row) => daysBetween(row.appliedOn, now) >= KEPT_DAYS);
  const kept = aged.filter((row) => !row.revertedOn || daysBetween(row.appliedOn, row.revertedOn) > KEPT_DAYS);

  const answered = feedback;
  const helpful = answered.filter((row) => row.verdict === 'HELPFUL');

  const eased = outcomes.filter((row) => row.shareBeforePct !== null && row.shareAfterPct !== null);
  const layouts = outcomes.filter((row) => row.key === 'dashboard.layout' && row.how !== 'REJECTED' && row.how !== 'CLEARED' && row.how !== 'RESET');
  const inputs = outcomes.filter((row) => row.key === 'input.preferred' && row.shareAfterPct !== null);

  return {
    SET_BY_HER: count(by('SET_BY_HER')),
    AUTO_APPLIED: count(by('AUTO_APPLIED')),
    ACCEPTED: count(by('ACCEPTED')),
    REJECTED: count(by('REJECTED')),
    REVERTED_7D: count(revertedWithin(REVERT_QUICK_DAYS)),
    REVERTED_30D: count(revertedWithin(KEPT_DAYS)),
    KEPT_30D: cell(distinct(aged), kept.length === 0 && aged.length === 0 ? null : kept.length),
    HELPFUL_PCT: cell(distinct(answered), pct(helpful.length, answered.length)),
    EASE_POINTS: cell(distinct(eased), mean(eased.map((row) => (row.shareAfterPct as number) - (row.shareBeforePct as number)))),
    LAYOUT_RETENTION_DAYS: cell(distinct(layouts), mean(layouts.map((row) => (row.revertedOn ? daysBetween(row.appliedOn, row.revertedOn) : daysBetween(row.appliedOn, now))))),
    PREFERRED_INPUT_SHARE_PCT: cell(distinct(inputs), mean(inputs.map((row) => row.shareAfterPct as number))),
  };
}

export type Advice = 'RAISE' | 'KEEP' | 'MAY_LOWER' | 'INSUFFICIENT_DATA';
export interface Recommendation {
  threshold: 'margin' | 'minDays' | 'quietDays';
  current: string;
  advice: Advice;
  because: string;
  observed: number | null;
  women: number;
  status: 'ADVISORY_NOTHING_CHANGED';
}

/**
 * For each draft threshold of M14.2, what the observed outcomes say (PAH-025). It **recommends only**: nothing is tuned, so a woman's
 * experience never shifts because an evaluation ran. Too few women: "insufficient data", never a guess.
 */
export function recommend(outcomes: readonly OutcomeRow[], feedback: readonly FeedbackRow[], current: { margin: number; minDays: number; quietDays: number }): Recommendation[] {
  const L = RECOMMENDATION_LIMITS;
  const auto = outcomes.filter((row) => row.how === 'AUTO_APPLIED');
  const quick = auto.filter((row) => row.revertedOn && daysBetween(row.appliedOn, row.revertedOn) <= REVERT_QUICK_DAYS);
  const autoWomen = distinct(auto);
  const revertPct = pct(quick.length, auto.length);

  const autoIds = new Set(auto.map((row) => row.changeId));
  const autoAnswers = feedback.filter((row) => autoIds.has(row.changeId));
  const notHelpfulPct = pct(autoAnswers.filter((row) => row.verdict === 'NOT_HELPFUL').length, autoAnswers.length);
  const answerWomen = distinct(autoAnswers);

  // women who said no (rejected or undid) a key and then did so again for the same key within the quiet period
  const nos = outcomes.filter((row) => row.how === 'REJECTED' || row.how === 'REVERTED');
  const byWomanKey = new Map<string, Date[]>();
  for (const row of nos) byWomanKey.set(`${row.userId}|${row.key}`, [...(byWomanKey.get(`${row.userId}|${row.key}`) ?? []), row.appliedOn]);
  const noWomen = new Set(nos.map((row) => row.userId));
  const repeated = new Set<string>();
  for (const [id, days] of byWomanKey) {
    const sorted = [...days].sort((a, b) => a.getTime() - b.getTime());
    for (let i = 1; i < sorted.length; i += 1) if (daysBetween(sorted[i - 1] as Date, sorted[i] as Date) <= current.quietDays) repeated.add(id.split('|')[0] as string);
  }
  const repeatPct = pct(repeated.size, noWomen.size);

  const make = (threshold: Recommendation['threshold'], now: string, women: number, observed: number | null, advice: Advice, because: string): Recommendation =>
    women < FLOOR || observed === null
      ? { threshold, current: now, advice: 'INSUFFICIENT_DATA', because: `Fewer than ${FLOOR} women, or nothing observed yet: no recommendation.`, observed: null, women, status: 'ADVISORY_NOTHING_CHANGED' }
      : { threshold, current: now, advice, because, observed, women, status: 'ADVISORY_NOTHING_CHANGED' };

  const helpfulAll = pct(feedback.filter((row) => row.verdict === 'HELPFUL').length, feedback.length);
  const marginAdvice: Advice = revertPct !== null && revertPct > L.revertRaisePct ? 'RAISE' : revertPct !== null && revertPct < L.revertLowerPct && helpfulAll !== null && helpfulAll >= L.helpfulLowerPct ? 'MAY_LOWER' : 'KEEP';

  return [
    make('margin', `${Math.round(current.margin * 100)} points`, autoWomen, revertPct, marginAdvice,
      `${revertPct}% of automatic changes were undone within ${REVERT_QUICK_DAYS} days (raise above ${L.revertRaisePct}%).`),
    make('minDays', `${current.minDays} of 30 days`, answerWomen, notHelpfulPct, notHelpfulPct !== null && notHelpfulPct > L.notHelpfulRaisePct ? 'RAISE' : 'KEEP',
      `${notHelpfulPct}% of answers about automatic changes said not helpful (ask for more days above ${L.notHelpfulRaisePct}%).`),
    make('quietDays', `${current.quietDays} days`, noWomen.size, repeatPct, repeatPct !== null && repeatPct > L.repeatNoRaisePct ? 'RAISE' : 'KEEP',
      `${repeatPct}% of women who said no to a setting said no to it again within ${current.quietDays} days (lengthen above ${L.repeatNoRaisePct}%).`),
  ];
}
