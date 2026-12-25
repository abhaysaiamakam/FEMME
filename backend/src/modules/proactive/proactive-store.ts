import { randomUUID } from 'node:crypto';

import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { DEFAULT_TIME_ZONE } from '../health-profile/language-registry.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { Prisma, type ProactiveObservation, type ProactiveStatus } from '../../generated/prisma/client.js';
import { CandidateError, type SupportRef } from './candidate.js';
import { isKindKey, KINDS, type KindKey } from './proactive-kinds.js';
import { POLICY } from './policy/config.js';
import { applyAction, emptyStat, type KindStatLike, type StatAction } from './policy/kind-stats.js';
import { localHour } from './policy/caps.js';
import type { ContextFacts } from './policy/context-guard.js';
import type { ThreadItem } from './policy/threads.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CODE_RE = /^[A-Z][A-Z0-9_]{0,31}$/;

export interface NewObservation {
  userId: string;
  kind: KindKey;
  subjectKey: string;
  threadKey: string;
  supportClass: string;
  support: readonly SupportRef[];
  whyCode: string;
  reasonCodes: readonly string[];
  templateKey: string;
  templateVersion: number;
  params: Readonly<Record<string, number | string>>;
  language: string;
  policyVersion: string;
  dedupeKey: string;
  delivery: 'IN_APP' | 'NOTIFY' | 'DIGEST';
  sensitive: boolean;
  sensitivity?: readonly string[];
  validFrom?: Date;
  validUntil: Date;
}

/** What she can do to an item (D8). */
export type ObservationAction = 'SEEN' | 'OPEN' | 'ACT' | 'DISMISS' | 'SNOOZE';

const FROM: Record<ObservationAction, readonly ProactiveStatus[]> = {
  SEEN: ['NEW'],
  OPEN: ['NEW', 'SEEN', 'SNOOZED', 'OPENED'],
  ACT: ['NEW', 'SEEN', 'OPENED', 'SNOOZED'],
  DISMISS: ['NEW', 'SEEN', 'OPENED', 'SNOOZED'],
  SNOOZE: ['NEW', 'SEEN', 'OPENED'],
};

/** Reasons she may give for dismissing (a code, never text). */
export const DISMISS_REASONS = ['NOT_USEFUL', 'NOT_NOW', 'ALREADY_KNOW', 'TOO_OFTEN', 'NOT_ABOUT_ME'] as const;
export const SNOOZE_DAYS = 7;

const statOf = (row: { shown: number; opened: number; acted: number; dismissed: number; snoozed: number; withdrawn: number; dismissStreak: number; pausedUntil: Date | null; openHours: number[] }): KindStatLike => ({ ...row, openHours: row.openHours.length === 24 ? row.openHours : emptyStat().openHours });

/**
 * The one place observations are written (M14.4 stage A; D1, D6, D39). It holds no health value: the references, template key and closed
 * parameters are checked before anything is saved, a state change is a version-checked transition, and the counts of what she did with a
 * kind change in the same transaction as the item. Nothing here decides *whether* to say something (that is the policy) or finds candidates
 * (that is a provider).
 */
@Injectable()
export class ProactiveStore {
  constructor(private readonly prisma: PrismaService) {}

  /** Checks an observation before it is saved: no health value can reach the table through here. */
  static validate(input: NewObservation): void {
    if (!isKindKey(input.kind)) throw new CandidateError('UNKNOWN_KIND', input.kind);
    if (input.support.length === 0) throw new CandidateError('NO_SUPPORT', 'an observation must rest on at least one reference');
    if (!(KINDS[input.kind].supportClasses as readonly string[]).includes(input.supportClass)) throw new CandidateError('SUPPORT_CLASS', input.supportClass);
    if (input.validUntil.getTime() <= (input.validFrom ?? new Date()).getTime()) throw new CandidateError('WINDOW', 'validUntil must be after validFrom');
    for (const [name, value] of Object.entries(input.params)) {
      const ok = typeof value === 'number' ? Number.isInteger(value) && value >= 0 : DATE_RE.test(value) || CODE_RE.test(value);
      if (!ok) throw new CandidateError('PARAM_VALUE', `${name} may only be a whole number, a date or a short code`);
    }
  }

  /** Saves an observation; the same dedupe key again returns the one already saved. */
  async create(input: NewObservation): Promise<{ row: ProactiveObservation; created: boolean }> {
    ProactiveStore.validate(input);
    try {
      const row = await this.prisma.proactiveObservation.create({
        data: {
          userId: input.userId, kind: input.kind, subjectKey: input.subjectKey, threadKey: input.threadKey, supportClass: input.supportClass,
          support: input.support as unknown as Prisma.InputJsonValue, whyCode: input.whyCode, reasonCodes: [...input.reasonCodes], templateKey: input.templateKey,
          templateVersion: input.templateVersion, params: input.params as unknown as Prisma.InputJsonValue, language: input.language, policyVersion: input.policyVersion,
          dedupeKey: input.dedupeKey, delivery: input.delivery, sensitive: input.sensitive, sensitivity: [...(input.sensitivity ?? [])], validFrom: input.validFrom ?? new Date(), validUntil: input.validUntil,
        },
      });
      return { row, created: true };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existing = await this.prisma.proactiveObservation.findUnique({ where: { userId_dedupeKey: { userId: input.userId, dedupeKey: input.dedupeKey } } });
        if (existing) return { row: existing, created: false };
      }
      throw error;
    }
  }

  private async bump(tx: Prisma.TransactionClient, userId: string, kind: string, action: StatAction, now: Date, hour: number) {
    // the counts of one kind for one woman are changed by whichever transaction holds the row, one at a time, so a count is never lost (D39)
    await tx.$executeRaw`INSERT INTO "ProactiveKindStat" ("id", "userId", "kind", "updatedAt") VALUES (${randomUUID()}, ${userId}, ${kind}, now()) ON CONFLICT ("userId", "kind") DO NOTHING`;
    await tx.$queryRaw`SELECT "id" FROM "ProactiveKindStat" WHERE "userId" = ${userId} AND "kind" = ${kind} FOR UPDATE`;
    const current = await tx.proactiveKindStat.findUnique({ where: { userId_kind: { userId, kind } } });
    const change = applyAction(current ? statOf(current) : emptyStat(), action, now, hour, POLICY);
    const data = { ...change.stat, lastShownAt: action === 'SHOWN' ? now : undefined };
    await tx.proactiveKindStat.upsert({ where: { userId_kind: { userId, kind } }, create: { userId, kind, ...data }, update: data });
    return change.newlyPaused;
  }

  /** Counts that an item was shown to her (first time only). */
  async markShown(userId: string, id: string, timeZone: string, now = new Date()): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const row = await tx.proactiveObservation.findFirst({ where: { id, userId } });
      if (!row || row.shownAt) return;
      await tx.proactiveObservation.update({ where: { id }, data: { shownAt: now, status: row.status === 'NEW' ? 'SEEN' : row.status, version: { increment: 1 } } });
      await this.bump(tx, userId, row.kind, 'SHOWN', now, localHour(now, timeZone));
    });
  }

  /**
   * One state change by her, version-checked (D39): a stale `expectedVersion` is a conflict, an unknown or another woman's item is the same
   * "not found", and a change the state does not allow is a conflict. Three dismissals in a row pause the kind and say so.
   */
  async act(userId: string, id: string, action: ObservationAction, options: { expectedVersion?: number; reason?: string; timeZone: string; now?: Date }): Promise<{ row: ProactiveObservation; kindPaused: boolean }> {
    const now = options.now ?? new Date();
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.proactiveObservation.findFirst({ where: { id, userId } });
      if (!row) throw new NotFoundException('That item was not found.');
      if (options.expectedVersion !== undefined && options.expectedVersion !== row.version) throw new ConflictException('This item changed since you looked at it.');
      if (!FROM[action].includes(row.status)) throw new ConflictException('That is not possible for this item now.');
      if (row.validUntil.getTime() <= now.getTime() && action !== 'DISMISS') throw new ConflictException('This item is no longer shown.');
      const data: Prisma.ProactiveObservationUpdateInput = { version: { increment: 1 } };
      let stat: StatAction | null = null;
      switch (action) {
        case 'SEEN': data.status = 'SEEN'; data.shownAt = row.shownAt ?? now; stat = 'SHOWN'; break;
        case 'OPEN': data.status = 'OPENED'; data.openedAt = row.openedAt ?? now; data.snoozedUntil = null; stat = row.openedAt ? null : 'OPENED'; break;
        case 'ACT': data.status = 'OPENED'; data.openedAt = row.openedAt ?? now; data.snoozedUntil = null; stat = 'ACTED'; break;
        case 'DISMISS':
          if (options.reason !== undefined && !(DISMISS_REASONS as readonly string[]).includes(options.reason)) throw new ConflictException('That reason is not known.');
          data.status = 'DISMISSED'; data.dismissedAt = now; data.dismissReason = options.reason ?? null; data.snoozedUntil = null; stat = 'DISMISSED'; break;
        case 'SNOOZE': data.status = 'SNOOZED'; data.snoozedUntil = new Date(now.getTime() + SNOOZE_DAYS * 86_400_000); stat = 'SNOOZED'; break;
      }
      // optimistic lock: if another change got there first, this one changes nothing (D39)
      const changed = await tx.proactiveObservation.updateMany({ where: { id, version: row.version }, data: data as Prisma.ProactiveObservationUpdateManyMutationInput });
      if (changed.count === 0) throw new ConflictException('This item changed since you looked at it.');
      const updated = await tx.proactiveObservation.findUniqueOrThrow({ where: { id } });
      const paused = stat ? await this.bump(tx, userId, row.kind, stat, now, localHour(now, options.timeZone)) : false;
      return { row: updated, kindPaused: paused };
    });
  }

  /** Takes an item back because what it rested on no longer holds (D4, D26). A closed item stays as it is. */
  async withdraw(userId: string, id: string, reason: string, now = new Date()): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.proactiveObservation.findFirst({ where: { id, userId } });
      if (!row || row.status === 'WITHDRAWN' || row.status === 'DISMISSED' || row.status === 'EXPIRED') return false;
      await tx.proactiveObservation.update({ where: { id }, data: { status: 'WITHDRAWN', withdrawnAt: now, withdrawnReason: reason.slice(0, 32), snoozedUntil: null, version: { increment: 1 } } });
      await this.bump(tx, userId, row.kind, 'WITHDRAWN', now, 0);
      return true;
    });
  }

  /** Items whose time has passed: closed as expired. */
  async expireDue(now = new Date()): Promise<number> {
    return (await this.prisma.proactiveObservation.updateMany({ where: { status: { in: ['NEW', 'SEEN', 'OPENED', 'SNOOZED'] }, validUntil: { lte: now } }, data: { status: 'EXPIRED', snoozedUntil: null } })).count;
  }

  /** Her items, newest first; never another woman's. */
  list(userId: string, options: { active?: boolean; limit?: number } = {}): Promise<ProactiveObservation[]> {
    return this.prisma.proactiveObservation.findMany({
      where: { userId, ...(options.active ? { status: { in: ['NEW', 'SEEN', 'OPENED', 'SNOOZED'] } } : {}) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: Math.min(Math.max(options.limit ?? 50, 1), 200),
    });
  }

  /** What the caps count: every item made for her in a period, any state. */
  history(userId: string, since: Date): Promise<Array<{ createdAt: Date }>> {
    return this.prisma.proactiveObservation.findMany({ where: { userId, createdAt: { gte: since } }, select: { createdAt: true } });
  }

  async kindStats(userId: string): Promise<Map<KindKey, KindStatLike>> {
    const rows = await this.prisma.proactiveKindStat.findMany({ where: { userId } });
    return new Map(rows.filter((row) => isKindKey(row.kind)).map((row) => [row.kind as KindKey, statOf(row)]));
  }

  /** Her counts with the day each began, for learning (the first date is how long the engine has had to watch). */
  async kindStatRows(userId: string): Promise<Array<{ openHours: number[]; createdAt: Date }>> {
    return this.prisma.proactiveKindStat.findMany({ where: { userId }, select: { openHours: true, createdAt: true } });
  }

  /** How many analyses the engine asked for today, for everyone (the daily budget of D21). */
  analysisRequestsOn(now: Date): Promise<number> {
    const day = new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`);
    return this.prisma.proactiveDecision.count({ where: { day, reasons: { has: 'ANALYSIS_REQUESTED' } } });
  }

  /** The analyses asked for in her name since then, from the decision log (reason codes `ANALYSIS_<key>`). */
  async recentAnalysisRequests(userId: string, since: Date): Promise<Set<string>> {
    const rows = await this.prisma.proactiveDecision.findMany({ where: { userId, day: { gte: since }, reasons: { has: 'ANALYSIS_REQUESTED' } }, select: { reasons: true } });
    return new Set(rows.flatMap((row) => row.reasons.filter((r) => r.startsWith('ANALYSIS_') && r !== 'ANALYSIS_REQUESTED').map((r) => r.slice('ANALYSIS_'.length))));
  }

  /** Everyone's counts, for the aggregate reports only (bounded); the caller keeps only counted women and returns no woman. */
  async statRowsForReport(limit = 100_000): Promise<Array<{ userId: string; kind: string; shown: number; opened: number; acted: number; dismissed: number; snoozed: number; withdrawn: number; pausedUntil: Date | null }>> {
    return this.prisma.proactiveKindStat.findMany({ where: { shown: { gt: 0 } }, select: { userId: true, kind: true, shown: true, opened: true, acted: true, dismissed: true, snoozed: true, withdrawn: true, pausedUntil: true }, take: limit });
  }

  /** The decision log as counts by version, kind, outcome and reason (the women are counted, never named). */
  async decisionCounts(since: Date): Promise<Array<{ policyVersion: string; kind: string; outcome: string; reason: string; count: number; women: number }>> {
    const rows = await this.prisma.$queryRaw<Array<{ policyVersion: string; kind: string; outcome: string; reason: string; count: bigint; women: bigint }>>`
      SELECT d."policyVersion", d."kind", d."outcome"::text AS "outcome", r AS "reason", count(*) AS "count", count(DISTINCT d."userId") AS "women"
      FROM "ProactiveDecision" d, unnest(d."reasons") AS r
      WHERE d."day" >= ${since} AND d."kind" <> 'LOOK_NOW'
      GROUP BY d."policyVersion", d."kind", d."outcome", r`;
    return rows.map((row) => ({ policyVersion: row.policyVersion, kind: row.kind, outcome: row.outcome, reason: row.reason, count: Number(row.count), women: Number(row.women) }));
  }

  /** One day's aggregate for one scope and metric in the M14.3 trend table; the database refuses a value under the floor. */
  async saveMetricDay(day: Date, scope: string, metric: string, women: number, value: number | null): Promise<void> {
    await this.prisma.personalisationMetricDay.upsert({ where: { day_scope_metric: { day, scope, metric } }, create: { day, scope, metric, women, value }, update: { women, value } });
  }

  /** A decision as reason codes only (D36). */
  async logDecision(entry: { userId: string; day: Date; kind: string; outcome: 'CREATED' | 'HELD' | 'SUPPRESSED' | 'WITHDRAWN'; reasons: readonly string[]; policyVersion: string; observationId?: string; runId?: string }): Promise<void> {
    await this.prisma.proactiveDecision.create({ data: { userId: entry.userId, day: entry.day, kind: entry.kind, outcome: entry.outcome, reasons: [...entry.reasons], policyVersion: entry.policyVersion, observationId: entry.observationId ?? null, runId: entry.runId ?? null } });
  }

  startRun(policyVersion: string) {
    return this.prisma.proactiveRun.create({ data: { policyVersion } });
  }

  finishRun(id: string, counts: { women: number; created: number; held: number; suppressed: number; withdrawn: number; failed: number; skipped: number; status: 'OK' | 'PARTIAL' | 'ABORTED' }) {
    return this.prisma.proactiveRun.update({ where: { id }, data: { ...counts, finishedAt: new Date() } });
  }

  // ---------------------------------------------------------------------------------------------------------------- what the engine reads

  /**
   * Facts about dates and states in her life, nothing more (D30): when a pregnancy ended and whether in a birth, when she stopped trying,
   * whether she made a periods-stopped statement, and when a safety notice or an emergency-level one last happened. No value, no text.
   */
  async contextFacts(userId: string, base: Pick<ContextFacts, 'modulesEnabled' | 'discreet' | 'sensitiveNotifyAllowed'>): Promise<ContextFacts> {
    const [pregnancy, trying, statement, notice, crisis] = await Promise.all([
      this.prisma.pregnancy.findFirst({ where: { userId, status: 'ENDED' }, orderBy: [{ endedOn: { sort: 'desc', nulls: 'last' } }, { updatedAt: 'desc' }], select: { endedOn: true, updatedAt: true, outcome: true } }),
      this.prisma.tryingPeriod.findFirst({ where: { userId, endedOn: { not: null }, ending: { in: ['STOPPED', 'PAUSED'] } }, orderBy: { endedOn: 'desc' }, select: { endedOn: true } }),
      this.prisma.periodsStoppedStatement.findFirst({ where: { userId }, select: { id: true } }),
      this.prisma.safetyNotice.findFirst({ where: { userId }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
      this.prisma.safetyNotice.findFirst({ where: { userId, level: 'EMERGENCY_NOW' }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
    ]);
    const ongoing = (await this.prisma.pregnancy.count({ where: { userId, status: 'ONGOING' } })) > 0;
    return {
      subjectIsSelf: true,
      // a pregnancy that is ongoing again after an earlier one ended is not "ended"
      pregnancyEnd: pregnancy && !ongoing ? { at: pregnancy.endedOn ?? pregnancy.updatedAt, birth: pregnancy.outcome === 'LIVE_BIRTH' } : null,
      stoppedTryingAt: trying?.endedOn ?? null,
      periodsStopped: statement !== null,
      lastSafetyNoticeAt: notice?.createdAt ?? null,
      lastCrisisAt: crisis?.createdAt ?? null,
      ...base,
    };
  }

  /** The `type:id` keys of everything a safety notice of the last 30 days names: those records belong to the safety path (D31). */
  async safetyRefs(userId: string, now: Date): Promise<Set<string>> {
    const rows = await this.prisma.safetyNotice.findMany({ where: { userId, createdAt: { gte: new Date(now.getTime() - 30 * 86_400_000) } }, select: { recordKind: true, recordId: true } });
    return new Set(rows.flatMap((row) => [`${row.recordKind.toUpperCase()}:${row.recordId}`, `RECORD:${row.recordId}`, `SYMPTOM:${row.recordId}`, `CYCLE_RECORD:${row.recordId}`, `MEDICATION:${row.recordId}`, `EVENT:${row.recordId}`]));
  }

  /** Her earlier items on the given threads, as the thread rule reads them. */
  async threads(userId: string, threadKeys: readonly string[]): Promise<Map<string, ThreadItem[]>> {
    const out = new Map<string, ThreadItem[]>();
    if (threadKeys.length === 0) return out;
    const rows = await this.prisma.proactiveObservation.findMany({ where: { userId, threadKey: { in: [...threadKeys] } }, orderBy: { createdAt: 'asc' } });
    for (const row of rows) {
      const list = out.get(row.threadKey) ?? [];
      list.push({ dedupeKey: row.dedupeKey, status: row.status, createdAt: row.createdAt, dismissedAt: row.dismissedAt, support: row.support as unknown as SupportRef[], validUntil: row.validUntil });
      out.set(row.threadKey, list);
    }
    return out;
  }

  /** Items that are still shown to her (new, seen, opened or snoozed). */
  activeItems(userId: string): Promise<ProactiveObservation[]> {
    return this.prisma.proactiveObservation.findMany({ where: { userId, status: { in: ['NEW', 'SEEN', 'OPENED', 'SNOOZED'] } }, orderBy: { createdAt: 'asc' } });
  }

  /** The women who have at least one item still shown, after a cursor: the withdrawal sweep goes through only these. */
  async womenWithActiveItems(after: string, take: number): Promise<string[]> {
    const rows = await this.prisma.proactiveObservation.groupBy({ by: ['userId'], where: { status: { in: ['NEW', 'SEEN', 'OPENED', 'SNOOZED'] }, userId: { gt: after } }, orderBy: { userId: 'asc' }, take });
    return rows.map((row) => row.userId);
  }

  /** The women who switched the master switch on, after a cursor, with the time zone and window each chose: the scheduler goes through only these. */
  async womenOptedIn(after: string, take: number): Promise<Array<{ userId: string; timeZone: string; window: string | null }>> {
    // the filter is in the query, so a page is full whenever there are more women: the scheduler stops only when there are none left
    const rows = await this.prisma.preferenceEntry.findMany({
      where: { key: 'proactive.master', status: 'ACTIVE', value: { equals: 'ON' }, userId: { gt: after }, user: { status: 'ACTIVE', deletedAt: null } },
      orderBy: { userId: 'asc' }, take, select: { userId: true },
    });
    const on = rows.map((row) => row.userId);
    if (on.length === 0) return [];
    const [zones, windows] = await Promise.all([
      this.prisma.userPreferences.findMany({ where: { userId: { in: on } }, select: { userId: true, timeZone: true } }),
      this.prisma.preferenceEntry.findMany({ where: { userId: { in: on }, key: 'proactive.window', status: 'ACTIVE' }, select: { userId: true, value: true } }),
    ]);
    const zone = new Map(zones.map((row) => [row.userId, row.timeZone]));
    const window = new Map(windows.map((row) => [row.userId, typeof row.value === 'string' ? row.value : null]));
    return on.map((userId) => ({ userId, timeZone: zone.get(userId) ?? DEFAULT_TIME_ZONE, window: window.get(userId) ?? null }));
  }

  async setNotification(id: string, notificationId: string): Promise<void> {
    await this.prisma.proactiveObservation.updateMany({ where: { id, notificationId: null }, data: { notificationId } });
  }

  /** Digest items made for her that have no pointer notification yet, made since a given time. */
  digestWaiting(userId: string, since: Date): Promise<ProactiveObservation[]> {
    return this.prisma.proactiveObservation.findMany({ where: { userId, delivery: 'DIGEST', notificationId: null, status: { in: ['NEW', 'SEEN'] }, createdAt: { gte: since } }, orderBy: { createdAt: 'asc' } });
  }

  /** Adds one woman's counts to the pass she was part of (D25): numbers only, atomically, so passes running side by side do not lose any. */
  async bumpRun(id: string, delta: { created?: number; held?: number; suppressed?: number; withdrawn?: number; failed?: number; skipped?: number }): Promise<void> {
    await this.prisma.proactiveRun.updateMany({
      where: { id },
      data: {
        created: { increment: delta.created ?? 0 }, held: { increment: delta.held ?? 0 }, suppressed: { increment: delta.suppressed ?? 0 },
        withdrawn: { increment: delta.withdrawn ?? 0 }, failed: { increment: delta.failed ?? 0 }, skipped: { increment: delta.skipped ?? 0 }, finishedAt: new Date(),
      },
    });
  }

  async markRun(id: string, women: number, status: 'OK' | 'PARTIAL' | 'ABORTED'): Promise<void> {
    await this.prisma.proactiveRun.updateMany({ where: { id }, data: { women, status } });
  }

  /** One item, only if it is hers. */
  getOwned(userId: string, id: string): Promise<ProactiveObservation | null> {
    return this.prisma.proactiveObservation.findFirst({ where: { id, userId } });
  }

  /** Her asking FEMME to look now is kept as a decision row of its own kind, so the daily limit needs no new table (D24). */
  async recordLook(userId: string, day: Date, policyVersion: string): Promise<number> {
    await this.prisma.proactiveDecision.create({ data: { userId, day, kind: 'LOOK_NOW', outcome: 'HELD', reasons: ['LOOK_NOW_REQUEST'], policyVersion } });
    return this.looksOn(userId, day);
  }

  looksOn(userId: string, day: Date): Promise<number> {
    return this.prisma.proactiveDecision.count({ where: { userId, day, kind: 'LOOK_NOW' } });
  }

  /** Her recent decisions as reason codes, newest first (D29). */
  recentDecisions(userId: string, since: Date): Promise<Array<{ day: Date; kind: string; outcome: string; reasons: string[] }>> {
    return this.prisma.proactiveDecision.findMany({ where: { userId, createdAt: { gte: since }, kind: { not: 'LOOK_NOW' }, NOT: { reasons: { has: 'ANALYSIS_REQUESTED' } } }, orderBy: { createdAt: 'desc' }, take: 200, select: { day: true, kind: true, outcome: true, reasons: true } });
  }
}

