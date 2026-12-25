import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, CheckInFrequency, CheckInKind, CheckInOccurrenceStatus, LabFollowUpStatus, TrackingKind } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { normalizeTimeZone } from '../health-records/partial-date.js';
import { local } from '../notifications/notification-schedule.js';
import { CheckInPlannerService } from './check-in-planner.service.js';
import type { CheckInPreferencesDto, CreateCheckInDto, UpdateCheckInDto } from './dto/check-in.dto.js';

/** She can have this many schedules on at once (D4). */
export const MAX_ACTIVE_CHECK_INS = 10;
const UPCOMING_PER_SCHEDULE = 3;

interface Rules {
  kind: CheckInKind;
  trackingKind: TrackingKind | null;
  conditionId: string | null;
  frequency: CheckInFrequency;
  daysOfWeek: number[];
  startsOn: Date;
  endsOn: Date | null;
}

const DAY = (date: Date) => date.toISOString().slice(0, 10);

function parseDay(text: string, field: string): Date {
  const parsed = new Date(`${text}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || DAY(parsed) !== text) throw new BadRequestException(`${field} is not a calendar day`);
  return parsed;
}

/** What must hold for any schedule, whoever the request is from (D3, D4). The database says the same. */
function check(rules: Rules): void {
  if (rules.kind === CheckInKind.TRACKING) {
    if (!rules.trackingKind) throw new BadRequestException('A tracking reminder says what it is for');
  } else if (rules.trackingKind) throw new BadRequestException('Only a tracking reminder says what it is for');
  if (rules.kind === CheckInKind.CONDITION) {
    if (!rules.conditionId) throw new BadRequestException('A condition check-in names one of your conditions');
  } else if (rules.conditionId) throw new BadRequestException('Only a condition check-in names a condition');
  if (rules.frequency === CheckInFrequency.DAILY && rules.daysOfWeek.length > 0) throw new BadRequestException('A daily check-in has no days of the week');
  if (rules.frequency === CheckInFrequency.WEEKLY && rules.daysOfWeek.length === 0) throw new BadRequestException('A weekly check-in needs at least one day of the week');
  if (rules.endsOn && rules.endsOn < rules.startsOn) throw new BadRequestException('The end day is before the start day');
}

/**
 * Her check-in and tracking-reminder schedules (M8.3, PRO-030). The only code that creates, changes or deletes one, and
 * only for the signed-in owner (D5): an architecture test fails if anything else does. A schedule sends nothing here.
 */
@Injectable()
export class CheckInSchedulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly planner: CheckInPlannerService,
  ) {}

  private view(
    schedule: { id: string; kind: CheckInKind; trackingKind: TrackingKind | null; conditionId: string | null; frequency: CheckInFrequency; daysOfWeek: number[]; timeOfDay: string; timezone: string; startsOn: Date; endsOn: Date | null; enabled: boolean; version: number },
    upcoming: Array<{ id: string; scheduledFor: Date }> = [],
  ) {
    return {
      id: schedule.id,
      kind: schedule.kind,
      trackingKind: schedule.trackingKind,
      conditionId: schedule.conditionId,
      frequency: schedule.frequency,
      daysOfWeek: schedule.daysOfWeek,
      timeOfDay: schedule.timeOfDay,
      timezone: schedule.timezone,
      startsOn: DAY(schedule.startsOn),
      endsOn: schedule.endsOn ? DAY(schedule.endsOn) : null,
      enabled: schedule.enabled,
      version: schedule.version,
      // Without push (M15.1) these cannot be relied on to alert her; any screen must say so.
      dependableAlarm: false,
      upcoming,
    };
  }

  async list(ownerId: string, now = new Date()) {
    const schedules = await this.prisma.checkInSchedule.findMany({ where: { userId: ownerId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const coming = schedules.length
      ? await this.prisma.checkInOccurrence.findMany({
          where: { userId: ownerId, scheduleId: { in: schedules.map((row) => row.id) }, status: CheckInOccurrenceStatus.PLANNED, scheduledFor: { gte: now } },
          orderBy: [{ scheduledFor: 'asc' }, { id: 'asc' }],
          select: { id: true, scheduleId: true, scheduledFor: true },
        })
      : [];
    return {
      schedules: schedules.map((schedule) => this.view(schedule, coming.filter((row) => row.scheduleId === schedule.id).slice(0, UPCOMING_PER_SCHEDULE).map(({ id, scheduledFor }) => ({ id, scheduledFor })))),
    };
  }

  async get(ownerId: string, id: string, now = new Date()) {
    const schedule = await this.prisma.checkInSchedule.findFirst({ where: { id, userId: ownerId } });
    if (!schedule) throw new NotFoundException('Check-in not found');
    const upcoming = await this.prisma.checkInOccurrence.findMany({
      where: { scheduleId: id, userId: ownerId, status: CheckInOccurrenceStatus.PLANNED, scheduledFor: { gte: now } },
      orderBy: [{ scheduledFor: 'asc' }, { id: 'asc' }],
      take: UPCOMING_PER_SCHEDULE,
      select: { id: true, scheduledFor: true },
    });
    return this.view(schedule, upcoming);
  }

  async create(ownerId: string, dto: CreateCheckInDto, now = new Date()) {
    const timezone = normalizeTimeZone(dto.timezone);
    if (!timezone) throw new BadRequestException('timezone is not a known time zone');
    const today = local(now, timezone);
    const startsOn = dto.startsOn ? parseDay(dto.startsOn, 'startsOn') : new Date(Date.UTC(today.year, today.month - 1, today.day));
    const endsOn = dto.endsOn ? parseDay(dto.endsOn, 'endsOn') : null;
    const rules: Rules = {
      kind: dto.kind,
      trackingKind: dto.trackingKind ?? null,
      conditionId: dto.conditionId ?? null,
      frequency: dto.frequency,
      daysOfWeek: [...new Set(dto.daysOfWeek ?? [])].sort((a, b) => a - b),
      startsOn,
      endsOn,
    };
    check(rules);

    const id = await this.prisma.$transaction(async (tx) => {
      // One of her schedules is made or switched on at a time, so the limit holds under concurrent requests.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`check-ins-user:${ownerId}`}))`;
      if ((await tx.checkInSchedule.count({ where: { userId: ownerId, enabled: true } })) >= MAX_ACTIVE_CHECK_INS) {
        throw new ConflictException({ statusCode: 409, error: 'TOO_MANY_CHECK_INS', message: `You can have ${MAX_ACTIVE_CHECK_INS} check-ins on at once. Turn one off first.` });
      }
      if (rules.conditionId && !(await tx.medicalCondition.findFirst({ where: { id: rules.conditionId, userId: ownerId }, select: { id: true } }))) {
        // another account's condition answers as a missing one
        throw new NotFoundException('Condition not found');
      }
      const created = await tx.checkInSchedule.create({
        data: { userId: ownerId, ...rules, timeOfDay: dto.timeOfDay, timezone },
        select: { id: true },
      });
      await this.audit.record(
        { subjectId: ownerId, actorId: ownerId, action: AuditAction.CREATE, resourceType: 'CHECK_IN_SCHEDULE', resourceId: created.id, metadata: { operation: 'check_in_created', kind: rules.kind, trackingKind: rules.trackingKind, frequency: rules.frequency } },
        tx,
      );
      return created.id;
    });
    // At once rather than at the next pass, so what she sees matches what she chose.
    await this.planner.planSchedule(id, now);
    return this.get(ownerId, id, now);
  }

  async update(ownerId: string, id: string, dto: UpdateCheckInDto, now = new Date()) {
    const changed = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`check-ins-user:${ownerId}`}))`;
      await tx.$queryRaw`SELECT "id" FROM "CheckInSchedule" WHERE "id" = ${id} FOR UPDATE`;
      const before = await tx.checkInSchedule.findFirst({ where: { id, userId: ownerId } });
      if (!before) throw new NotFoundException('Check-in not found');
      if (before.version !== dto.expectedVersion) {
        throw new ConflictException({ statusCode: 409, error: 'CHECK_IN_CHANGED', message: 'This check-in has changed since you saw it. Reload it and try again.' });
      }
      const timezone = dto.timezone === undefined ? before.timezone : normalizeTimeZone(dto.timezone);
      if (!timezone) throw new BadRequestException('timezone is not a known time zone');
      const data = {
        enabled: dto.enabled ?? before.enabled,
        frequency: dto.frequency ?? before.frequency,
        daysOfWeek: dto.daysOfWeek === undefined ? before.daysOfWeek : [...new Set(dto.daysOfWeek)].sort((a, b) => a - b),
        timeOfDay: dto.timeOfDay ?? before.timeOfDay,
        timezone,
        startsOn: dto.startsOn === undefined ? before.startsOn : parseDay(dto.startsOn, 'startsOn'),
        endsOn: dto.endsOn === undefined ? before.endsOn : dto.endsOn === null ? null : parseDay(dto.endsOn, 'endsOn'),
      };
      // Switching from daily to weekly or back: the days follow the frequency unless she gave them.
      if (data.frequency === CheckInFrequency.DAILY && dto.daysOfWeek === undefined) data.daysOfWeek = [];
      check({ kind: before.kind, trackingKind: before.trackingKind, conditionId: before.conditionId, frequency: data.frequency, daysOfWeek: data.daysOfWeek, startsOn: data.startsOn, endsOn: data.endsOn });

      const fields = (Object.keys(data) as Array<keyof typeof data>).filter((key) => JSON.stringify(data[key]) !== JSON.stringify(before[key]));
      if (fields.length === 0) return false;
      if (data.enabled && !before.enabled && (await tx.checkInSchedule.count({ where: { userId: ownerId, enabled: true } })) >= MAX_ACTIVE_CHECK_INS) {
        throw new ConflictException({ statusCode: 409, error: 'TOO_MANY_CHECK_INS', message: `You can have ${MAX_ACTIVE_CHECK_INS} check-ins on at once. Turn one off first.` });
      }
      await tx.checkInSchedule.update({ where: { id }, data: { ...data, version: { increment: 1 } } });
      await this.audit.record(
        { subjectId: ownerId, actorId: ownerId, action: AuditAction.UPDATE, resourceType: 'CHECK_IN_SCHEDULE', resourceId: id, metadata: { operation: 'check_in_changed', fields: fields.join(',') } },
        tx,
      );
      return true;
    });
    if (changed) await this.planner.planSchedule(id, now);
    return this.get(ownerId, id, now);
  }

  /**
   * She stops the check-in an occurrence came from (M8.3 stage C, D7): the schedule goes off, as if she had switched it
   * off, and this occurrence is recorded as skipped by that. She can turn it on again. The schedule is locked before the
   * occurrence, the order every other change uses.
   */
  async stopFromOccurrence(ownerId: string, occurrenceId: string, now = new Date()) {
    const found = await this.prisma.checkInOccurrence.findFirst({ where: { id: occurrenceId, userId: ownerId }, select: { scheduleId: true } });
    if (!found) throw new NotFoundException('Check-in not found');
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`check-ins-user:${ownerId}`}))`;
      await tx.$queryRaw`SELECT "id" FROM "CheckInSchedule" WHERE "id" = ${found.scheduleId} FOR UPDATE`;
      await tx.$queryRaw`SELECT "id" FROM "CheckInOccurrence" WHERE "id" = ${occurrenceId} FOR UPDATE`;
      const occurrence = await tx.checkInOccurrence.findFirst({ where: { id: occurrenceId, userId: ownerId }, select: { status: true, reason: true, schedule: { select: { enabled: true, kind: true } } } });
      if (!occurrence) throw new NotFoundException('Check-in not found');
      // a repeat is harmless
      if (occurrence.status === CheckInOccurrenceStatus.SKIPPED && occurrence.reason === 'STOPPED') return;
      if (occurrence.status !== CheckInOccurrenceStatus.SENT && occurrence.status !== CheckInOccurrenceStatus.DEFERRED) {
        throw new ConflictException({ statusCode: 409, error: 'CHECK_IN_CLOSED', message: 'This check-in can no longer be stopped from here.' });
      }
      if (occurrence.schedule.enabled) {
        await tx.checkInSchedule.update({ where: { id: found.scheduleId }, data: { enabled: false, version: { increment: 1 } } });
      }
      await tx.checkInOccurrence.update({ where: { id: occurrenceId }, data: { status: CheckInOccurrenceStatus.SKIPPED, reason: 'STOPPED', answeredAt: now } });
      await this.audit.record(
        { subjectId: ownerId, actorId: ownerId, action: AuditAction.UPDATE, resourceType: 'CHECK_IN_SCHEDULE', resourceId: found.scheduleId, metadata: { operation: 'check_in_stopped', kind: occurrence.schedule.kind } },
        tx,
      );
    });
  }

  /**
   * She pauses every check-in at once (M8.3 stage D, D9: one of the three answers to the inactivity message). Each goes off
   * exactly as if she had switched it off herself; she can turn any of them on again.
   */
  async pauseAll(ownerId: string) {
    const paused = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`check-ins-user:${ownerId}`}))`;
      const result = await tx.checkInSchedule.updateMany({ where: { userId: ownerId, enabled: true }, data: { enabled: false, version: { increment: 1 } } });
      if (result.count) {
        await this.audit.record(
          { subjectId: ownerId, actorId: ownerId, action: AuditAction.UPDATE, resourceType: 'CHECK_IN_SCHEDULE', metadata: { operation: 'check_ins_paused_all', count: result.count } },
          tx,
        );
      }
      return result.count;
    });
    return { paused, ...(await this.list(ownerId)) };
  }

  /** She ends it. Its occurrences go with it; nothing she recorded elsewhere is touched. */
  async remove(ownerId: string, id: string) {
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.checkInSchedule.findFirst({ where: { id, userId: ownerId }, select: { kind: true } });
      if (!existing) throw new NotFoundException('Check-in not found');
      await tx.checkInSchedule.deleteMany({ where: { id, userId: ownerId } });
      await this.audit.record(
        { subjectId: ownerId, actorId: ownerId, action: AuditAction.DELETE, resourceType: 'CHECK_IN_SCHEDULE', resourceId: id, metadata: { operation: 'check_in_deleted', kind: existing.kind } },
        tx,
      );
    });
    return { id, deleted: true };
  }

  async preferences(ownerId: string) {
    const row = await this.prisma.checkInPreference.findUnique({ where: { userId: ownerId } });
    return { inactivityPrompts: row?.inactivityPrompts ?? true, labFollowUpEnabled: row?.labFollowUpEnabled ?? false, labFollowUpDays: row?.labFollowUpDays ?? 3 };
  }

  async setPreferences(ownerId: string, dto: CheckInPreferencesDto) {
    const data = { inactivityPrompts: dto.inactivityPrompts, labFollowUpEnabled: dto.labFollowUpEnabled, labFollowUpDays: dto.labFollowUpDays };
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.checkInPreference.findUnique({ where: { userId: ownerId } });
      const current = before ?? { inactivityPrompts: true, labFollowUpEnabled: false, labFollowUpDays: 3 };
      if (current.inactivityPrompts === data.inactivityPrompts && current.labFollowUpEnabled === data.labFollowUpEnabled && current.labFollowUpDays === data.labFollowUpDays) return;
      // turned on now: only reviews she finishes from now on are followed up; turned off: what is still to come is cancelled
      const since = data.labFollowUpEnabled ? (before?.labFollowUpEnabled ? before.labFollowUpSince : new Date()) : null;
      await tx.checkInPreference.upsert({ where: { userId: ownerId }, create: { userId: ownerId, ...data, labFollowUpSince: since }, update: { ...data, labFollowUpSince: since } });
      if (!data.labFollowUpEnabled) {
        await tx.labFollowUpReminder.updateMany({ where: { userId: ownerId, status: LabFollowUpStatus.PLANNED }, data: { status: LabFollowUpStatus.CANCELLED, reason: 'TURNED_OFF' } });
      }
      await this.audit.record(
        { subjectId: ownerId, actorId: ownerId, action: AuditAction.UPDATE, resourceType: 'CHECK_IN_PREFERENCES', metadata: { operation: 'check_in_preferences_set', ...data } },
        tx,
      );
    });
    return this.preferences(ownerId);
  }
}

