import { Injectable, NotFoundException } from '@nestjs/common';

import { serializeCalendarDate } from '../../common/utils/calendar-date.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';

const DAY_MS = 86_400_000;
const FALLBACK_DAYS = 90;
const dayOf = (date: Date): string => date.toISOString().slice(0, 10);
const startOf = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

/**
 * Her records since her last visit, gathered for the visit ahead (H4 stage A, M9.6). **Nothing is copied or stored and nothing is judged**: it is a
 * read of records she already keeps (symptoms, weight, blood pressure, glucose, active medicines, scan and lab reports), together with her own
 * questions and the follow-ups she noted at earlier visits that she has not ticked off. Her cycle, check-ins and private journal are not read.
 * Owner only. "Since her last visit" is the last visit she marked as attended; with none, the 90 days before this one.
 */
@Injectable()
export class VisitPreparationService {
  constructor(private readonly prisma: PrismaService) {}

  async brief(userId: string, appointmentId: string, today: string = dayOf(new Date())) {
    const appointment = await this.prisma.appointment.findFirst({ where: { id: appointmentId, userId } });
    if (!appointment) throw new NotFoundException('Record not found');

    const previous = await this.prisma.appointment.findFirst({
      where: { userId, status: 'ATTENDED', day: { lt: appointment.day }, id: { not: appointment.id } },
      orderBy: [{ day: 'desc' }, { startTime: 'desc' }],
      select: { day: true },
    });
    const since = previous?.day ?? new Date(appointment.day.getTime() - FALLBACK_DAYS * DAY_MS);
    const until = new Date(Math.min(appointment.day.getTime(), startOf(today).getTime()));
    const range = { gte: since, lte: until };
    const instants = { gte: since, lt: new Date(until.getTime() + DAY_MS) };

    const [questions, followUps, symptoms, measurements, medicines, reports] = await Promise.all([
      this.prisma.appointmentNote.findMany({ where: { userId, appointmentId, kind: 'QUESTION' }, orderBy: [{ position: 'asc' }, { id: 'asc' }], select: { id: true, text: true, done: true } }),
      this.prisma.appointmentNote.findMany({
        where: { userId, kind: 'FOLLOW_UP', done: false, appointment: { day: { lt: appointment.day } }, appointmentId: { not: appointmentId } },
        orderBy: [{ appointment: { day: 'desc' } }, { position: 'asc' }], take: 20,
        select: { id: true, text: true, appointment: { select: { id: true, title: true, day: true } } },
      }),
      this.prisma.symptomEntry.findMany({ where: { userId, duplicateOfId: null, startedOn: range }, select: { name: true, startedOn: true } }),
      this.prisma.measurement.findMany({
        where: { userId, duplicateOfId: null, type: { in: ['WEIGHT', 'BLOOD_PRESSURE_SYSTOLIC', 'BLOOD_PRESSURE_DIASTOLIC', 'BLOOD_GLUCOSE'] }, OR: [{ measuredOn: range }, { measuredOn: null, measuredAt: instants }] },
        select: { type: true, value: true, unit: true, measuredOn: true, measuredAt: true },
        orderBy: [{ measuredOn: 'asc' }, { measuredAt: 'asc' }],
        take: 2000,
      }),
      this.prisma.medication.findMany({ where: { userId, status: 'ACTIVE' }, select: { id: true, name: true, dosage: true, dosageUnit: true }, orderBy: { name: 'asc' } }),
      this.prisma.medicalDocument.findMany({ where: { userId, type: { in: ['SCAN_REPORT', 'LAB_REPORT'] }, documentDate: range }, select: { id: true, type: true, documentDate: true }, orderBy: { documentDate: 'asc' } }),
    ]);

    const when = (row: { measuredOn: Date | null; measuredAt: Date | null }) => dayOf((row.measuredOn ?? row.measuredAt)!);
    const series = (type: string) => measurements.filter((row) => row.type === type).map((row) => ({ day: when(row), value: Number(row.value), unit: row.unit }));
    const counts = new Map<string, { count: number; latest: string }>();
    for (const row of symptoms) {
      const day = row.startedOn ? dayOf(row.startedOn) : '';
      const held = counts.get(row.name) ?? { count: 0, latest: '' };
      counts.set(row.name, { count: held.count + 1, latest: day > held.latest ? day : held.latest });
    }

    return {
      appointment: { id: appointment.id, kind: appointment.kind, status: appointment.status, title: appointment.title, day: serializeCalendarDate(appointment.day)!, time: appointment.startTime, place: appointment.place },
      period: { from: dayOf(since), to: dayOf(until), basis: previous ? 'SINCE_LAST_ATTENDED_VISIT' : 'LAST_90_DAYS' },
      questions,
      openFollowUps: followUps.map((row) => ({ id: row.id, text: row.text, from: { appointmentId: row.appointment.id, title: row.appointment.title, day: serializeCalendarDate(row.appointment.day)! } })),
      symptoms: [...counts.entries()].map(([name, held]) => ({ name, count: held.count, latestDay: held.latest || null })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
      weight: series('WEIGHT'),
      bloodPressure: { systolic: series('BLOOD_PRESSURE_SYSTOLIC'), diastolic: series('BLOOD_PRESSURE_DIASTOLIC') },
      bloodGlucose: series('BLOOD_GLUCOSE'),
      medicines,
      reports: reports.map((row) => ({ id: row.id, type: row.type, day: dayOf(row.documentDate!) })),
      note: 'These are your own records since your last visit, shown together with your own questions. Nothing here says that a value is normal or that anything is wrong. Tell your clinician about anything that worries you, and do not wait for the visit if you are worried now.',
    };
  }
}
