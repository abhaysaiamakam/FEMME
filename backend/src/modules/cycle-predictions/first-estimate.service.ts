import { Injectable } from '@nestjs/common';

import { serializeCalendarDate } from '../../common/utils/calendar-date.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { ConsentService } from '../consent/consent.service.js';
import { CONSENT_PURPOSES } from '../consent/consent-purposes.js';
import { HORMONAL_METHODS } from '../reproductive-analysis/reproductive-request.js';

/** Period start dates the real prediction needs (three intervals). */
export const STARTS_NEEDED_FOR_PREDICTION = 4;
/** Days either side of the date her own number points to. A demonstration choice, not reviewed by a clinician. */
export const FIRST_ESTIMATE_MARGIN_DAYS = 4;

export type FirstEstimateStatus =
  | 'UNAVAILABLE' | 'CONSENT_NEEDED' | 'NO_PERIOD_RECORDED' | 'USE_PREDICTION' | 'NOT_WHILE_PREGNANT' | 'PERIODS_STOPPED' | 'HORMONAL_CONTRACEPTION'
  | 'NO_USUAL_LENGTH' | 'DATE_PASSED' | 'ESTIMATE';

export interface FirstEstimate {
  status: FirstEstimateStatus;
  periodDatesStillNeeded: number;
  cycleDay: number | null;
  window: { from: string; to: string } | null;
  basis: 'HER_STATED_CYCLE_LENGTH' | null;
  message: string;
}

const DAY = 86_400_000;
const MESSAGES: Readonly<Record<FirstEstimateStatus, string>> = {
  UNAVAILABLE: 'A first estimate is not available here.',
  CONSENT_NEEDED: 'Turn on cycle predictions to see an estimate.',
  NO_PERIOD_RECORDED: 'Add the first day of a period to begin.',
  USE_PREDICTION: 'You have recorded enough periods for a prediction from your own history.',
  NOT_WHILE_PREGNANT: 'No period is estimated during a pregnancy.',
  PERIODS_STOPPED: 'No period is estimated after you said your periods have stopped.',
  HORMONAL_CONTRACEPTION: 'No period is estimated while you use hormonal contraception, which can change bleeding.',
  NO_USUAL_LENGTH: 'Add earlier period dates, or how long your cycle usually is if you know.',
  DATE_PASSED: 'The dates from what you told us have passed. Record your latest period to continue.',
  ESTIMATE: 'A first estimate based only on what you told us, not on your history. It is a demonstration, not clinically reviewed. Do not rely on it for contraception or for planning a pregnancy.',
};

/**
 * A first estimate for a woman with too little history for a prediction (owner decision, 2026-12-23): her latest recorded period start plus the
 * cycle length **she** said, as a window. There is no assumed length, no fertile window and no ovulation day, nothing is stored, and it is offered
 * only in the demonstration (it has had no clinical review).
 */
@Injectable()
export class FirstEstimateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly consent: ConsentService,
  ) {}

  protected today(): string {
    return new Date().toISOString().slice(0, 10);
  }

  async get(userId: string): Promise<FirstEstimate> {
    const answer = (status: FirstEstimateStatus, extra: Partial<FirstEstimate> = {}): FirstEstimate => ({
      status, periodDatesStillNeeded: 0, cycleDay: null, window: null, basis: null, message: MESSAGES[status], ...extra,
    });
    if (process.env.FEMME_DEMO !== 'on') return answer('UNAVAILABLE');
    const purpose = CONSENT_PURPOSES.CYCLE_PREDICTION;
    if (!(await this.consent.checkConsent(userId, purpose.consentType, purpose.key)).authorized) return answer('CONSENT_NEEDED');

    const today = Date.parse(`${this.today()}T00:00:00.000Z`);
    const [records, pregnancy, stopped, contraception, history] = await Promise.all([
      this.prisma.cycleRecord.findMany({ where: { userId, duplicateOfId: null, periodStart: { lte: new Date(today) } }, select: { periodStart: true }, orderBy: { periodStart: 'desc' }, take: STARTS_NEEDED_FOR_PREDICTION * 3 }),
      this.prisma.pregnancy.findFirst({ where: { userId, status: 'ONGOING' }, select: { id: true } }),
      this.prisma.periodsStoppedStatement.findUnique({ where: { userId }, select: { id: true } }),
      this.prisma.contraceptionPeriod.findMany({ where: { userId, isCurrent: true }, select: { method: true } }),
      this.prisma.reproductiveHistory.findUnique({ where: { userId }, select: { usualCycleLengthDays: true } }),
    ]);
    const starts = [...new Set(records.map((record) => serializeCalendarDate(record.periodStart)!))];
    if (pregnancy) return answer('NOT_WHILE_PREGNANT');
    if (stopped) return answer('PERIODS_STOPPED');
    if (starts.length === 0) return answer('NO_PERIOD_RECORDED', { periodDatesStillNeeded: STARTS_NEEDED_FOR_PREDICTION });

    const latest = Date.parse(`${starts[0]}T00:00:00.000Z`);
    const shown = { cycleDay: Math.round((today - latest) / DAY) + 1, periodDatesStillNeeded: Math.max(0, STARTS_NEEDED_FOR_PREDICTION - starts.length) };
    if (starts.length >= STARTS_NEEDED_FOR_PREDICTION) return answer('USE_PREDICTION', shown);
    if (contraception.some((row) => HORMONAL_METHODS.has(row.method))) return answer('HORMONAL_CONTRACEPTION', shown);
    const length = history?.usualCycleLengthDays;
    if (!length) return answer('NO_USUAL_LENGTH', shown);

    const expected = latest + length * DAY;
    const to = expected + FIRST_ESTIMATE_MARGIN_DAYS * DAY;
    if (to < today) return answer('DATE_PASSED', shown);
    const iso = (at: number) => new Date(at).toISOString().slice(0, 10);
    return answer('ESTIMATE', { ...shown, window: { from: iso(expected - FIRST_ESTIMATE_MARGIN_DAYS * DAY), to: iso(to) }, basis: 'HER_STATED_CYCLE_LENGTH' });
  }
}
