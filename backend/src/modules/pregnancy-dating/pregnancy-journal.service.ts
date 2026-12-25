import { Injectable, NotFoundException } from '@nestjs/common';


import { serializeCalendarDate } from '../../common/utils/calendar-date.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { DEFAULT_TIME_ZONE } from '../health-profile/language-registry.js';
import { JournalService } from '../wellbeing/journal.service.js';
import { dayZeroOf, todayIn } from './pregnancy-dating-summary.js';
import { governingEntry } from './pregnancy-dating-validation.js';

/**
 * Her journal for the days of a pregnancy (M12.2 stage C, D8, PRG-017): **the date of each entry and nothing else**. Her words stay in
 * the journal, which is unchanged, owner only and never shared. The days of a pregnancy run from the day it counts from (the governing
 * basis, else the start she gave) to the day it ended, or today. With neither, there is no range and nothing is listed.
 */
@Injectable()
export class PregnancyJournalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly journal: JournalService,
  ) {}

  protected now(): Date {
    return new Date();
  }

  async view(userId: string, pregnancyId: string) {
    const pregnancy = await this.prisma.pregnancy.findFirst({ where: { id: pregnancyId, userId }, select: { id: true, status: true, startedOn: true, endedOn: true } });
    if (!pregnancy) throw new NotFoundException('Record not found');
    const [datings, preferences] = await Promise.all([
      this.prisma.pregnancyDating.findMany({ where: { userId, pregnancyId } }),
      this.prisma.userPreferences.findUnique({ where: { userId }, select: { timeZone: true } }),
    ]);
    const zone = preferences?.timeZone ?? DEFAULT_TIME_ZONE;
    const governing = governingEntry(datings.map((row) => ({ id: row.id, basis: row.basis, createdAt: row.createdAt.toISOString(), basisDate: serializeCalendarDate(row.basisDate)!, ageDays: row.ageDays })));
    const from = governing ? dayZeroOf(governing) : serializeCalendarDate(pregnancy.startedOn);
    const to = pregnancy.status === 'ENDED' && pregnancy.endedOn ? serializeCalendarDate(pregnancy.endedOn)! : todayIn(this.now(), zone);
    if (!from || from > to) return { pregnancy: { id: pregnancy.id, status: pregnancy.status }, range: null, data: [], note: NOTE };
    // Her entries are read by the journal itself, which hands back the date of each and nothing else.
    const data = await this.journal.datesBetween(userId, from, to, zone);
    return { pregnancy: { id: pregnancy.id, status: pregnancy.status }, range: { from, to }, data, note: NOTE };
  }
}

const NOTE = 'Only the date of each entry is shown here. Her words stay in her journal, which only she can read.';
