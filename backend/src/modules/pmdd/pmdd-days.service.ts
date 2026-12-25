import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { parseCalendarDate } from '../../common/utils/calendar-date.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, Prisma, type DailyLevel } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { ConditionCatalogue } from '../condition-modules/condition-catalogue.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import { ModuleSelectionService } from '../onboarding/module-selection.service.js';
import { HelpResourcesService } from '../safety/help-resources.service.js';
import type { CreatePmddDayDto, ListPmddDaysDto, UpdatePmddDayDto } from './dto/pmdd-day.dto.js';
import { PMDD_MONTHLY_LIMITATIONS, PMDD_MONTHLY_VERSION, summarisePmddMonths } from './pmdd-monthly.js';
import { NOT_SAID, PMDD_ITEMS, pmddDayResponse, pmddDays, periodStarts, type PmddItem } from './pmdd-day-view.js';

type Tx = Prisma.TransactionClient;
const HOUR_MS = 3_600_000;

/**
 * Her private daily PMDD entries (M10.8). Owner only: every query is by the signed-in account, and there is no sharing,
 * staff or emergency path. Nothing reads a rating to decide anything (S2, R3). Every answer carries the safety notice (S1).
 */
@Injectable()
export class PmddDaysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audits: AuditService,
    private readonly modules: ModuleSelectionService,
    private readonly help: HelpResourcesService,
    private readonly catalogue: ConditionCatalogue,
  ) {}

  protected now(): Date {
    return new Date();
  }

  async list(userId: string, query: ListPmddDaysDto) {
    const limit = query.limit ?? 50;
    const safety = await this.help.noticeFor(userId);
    const { items } = await this.prisma.$transaction((tx) => pmddDays(tx, userId, { before: query.before }, limit + 1));
    const data = items.slice(0, limit);
    return { safety, data, nextBefore: items.length > limit ? data[data.length - 1].day : null };
  }

  /** Her monthly summary, worked out from her entries as they are now. */
  async summary(userId: string) {
    const safety = await this.help.noticeFor(userId);
    return this.prisma.$transaction(async (tx) => {
      if (!(await this.modules.isEnabled(tx, userId, 'pmdd'))) throw new NotFoundException('Module not found');
      const months = summarisePmddMonths(await tx.pmddDay.findMany({ where: { userId } }));
      return {
        ...(this.catalogue.release('pmdd') === 'PREVIEW' ? { reviewStatus: 'NOT_CLINICALLY_REVIEWED' as const } : {}),
        safety,
        version: PMDD_MONTHLY_VERSION,
        kind: 'PRIVATE_DAILY_ENTRY' as const,
        sharing: 'NEVER' as const,
        limitations: PMDD_MONTHLY_LIMITATIONS,
        months,
      };
    });
  }

  async get(userId: string, id: string) {
    const safety = await this.help.noticeFor(userId);
    return this.prisma.$transaction(async (tx) => ({ safety, ...(await this.view(tx, await this.mine(tx, userId, id))) }));
  }

  /** A new entry needs the module; reading, correcting and deleting what she already recorded never do. */
  async create(userId: string, dto: CreatePmddDayDto, claim?: IdempotencyClaim, channel: 'FORM' | 'TEXT' = 'FORM') {
    const day = this.recordedDay(dto.day);
    const ratings = this.ratings(dto);
    if (!Object.values(ratings).some((value) => value !== null)) throw new BadRequestException('Say at least one thing about the day');
    const safety = await this.help.noticeFor(userId);
    return this.onePerDay(() =>
      this.prisma.$transaction(async (tx) => {
        if (!(await this.modules.isEnabled(tx, userId, 'pmdd'))) throw new NotFoundException('Module not found');
        const row = await tx.pmddDay.create({ data: { userId, day, ...ratings, ...(channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry) } });
        await this.audit(tx, userId, AuditAction.CREATE, row.id, 'pmdd_day_created');
        await recordIdempotency(tx, claim, row.id);
        return { safety, ...(await this.view(tx, row)) };
      }),
    );
  }

  async update(userId: string, id: string, dto: UpdatePmddDayDto) {
    // E2, E7: a change says what it was based on, so a repeated or stale one cannot be applied twice.
    if (dto.expectedRevision === undefined) throw new BadRequestException('expectedRevision is required');
    const changes: Prisma.PmddDayUncheckedUpdateInput = { ...this.ratings(dto), ...(dto.day !== undefined ? { day: this.recordedDay(dto.day) } : {}) };
    const changedFields = Object.keys(changes);
    if (changedFields.length === 0) throw new BadRequestException('At least one field must be supplied');
    const safety = await this.help.noticeFor(userId);
    return this.onePerDay(() =>
      this.prisma.$transaction(async (tx) => {
        const existing = await this.locked(tx, userId, id);
        await preparePatientRevision(tx, { actorId: userId, existing, request: dto, changedFields });
        const row = await tx.pmddDay.update({ where: { id }, data: changes });
        await this.audit(tx, userId, AuditAction.UPDATE, id, 'pmdd_day_updated');
        return { safety, ...(await this.view(tx, row)) };
      }),
    );
  }

  async delete(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.locked(tx, userId, id);
      await tx.pmddDay.delete({ where: { id } });
      await this.audit(tx, userId, AuditAction.DELETE, id, 'pmdd_day_deleted');
      return { id, deleted: true };
    });
  }

  private ratings(dto: Partial<Record<PmddItem, string>>): Partial<Record<PmddItem, DailyLevel | null>> {
    return Object.fromEntries(PMDD_ITEMS.filter((item) => dto[item] !== undefined).map((item) => [item, dto[item] === NOT_SAID ? null : (dto[item] as DailyLevel)]));
  }

  private async view(tx: Tx, row: Parameters<typeof pmddDayResponse>[0]) {
    return pmddDayResponse(row, await periodStarts(tx, row.userId));
  }

  /** A real calendar day, from 1900, that has already begun somewhere on Earth. */
  private recordedDay(value: string): Date {
    const day = parseCalendarDate(value, 'day')!;
    if (day.getUTCFullYear() < 1900) throw new BadRequestException('day must not be before 1900');
    if (value > new Date(this.now().getTime() + 14 * HOUR_MS).toISOString().slice(0, 10)) throw new BadRequestException('day must not be in the future');
    return day;
  }

  private async onePerDay<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002' && JSON.stringify(error.meta ?? {}).includes('day')) {
        throw new ConflictException('There is already an entry for this day');
      }
      throw error;
    }
  }

  /** Never says that somebody else's entry exists. */
  private async mine(tx: Tx, userId: string, id: string) {
    const row = await tx.pmddDay.findFirst({ where: { id, userId } });
    if (!row) throw new NotFoundException('Entry not found');
    return row;
  }

  private async locked(tx: Tx, userId: string, id: string) {
    await tx.$queryRaw`SELECT "id" FROM "PmddDay" WHERE "id" = ${id} AND "userId" = ${userId} FOR UPDATE`;
    return this.mine(tx, userId, id);
  }

  /** The act only: no rating, day or cycle day (P3). */
  private audit(tx: Tx, userId: string, action: AuditAction, resourceId: string, operation: string) {
    return this.audits.record({ subjectId: userId, actorId: userId, action, resourceType: 'PMDD_DAY', resourceId, metadata: { operation } }, tx);
  }
}
