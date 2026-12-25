import { BadRequestException, Injectable } from '@nestjs/common';

import { serializeCalendarDate } from '../../common/utils/calendar-date.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { FindingsReadService } from '../findings/findings-read.service.js';
import { DEFAULT_TIME_ZONE } from '../health-profile/language-registry.js';
import { todayIn } from '../pregnancy-dating/pregnancy-dating-summary.js';
import { beforePeriod } from '../proactive/providers/findings.provider.js';
import { buildWrap, PLANTS, type PlantKey, type Wrap } from './wrap-summary.js';

export const FIRST_WRAP_YEAR = 2020;

type Dated = { at?: Date | null; on?: Date | null };

/** Her year, read from her own records when she asks. Nothing is stored. Pregnancy records are not read at all. */
@Injectable()
export class WrapService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly findings: FindingsReadService,
  ) {}

  async get(userId: string, requested?: number): Promise<Wrap> {
    const preferences = await this.prisma.userPreferences.findUnique({ where: { userId }, select: { timeZone: true } });
    const zone = preferences?.timeZone ?? DEFAULT_TIME_ZONE;
    const today = todayIn(new Date(), zone);
    const year = requested ?? Number(today.slice(0, 4));
    if (!Number.isInteger(year) || year < FIRST_WRAP_YEAR || year > Number(today.slice(0, 4))) throw new BadRequestException(`year must be from ${FIRST_WRAP_YEAR} to this year`);

    // a date she gave is a calendar date; a moment is the day it was where she is
    const dayOf = ({ at, on }: Dated) => (on ? serializeCalendarDate(on) : at ? todayIn(at, zone) : null);
    const where = { userId };
    const single = { userId, duplicateOfId: null };
    const [sleep, water, activity, checkIns, symptoms, periods, visits, documents, labs, conditions, current] = await Promise.all([
      this.prisma.sleepEntry.findMany({ where, select: { startedAt: true, startedOn: true, endedAt: true } }),
      this.prisma.hydrationEntry.findMany({ where, select: { occurredAt: true, occurredOn: true } }),
      this.prisma.activityEntry.findMany({ where, select: { startedAt: true, startedOn: true } }),
      this.prisma.wellbeingCheckIn.findMany({ where, select: { occurredAt: true, occurredOn: true } }),
      this.prisma.symptomEntry.findMany({ where: single, select: { name: true, startedAt: true, startedOn: true } }),
      this.prisma.cycleRecord.findMany({ where: single, select: { periodStart: true } }),
      this.prisma.appointment.findMany({ where: { userId, status: 'ATTENDED' }, select: { day: true } }),
      this.prisma.medicalDocument.findMany({ where, select: { createdAt: true } }),
      this.prisma.laboratoryResult.findMany({ where: single, select: { testName: true, collectedOn: true, reportedOn: true, createdAt: true } }),
      this.prisma.medicalCondition.findMany({ where, select: { name: true, status: true, resolvedOn: true, createdAt: true } }),
      this.findings.list(userId, { status: 'CURRENT', take: 50 }),
    ]);

    const inYear = (day: string | null): day is string => day !== null && day.startsWith(`${year}-`) && day <= today;
    const earlier = (day: string | null) => day !== null && day < `${year}-01-01`;
    const symptomDays = symptoms.map((s) => ({ name: s.name, day: dayOf({ at: s.startedAt, on: s.startedOn }) }));
    const periodDays = periods.map((p) => dayOf({ on: p.periodStart }));
    const all: Record<PlantKey, Array<string | null>> = {
      NIGHT_FLOWERS: sleep.map((s) => dayOf({ at: s.startedAt ?? s.endedAt, on: s.startedOn })),
      POND: water.map((w) => dayOf({ at: w.occurredAt, on: w.occurredOn })),
      VINE: activity.map((a) => dayOf({ at: a.startedAt, on: a.startedOn })),
      BUTTERFLIES: checkIns.map((c) => dayOf({ at: c.occurredAt, on: c.occurredOn })),
      HERBS: [...periodDays, ...symptomDays.map((s) => s.day)],
      TREE: [...visits.map((v) => dayOf({ on: v.day })), ...documents.map((d) => dayOf({ at: d.createdAt }))],
    };
    const labRows = labs.map((l) => ({ name: l.testName, day: dayOf({ on: l.collectedOn ?? l.reportedOn, at: l.createdAt }) }));
    const testsBefore = new Set(labRows.filter((l) => earlier(l.day)).map((l) => l.name.toLowerCase()));

    return buildWrap({
      year,
      days: Object.fromEntries(PLANTS.map((plant) => [plant.key, all[plant.key].filter(inYear)])) as unknown as Record<PlantKey, string[]>,
      usedBefore: PLANTS.filter((plant) => all[plant.key].some(earlier)).map((plant) => plant.key),
      symptoms: symptomDays.filter((s): s is { name: string; day: string } => inYear(s.day)),
      conditions: conditions.map((c) => ({
        name: c.name,
        addedThisYear: inYear(dayOf({ at: c.createdAt })),
        resolvedThisYear: c.status === 'RESOLVED' && inYear(dayOf({ on: c.resolvedOn })),
      })),
      labTests: labRows.filter((l) => inYear(l.day)).map((l) => ({ name: l.name, newThisYear: !testsBefore.has(l.name.toLowerCase()) })),
      periodStarts: periodDays.filter(inYear),
      // a finding belongs to now, so it is told only in this year's wrap
      patterns: year === Number(today.slice(0, 4)) ? current.flatMap((f) => {
        const pattern = f.outcome === 'RESULT' && f.current && f.findingType === 'relationship' ? beforePeriod(f.result) : null;
        return pattern ? [{ of: /headache/i.test(pattern.of) ? 'headaches' : pattern.of.replace(/[_-]+/g, ' ') }] : [];
      }) : [],
    });
  }
}
