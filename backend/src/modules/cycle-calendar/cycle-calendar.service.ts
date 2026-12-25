import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';

import { serializeCalendarDate } from '../../common/utils/calendar-date.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { recordDateColumnNames, storedDate } from '../health-records/record-dates.js';
import {
  MAX_CALENDAR_DAYS, assembleCalendar, datesBetween,
  type CheckInItem, type EstimateRow, type EstimateType, type ObservationItem, type PeriodSpan, type SymptomItem,
} from './calendar-assembly.js';
import { withdrawnPurposes } from '../consent/withdrawn-purposes.js';
import { calendarDayOf } from './cycle-day.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Years the calendar accepts: the database holds no year 0 and a window of years outside this is not a calendar of her life. */
const FIRST_YEAR = 1900;
const LAST_YEAR = 2200;
const ESTIMATE_ANALYSES = ['cycle-prediction', 'fertility-estimate'] as const;
/** Each recorded list is cut at this many entries, and the response says so. */
export const MAX_RECORDED_ENTRIES = 5000;
/** The columns of one partial date, selected without naming them here. */
const dateColumns = (field: 'started' | 'ended' | 'occurred') => Object.fromEntries(Object.values(recordDateColumnNames(field)).map((column) => [column, true]));

function calendarDate(value: unknown, name: string): string {
  const parsed = typeof value === 'string' && DATE.test(value) ? Date.parse(`${value}T00:00:00Z`) : Number.NaN;
  if (typeof value !== 'string' || Number.isNaN(parsed) || new Date(parsed).toISOString().slice(0, 10) !== value || Number(value.slice(0, 4)) < FIRST_YEAR || Number(value.slice(0, 4)) > LAST_YEAR) {
    throw new BadRequestException(`${name} must be a calendar date (YYYY-MM-DD)`);
  }
  return value;
}

/**
 * Her calendar for a window of at most 366 days (M7.3 REP-006's headless half, REP-042, REP-045): recorded periods and
 * observations, the current estimates, stale estimates listed apart, and a phase label per day. Assembled from her own
 * records and the findings behind her estimates at the moment she asks; nothing is stored. Owner only.
 *
 * M7.4: her symptoms (with pain) and check-ins, and a cycle day per date. Only codes and ratings are read: no name, no
 * description, no note. The journal, sleep, food, drinks and activity are not part of the calendar.
 */
@Injectable()
export class CycleCalendarService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
  ) {}

  protected now(): Date {
    return new Date();
  }

  private localDate(zone: string | null | undefined): { date: string; zone: string } {
    const moment = this.now();
    if (zone) {
      try {
        return { date: new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(moment), zone };
      } catch {
        // an unknown zone falls back to UTC
      }
    }
    return { date: moment.toISOString().slice(0, 10), zone: 'UTC' };
  }

  async getCalendar(userId: string, query: { from?: unknown; to?: unknown; asOf?: unknown }) {
    const from = calendarDate(query.from, 'from');
    const to = calendarDate(query.to, 'to');
    if (to < from) throw new BadRequestException('to must not be before from');
    if (datesBetween(from, to).length > MAX_CALENDAR_DAYS) throw new BadRequestException(`the window must not exceed ${MAX_CALENDAR_DAYS} days`);
    const asOf = query.asOf === undefined ? null : calendarDate(query.asOf, 'asOf');

    const data = await this.prisma.$transaction(async (tx) => {
      const decision = await this.accessControl.authorize(tx, {
        actorId: userId, ownerId: userId, resourceType: 'CYCLE_CALENDAR', resourceId: userId, action: 'READ',
        // Every kind of record shown is named; all are hers.
        requiredScopes: ['REPRODUCTIVE_HEALTH', 'SYMPTOMS', 'WELLBEING'], purpose: 'PERSONAL_HEALTH_MANAGEMENT',
      });
      if (!decision.authorized) throw new ForbiddenException('Unable to access the cycle calendar');

      const notRejected = { verification: { not: 'REJECTED' as const } };
      // A record set aside as a duplicate is not counted or shown here (M2.4).
      const counted = { ...notRejected, duplicateOfId: null };
      // An exact time may fall on a neighbouring day in the zone it is shown in, so the search is two days wider.
      const low = new Date(Date.parse(`${from}T00:00:00Z`) - 2 * 86_400_000);
      const high = new Date(Date.parse(`${to}T00:00:00Z`) + 3 * 86_400_000);
      const [inWindow, before, latest, observations, ongoing, preferences, findings, starts, symptoms, checkIns, bleeding] = await Promise.all([
        tx.cycleRecord.findMany({
          where: { userId, ...counted, periodStart: { lte: new Date(`${to}T00:00:00Z`) }, OR: [{ periodEnd: null }, { periodEnd: { gte: new Date(`${from}T00:00:00Z`) } }] },
          orderBy: [{ periodStart: 'asc' }, { id: 'asc' }], take: 600, select: { id: true, periodStart: true, periodEnd: true },
        }),
        tx.cycleRecord.findFirst({
          where: { userId, ...counted, periodStart: { lt: new Date(`${from}T00:00:00Z`) }, periodEnd: { lt: new Date(`${from}T00:00:00Z`) } },
          orderBy: [{ periodStart: 'desc' }, { id: 'desc' }], select: { id: true, periodStart: true, periodEnd: true },
        }),
        tx.cycleRecord.findFirst({ where: { userId, ...counted }, orderBy: [{ periodStart: 'desc' }, { id: 'desc' }], select: { id: true } }),
        tx.reproductiveObservation.findMany({
          where: { userId, observedOn: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) } },
          orderBy: [{ observedOn: 'asc' }, { id: 'asc' }], take: MAX_RECORDED_ENTRIES + 1, select: { id: true, type: true, valueCode: true, observedOn: true },
        }),
        tx.pregnancy.count({ where: { userId, status: 'ONGOING' } }),
        tx.userPreferences.findUnique({ where: { userId }, select: { timeZone: true } }),
        tx.finding.findMany({
          where: { userId, analysisKey: { in: [...ESTIMATE_ANALYSES] }, subjectKey: '', status: { in: ['CURRENT', 'STALE'] } },
          orderBy: [{ computedAt: 'desc' }, { id: 'desc' }], select: { id: true, analysisKey: true, status: true, staleSince: true },
        }),
        // every start, not only the window's: the cycle day counts from the latest one before each date
        tx.cycleRecord.findMany({ where: { userId, ...counted }, select: { id: true, periodStart: true } }),
        tx.symptomEntry.findMany({
          where: {
            userId,
            ...counted,
            // only a day or an exact time can be placed on a calendar day
            startedPrecision: { in: ['DAY', 'DATETIME'] },
            AND: [
              { OR: [{ startedAt: { lt: high } }, { startedOn: { lt: high } }] },
              { OR: [{ startedAt: { gte: low } }, { startedOn: { gte: low } }, { endedAt: { gte: low } }, { endedOn: { gte: low } }] },
            ],
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: MAX_RECORDED_ENTRIES + 1,
          select: { id: true, termCode: true, termDisplay: true, severity: true, painScore: true, painLocations: true, ...dateColumns('started'), ...dateColumns('ended') },
        }),
        tx.wellbeingCheckIn.findMany({
          where: { userId, ...notRejected, OR: [{ occurredAt: { gte: low, lt: high } }, { occurredOn: { gte: low, lt: high } }] },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: MAX_RECORDED_ENTRIES + 1,
          select: { id: true, kind: true, rating: true, stressLevel: true, ...dateColumns('occurred') },
        }),
        // one entry per day, so a window of at most 366 days needs no limit
        tx.bleedingDay.findMany({
          where: { userId, ...notRejected, day: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) } },
          orderBy: { day: 'asc' }, select: { id: true, day: true, intensity: true },
        }),
      ]);

      // the newest current finding of each analysis, or else its newest stale one
      const chosen: typeof findings = [];
      for (const key of ESTIMATE_ANALYSES) {
        const own = findings.filter((finding) => finding.analysisKey === key);
        const pick = own.find((finding) => finding.status === 'CURRENT') ?? own[0];
        if (pick) chosen.push(pick);
      }
      const predictions = chosen.length
        ? await tx.cyclePrediction.findMany({ where: { findingId: { in: chosen.map((finding) => finding.id) } }, select: { findingId: true, type: true, predictedDate: true, algorithmVersion: true, metadata: true } })
        : [];
      const withdrawn = (await withdrawnPurposes(tx, userId)).has('CYCLE_PREDICTION');
      return {
        withdrawn,
        periods: before ? [before, ...inWindow] : inWindow, latest, ongoing: ongoing > 0, zone: preferences?.timeZone ?? null, chosen, predictions, starts,
        observations: observations.slice(0, MAX_RECORDED_ENTRIES),
        symptoms: symptoms.slice(0, MAX_RECORDED_ENTRIES),
        checkIns: checkIns.slice(0, MAX_RECORDED_ENTRIES),
        bleeding,
        truncated: { observations: observations.length > MAX_RECORDED_ENTRIES, symptoms: symptoms.length > MAX_RECORDED_ENTRIES, checkIns: checkIns.length > MAX_RECORDED_ENTRIES },
      };
    });

    const local = this.localDate(data.zone);
    const periods: PeriodSpan[] = data.periods.map((row) => ({ recordId: row.id, start: serializeCalendarDate(row.periodStart)!, end: serializeCalendarDate(row.periodEnd) }));
    const observations: ObservationItem[] = data.observations.map((row) => ({ id: row.id, type: row.type, valueCode: row.valueCode, observedOn: serializeCalendarDate(row.observedOn)! }));
    const byFinding = new Map(data.chosen.map((finding) => [finding.id, finding]));
    const estimates: EstimateRow[] = [];
    for (const row of data.predictions) {
      const finding = byFinding.get(row.findingId ?? '');
      if (!finding) continue;
      const detail = (row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata) ? row.metadata : {}) as Record<string, unknown>;
      let lower: string | null = null;
      let upper: string | null = null;
      const band = detail.band;
      if (band && typeof band === 'object' && !Array.isArray(band)) {
        lower = typeof (band as Record<string, unknown>).lower === 'string' ? ((band as Record<string, string>).lower) : null;
        upper = typeof (band as Record<string, unknown>).upper === 'string' ? ((band as Record<string, string>).upper) : null;
      } else if (Array.isArray(detail.intervals) && detail.intervals.length > 0) {
        const inner = detail.intervals[0] as Record<string, unknown>;
        lower = typeof inner.lower === 'string' ? inner.lower : null;
        upper = typeof inner.upper === 'string' ? inner.upper : null;
      }
      estimates.push({
        type: row.type as EstimateType,
        date: serializeCalendarDate(row.predictedDate)!,
        lower, upper,
        findingId: finding.id,
        findingStatus: finding.status === 'CURRENT' ? 'CURRENT' : 'STALE',
        engineVersion: row.algorithmVersion,
        staleSince: finding.staleSince?.toISOString() ?? null,
      });
    }

    const symptoms: SymptomItem[] = [];
    for (const row of data.symptoms as unknown as Array<Record<string, unknown> & Omit<SymptomItem, 'firstDay' | 'lastDay'>>) {
      const firstDay = calendarDayOf(storedDate(row, 'started'), data.zone);
      if (!firstDay) continue;
      // Without a recorded end day (or with one before the start) the symptom stays on its start day: nothing is assumed to continue.
      const end = calendarDayOf(storedDate(row, 'ended'), data.zone);
      symptoms.push({
        id: row.id, firstDay, lastDay: end && end > firstDay ? end : firstDay,
        termCode: row.termCode, termDisplay: row.termDisplay, severity: row.severity, painScore: row.painScore, painLocations: row.painLocations ?? [],
      });
    }
    const checkIns: CheckInItem[] = [];
    for (const row of data.checkIns as unknown as Array<Record<string, unknown> & Omit<CheckInItem, 'day'>>) {
      const day = calendarDayOf(storedDate(row, 'occurred'), data.zone);
      if (day) checkIns.push({ id: row.id, day, kind: row.kind, rating: row.rating, stressLevel: row.stressLevel });
    }

    const today = asOf ?? local.date;
    const calendar = assembleCalendar({
      from, to, today, periods, latestPeriodRecordId: data.latest?.id ?? null, observations, estimates, pregnancyOngoing: data.ongoing,
      symptoms, checkIns, truncated: data.truncated,
      bleeding: data.bleeding.map((row) => ({ id: row.id, day: serializeCalendarDate(row.day)!, intensity: row.intensity })),
      periodStarts: data.starts.map((row) => ({ recordId: row.id, start: serializeCalendarDate(row.periodStart)! })),
    });
    // M2.7, D20: said only when estimates are shown although she has withdrawn the permission they were made under
    return { ...calendar, timeZone: local.zone, asOfSupplied: asOf !== null, ...(data.withdrawn && estimates.length ? { permissionWithdrawn: true as const } : {}) };
  }
}
