import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';

import { parseCalendarDate, serializeCalendarDate } from '../../common/utils/calendar-date.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { Prisma, type ReproductiveObservationType } from '../../generated/prisma/client.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { ConditionCatalogue } from '../condition-modules/condition-catalogue.js';
import { SECTION_TYPES } from '../condition-modules/condition-records.service.js';
import { CycleCalendarService } from '../cycle-calendar/cycle-calendar.service.js';
import { cycleDayCounter } from '../cycle-calendar/cycle-day.js';
import { CyclePredictionsService } from '../cycle-predictions/cycle-predictions.service.js';
import { HealthTimelineService, type TimelineScope } from '../health-timeline/health-timeline.service.js';
import { TIMELINE_DOMAINS, TimelineEventType } from '../health-timeline/timeline.types.js';
import { ModuleSelectionService } from '../onboarding/module-selection.service.js';
import { buildUnitDisplay } from '../units/unit-display.js';
import { loadUnitPreferences } from '../units/unit-preferences.js';
import { FERTILITY_SECTIONS, type FertilitySection } from './dto/fertility-query.dto.js';

type Tx = Prisma.TransactionClient;

export const FERTILITY_SECTION_TYPES: Record<FertilitySection, readonly TimelineEventType[]> = {
  periods: SECTION_TYPES.periods,
  observations: [TimelineEventType.REPRODUCTIVE_OBSERVATION],
  sleep: SECTION_TYPES.sleep,
  activity: SECTION_TYPES.activity,
  food: SECTION_TYPES.food,
  'check-ins': SECTION_TYPES['check-ins'],
  medications: TIMELINE_DOMAINS.medications,
};

/** Observations in one history answer. */
export const HISTORY_LIMIT = 500;

interface Range {
  from?: string;
  to?: string;
}

/**
 * Her fertility view (M7.5, stages A and B). It owns no record, copies nothing and works nothing out beyond the cycle day
 * counted from her recorded periods: no fertile day, temperature shift, peak or chance (D2, V3). Owner only: every query
 * is by the signed-in account.
 */
@Injectable()
export class FertilityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly catalogue: ConditionCatalogue,
    private readonly selection: ModuleSelectionService,
    private readonly timeline: HealthTimelineService,
    private readonly predictions: CyclePredictionsService,
    private readonly calendars: CycleCalendarService,
  ) {}

  protected now(): Date {
    return new Date();
  }

  async overview(userId: string, range: Range) {
    assertRange(range);
    const { fertility } = await this.predictions.getStatus(userId);
    return this.inside(userId, async (tx) => {
      const scopes = FERTILITY_SECTIONS.map((section) => this.scope(section));
      const totals = await this.timeline.scopedCounts(tx, userId, scopes, { ...range, undated: false });
      const sections: Array<{ section: FertilitySection; total: number; latest: unknown }> = [];
      for (const [index, section] of FERTILITY_SECTIONS.entries()) {
        const first = totals[index] ? await this.timeline.scopedPage(tx, userId, scopes[index], { ...range, limit: 1, undated: false }) : null;
        sections.push({ section, total: totals[index], latest: first?.data[0]?.date ?? null });
      }
      // The gate that already exists: inactive while no method is approved (REP-041).
      return { ...this.header(range), estimates: { state: fertility.state, reasons: fertility.reasons }, sections };
    });
  }

  async section(userId: string, section: FertilitySection, query: Range & { cursor?: string; limit?: number; undated?: boolean }) {
    assertRange(query);
    return this.inside(userId, async (tx) => {
      const page = await this.timeline.scopedPage(tx, userId, this.scope(section), { ...query, limit: query.limit ?? 30, undated: query.undated === true });
      return { ...this.header(query), section, data: page.data, nextCursor: page.nextCursor };
    });
  }

  /** Basal body temperature as she entered it, with her unit for display and the cycle day (FER-005, V2, V5). No shift. */
  async temperature(userId: string, range: Range) {
    const history = await this.history(userId, 'BASAL_BODY_TEMPERATURE', range);
    return { ...history, shiftMarking: 'NOT_AVAILABLE_NO_APPROVED_METHOD' as const };
  }

  /** One kind of observation, oldest first, each with its cycle day (FER-006, 007, 008, 011). */
  async history(userId: string, type: ReproductiveObservationType, range: Range) {
    assertRange(range);
    return this.inside(userId, async (tx) => {
      const window = {
        ...(range.from ? { gte: parseCalendarDate(range.from, 'from')! } : {}),
        ...(range.to ? { lte: parseCalendarDate(range.to, 'to')! } : {}),
      };
      const where: Prisma.ReproductiveObservationWhereInput = { userId, type, verification: { not: 'REJECTED' }, ...(Object.keys(window).length ? { observedOn: window } : {}) };
      const total = await tx.reproductiveObservation.count({ where });
      // the newest are kept when there are more than one answer holds
      const rows = (await tx.reproductiveObservation.findMany({ where, orderBy: [{ observedOn: 'desc' }, { id: 'desc' }], take: HISTORY_LIMIT })).reverse();
      const cycleDay = await this.cycleDays(tx, userId);
      const preferences = await loadUnitPreferences(tx, userId);
      return {
        ...this.header(range),
        type,
        total,
        truncated: total - rows.length,
        data: rows.map((row) => {
          const day = serializeCalendarDate(row.observedOn)!;
          const counted = cycleDay(day);
          const value = row.numericValue?.toString() ?? null;
          const unit = row.temperatureUnit === null ? null : row.temperatureUnit === 'CELSIUS' ? 'Cel' : '[degF]';
          return {
            id: row.id,
            observedOn: day,
            observedAt: row.observedAt,
            cycleDay: counted.cycleDay,
            periodStart: counted.periodStart,
            cycleDayUnknown: counted.reason,
            valueCode: row.valueCode,
            indicatorCode: row.indicatorCode,
            // as she entered it; `display` is only her preferred unit of the same number (V5)
            value,
            unit: row.temperatureUnit,
            display: value === null || unit === null ? null : buildUnitDisplay(value, unit, preferences),
            measurementMethod: row.measurementMethod,
            source: row.source,
            verification: row.verification,
          };
        }),
      };
    });
  }

  /** Her cycle calendar (FER-010): recorded and estimated entries stay different types, as that calendar defines them. */
  async calendar(userId: string, query: { from?: unknown; to?: unknown }) {
    await this.inside(userId, async () => undefined);
    return { ...this.status(), calendar: await this.calendars.getCalendar(userId, query) };
  }

  private async cycleDays(tx: Tx, userId: string) {
    const [starts, preferences, ongoing] = await Promise.all([
      // a period set aside as a duplicate is not a cycle (M2.4)
      tx.cycleRecord.findMany({ where: { userId, duplicateOfId: null, verification: { not: 'REJECTED' } }, select: { id: true, periodStart: true } }),
      tx.userPreferences.findUnique({ where: { userId }, select: { timeZone: true } }),
      tx.pregnancy.count({ where: { userId, status: 'ONGOING' } }),
    ]);
    let today: string;
    try {
      today = new Intl.DateTimeFormat('en-CA', { timeZone: preferences?.timeZone ?? 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(this.now());
    } catch {
      today = this.now().toISOString().slice(0, 10);
    }
    return cycleDayCounter(starts.map((row) => ({ recordId: row.id, start: serializeCalendarDate(row.periodStart)! })), { today, pregnancyOngoing: ongoing > 0 });
  }

  /** Runs `work` for her once the module is open and switched on, and the records are hers to read. */
  private inside<T>(userId: string, work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      if (!(await this.selection.isEnabled(tx, userId, 'fertility'))) throw new NotFoundException('Module not found');
      const decision = await this.accessControl.authorize(tx, {
        actorId: userId, ownerId: userId, resourceType: 'FERTILITY_VIEW', resourceId: userId, action: 'READ',
        requiredScopes: ['REPRODUCTIVE_HEALTH', 'WELLBEING', 'MEDICATIONS'], purpose: 'PERSONAL_HEALTH_MANAGEMENT',
      });
      if (!decision.authorized) throw new ForbiddenException('Unable to access fertility records');
      return work(tx);
    });
  }

  private scope(section: FertilitySection): TimelineScope {
    return { key: `fertility:1:${section}`, types: [...FERTILITY_SECTION_TYPES[section]], where: Prisma.sql`TRUE` };
  }

  private status() {
    return this.catalogue.release('fertility') === 'PREVIEW' ? { reviewStatus: 'NOT_CLINICALLY_REVIEWED' as const } : {};
  }

  private header(range: Range) {
    return { ...this.status(), range: { from: range.from ?? null, to: range.to ?? null } };
  }
}

function assertRange({ from, to }: Range): void {
  if (from !== undefined) parseCalendarDate(from, 'from');
  if (to !== undefined) parseCalendarDate(to, 'to');
  if (from && to && to < from) throw new BadRequestException('to must not be before from');
}
