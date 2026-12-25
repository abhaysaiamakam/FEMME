import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { addDays, dayInZone } from './day-reading.js';
import { ExperienceContextService } from '../experience/experience-context.service.js';
import { LifestyleSummaryService } from './lifestyle-summary.service.js';

/** The records each goal of the catalogue is about. A goal with no entry here (her own, or a sensitive one) has no progress to count. */
export const GOAL_RECORDS = {
  UNDERSTAND_MY_CYCLE: 'cycles',
  TRACK_SYMPTOMS: 'symptoms',
  ORGANISE_RECORDS: 'documents',
  PREPARE_FOR_APPOINTMENTS: 'appointments',
  MEDICATION_ROUTINE: 'medicineDoses',
  NOTICE_SLEEP: 'sleep',
  STAY_ACTIVE: 'activity',
} as const;
export type GoalRecordKind = (typeof GOAL_RECORDS)[keyof typeof GOAL_RECORDS];
export const GOAL_PERIOD_DAYS = 30;

/**
 * What she has recorded about each goal she set (H4 stage C, M17.3, PRO-045): **how many records she added in the last 30 days** to the part of FEMME
 * the goal is about, and nothing else. It never says she is doing well or badly, sets no target and compares nothing. Her own goal and the goal to plan
 * a pregnancy have no counted records: they are hers, and the second is sensitive. Owner only; records set aside as duplicates are left out.
 */
@Injectable()
export class GoalProgressService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly experience: ExperienceContextService,
    private readonly lifestyle: LifestyleSummaryService,
  ) {}

  /** How many records of this kind she added from this instant on (set-aside copies excluded); her sleep and activity are counted by the day she gave them, through their own log. */
  async count(userId: string, kind: GoalRecordKind, since: Date, now: Date = new Date()): Promise<number> {
    const where = { userId, createdAt: { gte: since } };
    switch (kind) {
      case 'cycles': return this.prisma.cycleRecord.count({ where: { ...where, duplicateOfId: null } });
      case 'symptoms': return this.prisma.symptomEntry.count({ where: { ...where, duplicateOfId: null } });
      case 'documents': return this.prisma.medicalDocument.count({ where });
      case 'appointments': return this.prisma.appointment.count({ where });
      case 'medicineDoses': return this.prisma.medicationDoseLog.count({ where: { userId, recordedAt: { gte: since } } });
      case 'sleep': return this.lifestyle.countDated(userId, 'sleep', GOAL_PERIOD_DAYS, now);
      case 'activity': return this.lifestyle.countDated(userId, 'activity', GOAL_PERIOD_DAYS, now);
    }
  }

  /** What is true now about goals an item rests on: the goal's revision, and open only while it is still active (an archived or achieved goal ends the item). */
  async goalStates(userId: string, ids: readonly string[]): Promise<Map<string, { revision: number; open: boolean }>> {
    const rows = await this.prisma.healthGoal.findMany({ where: { userId, id: { in: [...ids] } }, select: { id: true, revision: true, status: true } });
    return new Map(rows.map((row) => [row.id, { revision: row.revision, open: row.status === 'ACTIVE' }]));
  }

  async progress(userId: string, now: Date = new Date()) {
    const zone = (await this.experience.read(userId)).timeZone;
    const to = dayInZone(now, zone);
    const since = new Date(now.getTime() - GOAL_PERIOD_DAYS * 86_400_000);
    const goals = await this.prisma.healthGoal.findMany({ where: { userId, status: 'ACTIVE' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 50 });
    const items = [];
    for (const goal of goals) {
      const kind = (GOAL_RECORDS as Record<string, GoalRecordKind | undefined>)[goal.goalKey] ?? null;
      items.push({
        goalId: goal.id, goalKey: goal.goalKey, setOn: dayInZone(goal.createdAt, zone), revision: goal.revision,
        records: kind === null ? null : { about: kind, recordedInPeriod: await this.count(userId, kind, since, now) },
      });
    }
    return {
      period: { from: addDays(to, -(GOAL_PERIOD_DAYS - 1)), to, days: GOAL_PERIOD_DAYS },
      goals: items,
      note: 'This counts the records you added that relate to each goal. It does not say how you are doing, and a quiet month is not a failure.',
    };
  }
}
