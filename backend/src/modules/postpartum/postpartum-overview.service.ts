import { Injectable, NotFoundException } from '@nestjs/common';

import { serializeCalendarDate } from '../../common/utils/calendar-date.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { FeedingService } from './feeding.service.js';

const dayOf = (date: Date): string => date.toISOString().slice(0, 10);

/**
 * Her recovery after a birth as one picture (H3 stage C, PPM-001, 002, 010 to 016): the birth as she recorded it when she ended the pregnancy,
 * then her own symptoms, visits and feeding since (her daily bleeding records stay with their own readers, M7.4). **Nothing is copied or stored, nothing is judged**, and there is no second
 * birth record to disagree with the first. Owner only. A pregnancy that ended in a loss has no postpartum view here.
 */
@Injectable()
export class PostpartumOverviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly feeding: FeedingService,
  ) {}

  async overview(userId: string, today: string) {
    const birth = await this.prisma.pregnancy.findFirst({
      where: { userId, status: 'ENDED', outcome: { in: ['LIVE_BIRTH', 'STILLBIRTH'] }, endedOn: { not: null } },
      orderBy: [{ endedOn: 'desc' }, { createdAt: 'desc' }],
      select: { id: true, endedOn: true, outcome: true, deliveryMode: true, plurality: true, gestationWeeksAtEnd: true, outcomeDetail: true },
    });
    if (!birth?.endedOn) throw new NotFoundException('Record not found');
    const since = birth.endedOn;
    const daysSince = Math.floor((Date.parse(`${today}T00:00:00Z`) - since.getTime()) / 86_400_000);
    const [symptoms, appointments, feeding] = await Promise.all([
      this.prisma.symptomEntry.findMany({ where: { userId, duplicateOfId: null, startedOn: { gte: since } }, orderBy: [{ startedOn: 'desc' }, { id: 'desc' }], take: 300, select: { id: true, name: true, termCode: true, severity: true, painScore: true, startedOn: true } }),
      this.prisma.appointment.findMany({ where: { userId, day: { gte: since } }, orderBy: [{ day: 'asc' }, { startTime: 'asc' }], take: 50, select: { id: true, kind: true, status: true, title: true, day: true, startTime: true } }),
      this.feeding.daily(userId, { to: today }),
    ]);
    return {
      birth: { pregnancyId: birth.id, endedOn: dayOf(since), daysSince, outcome: birth.outcome, deliveryMode: birth.deliveryMode, plurality: birth.plurality, gestationWeeksAtEnd: birth.gestationWeeksAtEnd, detail: birth.outcomeDetail },
      recovery: {
        symptoms: symptoms.map((row) => ({ id: row.id, name: row.name, termCode: row.termCode, severity: row.severity, painScore: row.painScore, day: row.startedOn ? dayOf(row.startedOn) : null })),
      },
      appointments: appointments.map((row) => ({ id: row.id, kind: row.kind, status: row.status, title: row.title, day: serializeCalendarDate(row.day)!, time: row.startTime })),
      feeding: { period: feeding.period, days: feeding.data },
      note: 'These are her own records, shown together. Nothing here says that a value is normal or that anything is wrong. If you are worried about your bleeding, a fever, chest pain, or how you feel, contact your midwife, doctor or maternity unit now.',
    };
  }
}
