import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { parseCalendarDate, serializeCalendarDate } from '../../common/utils/calendar-date.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { ContentServingService } from '../governance/content-serving.service.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { withProvenance } from '../health-records/record-markers.js';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import { FEEDING_GUIDANCE_KEY, guidanceFor } from '../pregnancy-tools/urgent-guidance.js';
import type { CreateFeedingEntryDto } from './postpartum.dto.js';

export const MAX_FEEDING_ENTRIES = 20000;
const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

type Row = Prisma.FeedingEntryGetPayload<object>;

/**
 * Her feeding log (H3 stage C, PPM-020 to PPM-023). Her own record of what she gave her baby: nothing here says a feed was enough, too much
 * or too little, and a baby is not an account. Amounts keep the unit she used and are never converted. When she says she is worried, the
 * answer always carries guidance (approved wording when published, otherwise a plain fallback), and so does every later read of that entry.
 */
@Injectable()
export class FeedingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audits: AuditService,
    private readonly content: ContentServingService,
  ) {}

  protected today(): string {
    return new Date().toISOString().slice(0, 10);
  }

  private async response(row: Row) {
    return withProvenance({
      id: row.id, pregnancyId: row.pregnancyId, kind: row.kind, day: serializeCalendarDate(row.day)!, startTime: row.startTime, side: row.side,
      durationMinutes: row.durationMinutes, amount: row.amount === null ? null : Number(row.amount), amountUnit: row.amountUnit, concern: row.concern, note: row.note,
      createdAt: row.createdAt, source: row.source, verification: row.verification, inputChannel: row.inputChannel,
      guidance: row.concern ? await guidanceFor(this.content, FEEDING_GUIDANCE_KEY) : null,
    });
  }

  async list(userId: string, query: { kind?: Row['kind']; from?: string; to?: string }) {
    const from = query.from ? parseCalendarDate(query.from, 'from')! : undefined;
    const to = query.to ? parseCalendarDate(query.to, 'to')! : undefined;
    const rows = await this.prisma.feedingEntry.findMany({
      where: { userId, ...(query.kind ? { kind: query.kind } : {}), ...(from || to ? { day: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}) },
      orderBy: [{ day: 'desc' }, { startTime: 'desc' }, { id: 'desc' }], take: 500,
    });
    return { data: await Promise.all(rows.map((row) => this.response(row))) };
  }

  async get(userId: string, id: string) {
    const row = await this.prisma.feedingEntry.findFirst({ where: { id, userId } });
    if (!row) throw new NotFoundException('Record not found');
    return this.response(row);
  }

  /** Feeds per day and what was given, by kind. Amounts of different units are kept apart, never added or converted. */
  async daily(userId: string, query: { from?: string; to?: string }) {
    const to = query.to ?? this.today();
    const from = query.from ?? new Date(Date.parse(`${to}T00:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10);
    const rows = await this.prisma.feedingEntry.findMany({ where: { userId, day: { gte: parseCalendarDate(from, 'from')!, lte: parseCalendarDate(to, 'to')! } }, orderBy: { day: 'asc' }, take: 5000 });
    const days = new Map<string, { day: string; feeds: number; breast: { feeds: number; minutes: number }; amounts: Map<string, number>; concerns: number }>();
    for (const row of rows) {
      const day = serializeCalendarDate(row.day)!;
      const entry = days.get(day) ?? { day, feeds: 0, breast: { feeds: 0, minutes: 0 }, amounts: new Map<string, number>(), concerns: 0 };
      entry.feeds += 1;
      if (row.concern) entry.concerns += 1;
      if (row.kind === 'BREAST') { entry.breast.feeds += 1; entry.breast.minutes += row.durationMinutes ?? 0; }
      else if (row.amount !== null && row.amountUnit !== null) {
        const key = `${row.kind}|${row.amountUnit}`;
        entry.amounts.set(key, Math.round((((entry.amounts.get(key) ?? 0) + Number(row.amount)) * 10)) / 10);
      }
      days.set(day, entry);
    }
    return {
      period: { from, to },
      data: [...days.values()].map((entry) => ({
        day: entry.day, feeds: entry.feeds, breast: entry.breast, concerns: entry.concerns,
        amounts: [...entry.amounts.entries()].map(([key, total]) => { const [kind, unit] = key.split('|'); return { kind, unit, total }; }).sort((a, b) => (a.kind + a.unit).localeCompare(b.kind + b.unit)),
      })),
      note: 'These are her own entries added up. Nothing here says that a feed or a day was enough, too much or too little.',
    };
  }

  async create(userId: string, dto: CreateFeedingEntryDto, claim?: IdempotencyClaim) {
    const day = parseCalendarDate(dto.day, 'day')!;
    if (day.getTime() > Date.parse(`${this.today()}T00:00:00Z`) + 86_400_000) throw new BadRequestException('A feed cannot be on a day that has not come');
    if (dto.startTime !== undefined && !TIME.test(dto.startTime)) throw new BadRequestException('startTime is HH:MM');
    if ((dto.amount === undefined) !== (dto.amountUnit === undefined)) throw new BadRequestException('An amount and its unit go together');
    if (dto.kind === 'BREAST' && dto.amount !== undefined) throw new BadRequestException('A breast feed has minutes and a side, not an amount');
    if (dto.kind !== 'BREAST' && dto.amount === undefined) throw new BadRequestException('Expressed milk and formula need an amount and its unit');
    if (dto.kind !== 'BREAST' && dto.side !== undefined) throw new BadRequestException('Only a breast feed has a side');
    const row = await this.prisma.$transaction(async (tx) => {
      if ((await tx.feedingEntry.count({ where: { userId } })) >= MAX_FEEDING_ENTRIES) throw new ConflictException('You already hold as many feeding entries as are allowed');
      const created = await tx.feedingEntry.create({
        data: {
          userId, pregnancyId: await this.latestEndedPregnancyId(tx, userId), kind: dto.kind, day, startTime: dto.startTime ?? null, side: dto.side ?? null,
          durationMinutes: dto.durationMinutes ?? null, amount: dto.amount ?? null, amountUnit: dto.amountUnit ?? null, concern: dto.concern ?? false, note: dto.note ?? null,
          ...WORKFLOW_PROVENANCE.patientStructuredEntry,
        },
      });
      await this.audit(tx, userId, AuditAction.CREATE, created.id, 'feeding_entry_created');
      await recordIdempotency(tx, claim, created.id);
      return created;
    });
    return this.response(row);
  }

  async remove(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      if ((await tx.feedingEntry.deleteMany({ where: { id, userId } })).count === 0) throw new NotFoundException('Record not found');
      await this.audit(tx, userId, AuditAction.DELETE, id, 'feeding_entry_deleted');
      return { id, deleted: true };
    });
  }

  /** The pregnancy these feeds follow, when one ended in a birth; otherwise none. Never taken from the request. */
  private async latestEndedPregnancyId(tx: Prisma.TransactionClient, userId: string): Promise<string | null> {
    const row = await tx.pregnancy.findFirst({ where: { userId, status: 'ENDED', outcome: { in: ['LIVE_BIRTH', 'STILLBIRTH'] } }, orderBy: [{ endedOn: 'desc' }, { createdAt: 'desc' }], select: { id: true } });
    return row?.id ?? null;
  }

  /** The act only: no amounts, no notes. */
  private audit(tx: Prisma.TransactionClient, userId: string, action: AuditAction, resourceId: string, operation: string) {
    return this.audits.record({ subjectId: userId, actorId: userId, action, resourceType: 'FEEDING_ENTRY', resourceId, metadata: { operation } }, tx);
  }
}
