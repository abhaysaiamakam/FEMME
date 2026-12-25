import { Injectable, NotFoundException } from '@nestjs/common';

import { parseCalendarDate, serializeCalendarDate } from '../../common/utils/calendar-date.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';

const dayOf = (date: Date | null | undefined): string | null => (date ? date.toISOString().slice(0, 10) : null);

/**
 * Her pregnancy as one picture (H3, PRG-015, 020 to 032, 042 to 044, 047): a calendar and an overview built **from records she already
 * keeps**, filtered to the dates of this pregnancy. Nothing is copied or stored; nothing is judged. Owner only.
 */
@Injectable()
export class PregnancyOverviewService {
  constructor(private readonly prisma: PrismaService) {}

  private async pregnancy(userId: string, id: string) {
    const row = await this.prisma.pregnancy.findFirst({ where: { id, userId }, select: { id: true, startedOn: true, endedOn: true, createdAt: true } });
    if (!row) throw new NotFoundException('Record not found');
    return row;
  }

  /** Appointments, milestones and scan reports of this pregnancy in date order. */
  async calendar(userId: string, pregnancyId: string, query: { from?: string; to?: string }) {
    await this.pregnancy(userId, pregnancyId);
    const from = query.from ? parseCalendarDate(query.from, 'from')! : undefined;
    const to = query.to ? parseCalendarDate(query.to, 'to')! : undefined;
    const range = from || to ? { gte: from, lte: to } : undefined;
    const [appointments, milestones, scans] = await Promise.all([
      this.prisma.appointment.findMany({ where: { userId, pregnancyId, ...(range ? { day: range } : {}) }, select: { id: true, kind: true, status: true, title: true, day: true, startTime: true, place: true } }),
      this.prisma.pregnancyMilestone.findMany({ where: { userId, pregnancyId, ...(range ? { day: range } : {}) }, select: { id: true, title: true, day: true } }),
      this.prisma.medicalDocument.findMany({ where: { userId, type: 'SCAN_REPORT', documentDate: range ? { gte: from, lte: to } : { not: null } }, select: { id: true, documentDate: true } }),
    ]);
    const items = [
      ...appointments.map((row) => ({ type: 'APPOINTMENT' as const, id: row.id, day: serializeCalendarDate(row.day)!, time: row.startTime, title: row.title, detail: { kind: row.kind, status: row.status, place: row.place } })),
      ...milestones.map((row) => ({ type: 'MILESTONE' as const, id: row.id, day: serializeCalendarDate(row.day)!, time: null, title: row.title, detail: {} })),
      ...scans.map((row) => ({ type: 'SCAN_REPORT' as const, id: row.id, day: dayOf(row.documentDate)!, time: null, title: 'Scan report', detail: {} })),
    ].sort((a, b) => (a.day + (a.time ?? '')).localeCompare(b.day + (b.time ?? '')) || a.id.localeCompare(b.id));
    return { data: items };
  }

  /** Weight, blood pressure, glucose, symptoms, medicines, scans and lab reports of this pregnancy, with no judgement. */
  async overview(userId: string, pregnancyId: string, today: string) {
    const pregnancy = await this.pregnancy(userId, pregnancyId);
    const since = pregnancy.startedOn ?? new Date(pregnancy.createdAt.toISOString().slice(0, 10) + 'T00:00:00Z');
    const until = pregnancy.endedOn ?? new Date(`${today}T00:00:00Z`);
    const inRange = { gte: since, lte: until };
    const [measurements, symptoms, medications, documents, sessions, upcoming] = await Promise.all([
      this.prisma.measurement.findMany({
        where: { userId, duplicateOfId: null, type: { in: ['WEIGHT', 'BLOOD_PRESSURE_SYSTOLIC', 'BLOOD_PRESSURE_DIASTOLIC', 'BLOOD_GLUCOSE'] }, OR: [{ measuredOn: inRange }, { measuredOn: null, measuredAt: { gte: since, lte: new Date(until.getTime() + 86_400_000) } }] },
        select: { type: true, value: true, unit: true, measuredOn: true, measuredAt: true, metadata: true },
        orderBy: [{ measuredOn: 'asc' }, { measuredAt: 'asc' }],
        take: 2000,
      }),
      this.prisma.symptomEntry.findMany({ where: { userId, duplicateOfId: null, startedOn: inRange }, select: { name: true, termCode: true } }),
      this.prisma.medication.findMany({ where: { userId, status: 'ACTIVE' }, select: { id: true, name: true, dosage: true, dosageUnit: true } }),
      this.prisma.medicalDocument.findMany({ where: { userId, type: { in: ['SCAN_REPORT', 'LAB_REPORT'] }, documentDate: inRange }, select: { id: true, type: true, documentDate: true }, orderBy: { documentDate: 'asc' } }),
      this.prisma.movementSession.count({ where: { userId, pregnancyId, worried: true } }),
      this.prisma.appointment.findMany({ where: { userId, pregnancyId, status: 'PLANNED', day: { gte: new Date(`${today}T00:00:00Z`) } }, orderBy: [{ day: 'asc' }, { startTime: 'asc' }], take: 3, select: { id: true, title: true, day: true, startTime: true } }),
    ]);
    const day = (m: { measuredOn: Date | null; measuredAt: Date | null }) => dayOf(m.measuredOn ?? m.measuredAt)!;
    const series = (type: string) => measurements.filter((m) => m.type === type).map((m) => ({ day: day(m), value: Number(m.value), unit: m.unit }));
    const counts = new Map<string, number>();
    for (const item of symptoms) counts.set(item.name, (counts.get(item.name) ?? 0) + 1);
    return {
      pregnancyId,
      period: { from: dayOf(since), to: dayOf(until) },
      weight: series('WEIGHT'),
      bloodPressure: { systolic: series('BLOOD_PRESSURE_SYSTOLIC'), diastolic: series('BLOOD_PRESSURE_DIASTOLIC') },
      bloodGlucose: measurements.filter((m) => m.type === 'BLOOD_GLUCOSE').map((m) => ({ day: day(m), value: Number(m.value), unit: m.unit, context: (m.metadata as { context?: string } | null)?.context ?? null })),
      symptoms: [...counts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
      medicines: medications,
      scans: documents.filter((d) => d.type === 'SCAN_REPORT').map((d) => ({ id: d.id, day: dayOf(d.documentDate) })),
      labReports: documents.filter((d) => d.type === 'LAB_REPORT').map((d) => ({ id: d.id, day: dayOf(d.documentDate) })),
      sessionsWhereSheWasWorried: sessions,
      upcomingAppointments: upcoming.map((a) => ({ id: a.id, title: a.title, day: serializeCalendarDate(a.day)!, time: a.startTime })),
      note: 'These are her own records, shown together. Nothing here says that a value is normal or that anything is wrong.',
    };
  }
}
