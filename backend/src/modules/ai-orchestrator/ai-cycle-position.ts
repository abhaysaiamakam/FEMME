import { PHASE_MAPPING_VERSION, assembleCalendar, type EstimateRow, type PeriodSpan } from '../cycle-calendar/calendar-assembly.js';
import type { SourceRef, Span } from '../cross-condition/dataset.types.js';
import { timeText, type AiFact } from './ai-facts.js';

const REASONS: Record<string, string> = {
  BEFORE_FIRST_RECORDED_PERIOD: 'it is before her first recorded period',
  PERIOD_END_NOT_RECORDED: 'the end of her latest period was not recorded',
  PREGNANCY_ONGOING: 'a pregnancy is recorded as ongoing',
  NO_OVULATION_ESTIMATE_FOR_CYCLE: 'there is no ovulation estimate for this cycle',
  NO_CURRENT_OVULATION_ESTIMATE: 'there is no current ovulation estimate',
  ESTIMATE_INCONSISTENT_WITH_RECORDS: 'the estimate does not fit what she recorded',
  NO_NEXT_PERIOD_ESTIMATE: 'there is no current next-period estimate',
  BEYOND_ESTIMATED_NEXT_PERIOD: 'today is past the estimated next period',
  DATE_NOT_A_DAY: 'the date is not a single day',
  AFTER_TODAY: 'the date is after today',
  BEFORE_FIRST_RECORDED_PERIOD_DAY: 'it is before her first recorded period',
};

/**
 * Where she is in her cycle today (M13.2 amendment 1, D19), worked out by the cycle calendar's **own pure rules** from what she
 * recorded: the cycle day is counted from her latest recorded period start; a phase is given only where the calendar gives one (a
 * recorded period day, or between a recorded period and the next estimated one while a current ovulation estimate and a current
 * next-period estimate exist); **nothing is inferred from a fixed cycle day**; and during an ongoing pregnancy there is none. When it is
 * not known whether a pregnancy is ongoing (she did not allow pregnancy records) no position is given, and that is said.
 * Always worded as an estimate with the mapping version.
 */
export function cyclePositionFact(input: {
  today: string;
  cycles: readonly Span[];
  /** True or false when pregnancy records were read; null when they were not available. */
  pregnancyOngoing: boolean | null;
  pregnancyRef?: SourceRef;
  estimates: readonly EstimateRow[];
}): Omit<AiFact, 'token'> | null {
  const periods: PeriodSpan[] = input.cycles
    .filter((span) => span.domain === 'cycles' && span.start?.precision === 'DAY' && span.start.day)
    .map((span) => ({ recordId: span.source.id, start: span.start!.day!, end: span.end && span.end.precision === 'DAY' ? timeText(span.end) : null }))
    .filter((period) => period.start <= input.today);
  if (periods.length === 0) return null;
  const refOf = (id: string): SourceRef => input.cycles.find((span) => span.source.id === id)?.source ?? { table: 'CycleRecord', id, revision: null };
  const latest = [...periods].sort((a, b) => a.start.localeCompare(b.start) || a.recordId.localeCompare(b.recordId)).at(-1)!;
  const common = { category: 'REPRODUCTIVE' as const, origin: 'DERIVED' as const, rank: 0 as const, domain: 'cycle-position', kind: 'CYCLE_POSITION', when: null, flags: [] as string[] };
  const provenance = { source: 'SYSTEM', verification: 'UNVERIFIED', inputChannel: 'SYSTEM' };
  const rules = [PHASE_MAPPING_VERSION];

  if (input.pregnancyOngoing === null) {
    return { ...common, text: 'Cycle position today: not given, because pregnancy records are not available to FEMME AI and it cannot tell whether a cycle position applies', ref: refOf(latest.recordId), provenance, rules };
  }
  const calendar = assembleCalendar({
    from: input.today, to: input.today, today: input.today, periods, latestPeriodRecordId: latest.recordId, observations: [], estimates: [...input.estimates],
    pregnancyOngoing: input.pregnancyOngoing, periodStarts: periods.map((period) => ({ recordId: period.recordId, start: period.start })),
  });
  const day = calendar.days[0];
  if (input.pregnancyOngoing || calendar.estimatesSuppressed) {
    return { ...common, text: 'Cycle position today: not given while a pregnancy is recorded as ongoing', ref: input.pregnancyRef ?? refOf(latest.recordId), provenance, rules };
  }
  if (day.cycleDay.cycleDay === null) {
    return { ...common, text: `Cycle position today: not known (${REASONS[day.cycleDay.reason] ?? 'it cannot be counted from what she recorded'})`, ref: refOf(latest.recordId), provenance, rules };
  }
  const phase =
    day.phase.label === 'MENSTRUAL' ? 'a recorded period day'
    : day.phase.label === 'UNKNOWN' ? `phase not known: ${REASONS[day.phase.reason ?? ''] ?? 'the records do not say'}`
    : `estimated phase: ${day.phase.label.toLowerCase()}, resting on a current ovulation estimate and a current next-period estimate; no phase length is assumed`;
  return {
    ...common,
    text: `Cycle position today: cycle day ${day.cycleDay.cycleDay} of the cycle that began ${day.cycleDay.periodStart}; ${phase} (an estimate, not a guarantee and not contraception; ${PHASE_MAPPING_VERSION})`,
    ref: refOf(day.cycleDay.periodRecordId),
    provenance,
    rules,
  };
}
