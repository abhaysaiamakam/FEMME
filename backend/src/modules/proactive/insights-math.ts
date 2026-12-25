import { cell, FLOOR, type Cell } from '../personalisation/evaluation-math.js';

/**
 * How well the proactive engine works across women, as plain arithmetic (M14.4 D36; PRO-066, and the reminder-usefulness slot of M14.3).
 * Pure. **Aggregates only**: nothing returned names a woman, and a figure for fewer than the floor of women is withheld, never rounded. The
 * figures say what women did with what was shown, not whether anything improved their health.
 */
export interface StatRow { userId: string; kind: string; shown: number; opened: number; acted: number; dismissed: number; snoozed: number; withdrawn: number; paused: boolean }

export const USEFULNESS_METRICS = ['PROACTIVE_OPENED_PCT', 'PROACTIVE_ACTED_PCT', 'PROACTIVE_DISMISSED_PCT', 'PROACTIVE_PAUSED_PCT'] as const;
export type UsefulnessMetric = (typeof USEFULNESS_METRICS)[number];

const pct = (part: number, whole: number): number | null => (whole <= 0 ? null : Math.round((part / whole) * 100));
const sum = (rows: readonly StatRow[], field: 'shown' | 'opened' | 'acted' | 'dismissed'): number => rows.reduce((total, row) => total + row[field], 0);

/** The metrics of one group of rows (all kinds, or one kind). The women counted are those who were shown something. */
export function usefulnessOf(rows: readonly StatRow[]): Record<UsefulnessMetric, Cell> {
  const seen = rows.filter((row) => row.shown > 0);
  const women = new Set(seen.map((row) => row.userId)).size;
  const shown = sum(seen, 'shown');
  const pausedWomen = new Set(seen.filter((row) => row.paused).map((row) => row.userId)).size;
  return {
    PROACTIVE_OPENED_PCT: cell(women, pct(sum(seen, 'opened'), shown)),
    PROACTIVE_ACTED_PCT: cell(women, pct(sum(seen, 'acted'), shown)),
    PROACTIVE_DISMISSED_PCT: cell(women, pct(sum(seen, 'dismissed'), shown)),
    PROACTIVE_PAUSED_PCT: cell(women, pct(pausedWomen, women)),
  };
}

export interface UsefulnessReport {
  floor: number;
  scopes: Array<{ scope: string; metrics: Record<UsefulnessMetric, Cell> }>;
  limits: string[];
}

export function usefulnessReport(rows: readonly StatRow[]): UsefulnessReport {
  const kinds = [...new Set(rows.map((row) => row.kind))].sort();
  return {
    floor: FLOOR,
    scopes: ['ALL', ...kinds].map((kind) => ({ scope: `PROACTIVE:${kind}`, metrics: usefulnessOf(kind === 'ALL' ? rows : rows.filter((row) => row.kind === kind)) })),
    limits: [
      'These figures show what women did with what FEMME pointed out: opened, acted on, dismissed, or paused. They cannot show that anyone\'s health or wellbeing improved.',
      `Any group under ${FLOOR} women is withheld. Several reports over time can still reveal a small change, so staff access stays limited.`,
    ],
  };
}

export interface DecisionRow { policyVersion: string; kind: string; outcome: string; reason: string; count: number; women: number }
export interface DecisionCell { policyVersion: string; kind: string; outcome: string; reason: string; times: number | null; women: number | null; withheld: boolean }

/** The decision log as counts by version, kind, outcome and reason; a cell built from fewer than the floor of women is withheld. */
export function decisionReport(rows: readonly DecisionRow[]): DecisionCell[] {
  return rows
    .map((row) => (row.women < FLOOR ? { ...row, times: null, women: null, withheld: true } : { policyVersion: row.policyVersion, kind: row.kind, outcome: row.outcome, reason: row.reason, times: row.count, women: row.women, withheld: false }))
    .map((row) => ({ policyVersion: row.policyVersion, kind: row.kind, outcome: row.outcome, reason: row.reason, times: row.times, women: row.women, withheld: row.withheld }))
    .sort((a, b) => a.policyVersion.localeCompare(b.policyVersion) || a.kind.localeCompare(b.kind) || a.outcome.localeCompare(b.outcome) || a.reason.localeCompare(b.reason));
}
