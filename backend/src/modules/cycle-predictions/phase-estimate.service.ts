import { Injectable, NotFoundException } from '@nestjs/common';

import { serializeCalendarDate } from '../../common/utils/calendar-date.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { RuleRegistryService } from '../governance/rules/rule-registry.service.js';
import type { JsonValue } from '../findings/analysis-definition.js';
import { FERTILITY_RULE_KEY, parseFertilityParameters } from '../reproductive-analysis/fertility-parameters.js';
import { FirstEstimateService, type FirstEstimateStatus } from './first-estimate.service.js';

/** Period days assumed when she has not said when this period ended. A demonstration choice, not reviewed by a clinician. */
export const ASSUMED_PERIOD_DAYS = 5;

export type EstimatedPhase = 'MENSTRUAL' | 'FOLLICULAR' | 'OVULATORY' | 'LUTEAL';

export interface PhaseRange {
  phase: EstimatedPhase;
  from: string;
  to: string;
}

export interface PhaseEstimate {
  status: FirstEstimateStatus | 'NO_METHOD';
  today: EstimatedPhase | null;
  cycleDay: number | null;
  ranges: PhaseRange[];
  message: string;
}

const DAY = 86_400_000;
const ESTIMATE_MESSAGE =
  'A guess at your phase from one period date and the cycle length you told us. It is a demonstration, not clinically reviewed. Do not rely on it for contraception or for planning a pregnancy.';

/**
 * The phase she might be in, for a woman with too little history for a prediction (owner decision, 2026-12-24). It is offered only when the
 * first estimate is (demonstration, consent, not pregnant, no hormonal contraception, a length **she** said). The luteal length and its spread
 * come from the approved fertility-method rule, never from this code; with no such rule there is no phase. Nothing is stored.
 */
@Injectable()
export class PhaseEstimateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly firstEstimates: FirstEstimateService,
    private readonly rules: RuleRegistryService,
  ) {}

  protected today(): string {
    return new Date().toISOString().slice(0, 10);
  }

  async get(userId: string): Promise<PhaseEstimate> {
    const first = await this.firstEstimates.get(userId);
    const none = (status: PhaseEstimate['status'], message: string): PhaseEstimate => ({ status, today: null, cycleDay: first.cycleDay, ranges: [], message });
    if (first.status !== 'ESTIMATE') return none(first.status, first.message);

    const parameters = await this.parameters();
    const [latest, history] = await Promise.all([
      this.prisma.cycleRecord.findFirst({
        where: { userId, duplicateOfId: null, periodStart: { lte: new Date(`${this.today()}T00:00:00.000Z`) } },
        select: { periodStart: true, periodEnd: true },
        orderBy: { periodStart: 'desc' },
      }),
      this.prisma.reproductiveHistory.findUnique({ where: { userId }, select: { usualCycleLengthDays: true } }),
    ]);
    const length = history?.usualCycleLengthDays;
    if (!parameters || !latest || !length || length <= parameters.luteal_phase_days) return none('NO_METHOD', 'A phase is not estimated here.');

    const start = Date.parse(`${serializeCalendarDate(latest.periodStart)}T00:00:00.000Z`);
    const periodDays = latest.periodEnd
      ? Math.round((Date.parse(`${serializeCalendarDate(latest.periodEnd)}T00:00:00.000Z`) - start) / DAY) + 1
      : ASSUMED_PERIOD_DAYS;
    // Offsets from the period start: day 0 is the first day; the next period is expected at `length`.
    const ovulation = length - parameters.luteal_phase_days;
    const spread = parameters.luteal_phase_spread_days;
    const bounds: [EstimatedPhase, number, number][] = [
      ['MENSTRUAL', 0, Math.min(periodDays, length) - 1],
      ['FOLLICULAR', periodDays, ovulation - spread - 1],
      ['OVULATORY', Math.max(periodDays, ovulation - spread), Math.min(length - 1, ovulation + spread)],
      ['LUTEAL', Math.max(periodDays, ovulation + spread + 1), length - 1],
    ];
    const iso = (offset: number) => new Date(start + offset * DAY).toISOString().slice(0, 10);
    const ranges = bounds.filter(([, from, to]) => to >= from).map(([phase, from, to]) => ({ phase, from: iso(from), to: iso(to) }));
    const todayIso = this.today();
    return {
      status: 'ESTIMATE',
      today: ranges.find((range) => range.from <= todayIso && todayIso <= range.to)?.phase ?? null,
      cycleDay: first.cycleDay,
      ranges,
      message: ESTIMATE_MESSAGE,
    };
  }

  /** The numbers of the approved rule, or null: an absent or unusable rule means no phase. */
  private async parameters() {
    try {
      const rule = await this.rules.latestApproved(FERTILITY_RULE_KEY);
      if (rule.kind !== 'CALCULATION_METHOD') return null;
      return parseFertilityParameters(rule.parameters as JsonValue);
    } catch (error) {
      if (error instanceof NotFoundException || (error as Error).message?.startsWith('FERTILITY_RULE_PARAMETERS_INVALID')) return null;
      throw error;
    }
  }
}
