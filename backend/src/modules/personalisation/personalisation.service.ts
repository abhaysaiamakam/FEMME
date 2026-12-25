import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';

import { Prisma, type PreferenceEntry } from '../../generated/prisma/client.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { CONSENT_PURPOSES } from '../consent/consent-purposes.js';
import { ConsentService } from '../consent/consent.service.js';
import { PreferencesService } from '../health-profile/preferences.service.js';
import { LifeStageService } from '../life-stage/life-stage.service.js';
import { ModuleSelectionService } from '../onboarding/module-selection.service.js';
import { ExperienceContextService } from '../experience/experience-context.service.js';
import { PreferenceStoreService, snapshotOf, type Snapshot } from '../experience/preference-store.service.js';
import { addDays, dayInZone, infer, INFERENCE, shareOf } from './inference.js';
import { confidenceBand, decide, type Decision } from './stability.js';
import {
  isEngagementEvent,
  PREFERENCE_REGISTRY_VERSION,
  PREFERENCES,
  type EngagementKindName,
} from '../experience/preference-registry.js';

const PURPOSE = CONSENT_PURPOSES.PERSONALISATION;

const labelOf = (entry: PreferenceEntry): string => (entry.origin === 'EXPLICIT' ? 'SET_BY_YOU' : entry.source === 'AUTO_APPLIED' ? 'APPLIED_AUTOMATICALLY' : entry.status === 'SUGGESTED' ? 'SUGGESTED' : entry.status === 'REJECTED' ? 'DECLINED' : 'ACCEPTED_SUGGESTION');

/**
 * Her preference store and its transparency (M14.1, frozen plan D1 to D8). Everything here is about her experience, none of it is a
 * health record, and **no health, findings, cross-condition or AI-context code reads these tables** (PAH-007, PAH-012; an
 * architecture test proves it). The audit record holds what kind of change happened, never a value.
 */
@Injectable()
export class PersonalisationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly consent: ConsentService,
    private readonly preferences: PreferencesService,
    private readonly modules: ModuleSelectionService,
    private readonly lifeStage: LifeStageService,
    private readonly context: ExperienceContextService,
    private readonly store: PreferenceStoreService,
  ) {}

  /** What each key is, what it may hold and its default: for her screens. */
  registry() {
    return { version: PREFERENCE_REGISTRY_VERSION, preferences: Object.values(PREFERENCES).map((d) => ({ key: d.key, title: d.title, kind: d.kind, allowed: d.allowed, max: d.max ?? null, defaultValue: d.defaultValue, suggestedFromUse: d.inferFrom !== null })) };
  }

  private requireKey(key: string): void {
    this.store.requireKey(key);
  }

  private async consented(userId: string): Promise<boolean> {
    return (await this.consent.checkConsent(userId, PURPOSE.consentType, PURPOSE.key)).authorized;
  }

  private async paused(userId: string): Promise<boolean> {
    return (await this.prisma.personalisationControl.findUnique({ where: { userId }, select: { collectionPaused: true } }))?.collectionPaused ?? false;
  }

  private note(userId: string, op: string, extra: Record<string, string | number | boolean> = {}): Promise<void> {
    return this.store.note(userId, op, extra);
  }

  // ---------------------------------------------------------------- controls

  async set(userId: string, key: string, value: unknown, expectedVersion?: number) {
    return this.entryView(await this.store.setExplicit(userId, key, value, expectedVersion));
  }

  async clear(userId: string, key: string) {
    this.requireKey(key);
    await this.prisma.$transaction(async (tx) => {
      const current = await tx.preferenceEntry.findUnique({ where: { userId_key: { userId, key } } });
      if (!current) return;
      await tx.preferenceEntry.delete({ where: { id: current.id } });
      await this.store.change(tx, userId, key, 'CLEARED', snapshotOf(current), null);
    });
    await this.note(userId, 'CLEARED', { key });
    return { key, cleared: true };
  }

  async answer(userId: string, key: string, answer: 'ACCEPT' | 'REJECT') {
    this.requireKey(key);
    const row = await this.prisma.$transaction(async (tx) => {
      const current = await tx.preferenceEntry.findUnique({ where: { userId_key: { userId, key } } });
      if (!current || current.status !== 'SUGGESTED') throw new NotFoundException('There is no suggestion to answer for this preference.');
      const next =
        answer === 'ACCEPT'
          ? await tx.preferenceEntry.update({ where: { id: current.id }, data: { status: 'ACTIVE', source: 'ACCEPTED_SUGGESTION', version: { increment: 1 } } })
          : await tx.preferenceEntry.update({ where: { id: current.id }, data: { status: 'REJECTED', rejectedAt: new Date(), version: { increment: 1 } } });
      await this.store.change(tx, userId, key, answer === 'ACCEPT' ? 'ACCEPTED' : 'REJECTED', snapshotOf(current), snapshotOf(next));
      return next;
    });
    await this.note(userId, answer === 'ACCEPT' ? 'ACCEPTED' : 'REJECTED', { key });
    return this.entryView(row);
  }

  /** Undoes the most recent change to one key that has not been undone. An undo is not itself undone: she sets the value again. */
  async revert(userId: string, key: string) {
    this.requireKey(key);
    const outcome = await this.prisma.$transaction(async (tx) => {
      const history = await tx.preferenceChange.findMany({ where: { userId, key }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
      const undone = new Set(history.map((row) => row.revertedChangeId).filter((id): id is string => id !== null));
      const target = history.find((row) => row.kind !== 'REVERTED' && !undone.has(row.id));
      if (!target) throw new NotFoundException('There is no change to undo for this preference.');
      const current = await tx.preferenceEntry.findUnique({ where: { userId_key: { userId, key } } });
      const before = target.before as unknown as Snapshot | null;
      if (before === null) {
        if (current) await tx.preferenceEntry.delete({ where: { id: current.id } });
      } else {
        const data = { value: before.value as Prisma.InputJsonValue, origin: before.origin, status: before.status, source: before.source, rejectedAt: before.status === 'REJECTED' ? new Date() : null, registryVersion: PREFERENCE_REGISTRY_VERSION };
        if (current) await tx.preferenceEntry.update({ where: { id: current.id }, data: { ...data, version: { increment: 1 } } });
        else await tx.preferenceEntry.create({ data: { userId, key, ...data } });
      }
      await this.store.change(tx, userId, key, 'REVERTED', snapshotOf(current), before, target.id);
      return { key, reverted: target.kind, restored: before !== null };
    });
    await this.note(userId, 'REVERTED', { key });
    return outcome;
  }

  /** INFERRED: suggestions and what she accepted from them. MINE: every key personalisation owns. ALL: those, the counts and the pause switch. Her settings elsewhere are never touched. */
  async reset(userId: string, level: 'INFERRED' | 'MINE' | 'ALL') {
    const result = await this.prisma.$transaction(async (tx) => {
      const entries = await tx.preferenceEntry.findMany({ where: { userId, ...(level === 'INFERRED' ? { origin: 'INFERRED' } : {}) } });
      for (const entry of entries) {
        await tx.preferenceEntry.delete({ where: { id: entry.id } });
        await this.store.change(tx, userId, entry.key, 'RESET', snapshotOf(entry), null);
      }
      let counts = 0;
      if (level === 'ALL') {
        counts = (await tx.engagementDay.deleteMany({ where: { userId } })).count;
        await tx.adaptationOutcome.deleteMany({ where: { userId } });
        await tx.adaptationFeedback.deleteMany({ where: { userId } });
        await tx.personalisationControl.deleteMany({ where: { userId } });
      }
      return { level, preferencesRemoved: entries.length, countsRemoved: counts };
    });
    await this.note(userId, 'RESET', { level });
    return result;
  }

  async pause(userId: string) {
    await this.prisma.personalisationControl.upsert({ where: { userId }, create: { userId, collectionPaused: true, pausedAt: new Date() }, update: { collectionPaused: true, pausedAt: new Date() } });
    await this.note(userId, 'PAUSED');
    return { collectionPaused: true };
  }

  async resume(userId: string) {
    await this.prisma.personalisationControl.upsert({ where: { userId }, create: { userId, collectionPaused: false }, update: { collectionPaused: false, pausedAt: null } });
    await this.note(userId, 'RESUMED');
    return { collectionPaused: false };
  }

  // -------------------------------------------------------------- engagement

  /** Counts a controlled list of uses for today in her zone. Without her consent, or while paused, nothing at all is written. */
  async record(userId: string, events: ReadonlyArray<{ kind: string; key: string }>, now = new Date()) {
    for (const event of events) if (!isEngagementEvent(event.kind, event.key)) throw new BadRequestException('That kind of use is not counted.');
    if (!(await this.consented(userId))) return { collecting: false, reason: 'NO_CONSENT', recorded: 0 };
    if (await this.paused(userId)) return { collecting: false, reason: 'PAUSED', recorded: 0 };
    const zone = (await this.preferences.getMine(userId)).timeZone;
    const day = new Date(`${dayInZone(now, zone)}T00:00:00.000Z`);
    const tally = new Map<string, { kind: EngagementKindName; key: string; count: number }>();
    for (const event of events) {
      const id = `${event.kind}:${event.key}`;
      const entry = tally.get(id) ?? { kind: event.kind as EngagementKindName, key: event.key, count: 0 };
      entry.count += 1;
      tally.set(id, entry);
    }
    await this.prisma.$transaction(async (tx) => {
      for (const entry of tally.values()) {
        await tx.engagementDay.upsert({
          where: { userId_day_kind_key: { userId, day, kind: entry.kind, key: entry.key } },
          create: { userId, day, kind: entry.kind, key: entry.key, count: entry.count },
          update: { count: { increment: entry.count } },
        });
      }
    });
    return { collecting: true, reason: null, recorded: events.length };
  }

  async forget(userId: string) {
    // what became of her changes is evaluation of the same use: forgetting the counts forgets it too (M14.3 D2)
    const removed = await this.prisma.$transaction(async (tx) => {
      await tx.adaptationOutcome.deleteMany({ where: { userId } });
      return (await tx.engagementDay.deleteMany({ where: { userId } })).count;
    });
    await this.note(userId, 'COUNTS_FORGOTTEN', { rows: removed });
    return { countsRemoved: removed };
  }

  // ------------------------------------------------------------ suggestions

  /** Works out suggestions from the last 30 days of counts and stores them as suggestions only. Never applies one, never overrides her own choice. */
  async refreshSuggestions(userId: string, now = new Date()) {
    const consented = await this.consented(userId);
    const zone = (await this.preferences.getMine(userId)).timeZone;
    const today = dayInZone(now, zone);
    const since = new Date(`${addDays(today, -(INFERENCE.windowDays - 1))}T00:00:00.000Z`);
    const rows = consented ? await this.prisma.engagementDay.findMany({ where: { userId, day: { gte: since } } }) : [];
    const suggestions = infer(rows.map((row) => ({ day: row.day.toISOString().slice(0, 10), kind: row.kind, key: row.key, count: row.count })));
    const reofferBefore = new Date(now.getTime() - INFERENCE.reofferAfterDays * 86_400_000);
    const created: string[] = [];
    await this.prisma.$transaction(async (tx) => {
      created.length = 0; // the transaction may run again after a deadlock
      const current = await tx.preferenceEntry.findMany({ where: { userId } });
      const byKey = new Map(current.map((entry) => [entry.key, entry]));
      // a suggestion nothing supports any more (or that her withdrawn consent no longer allows) goes away
      for (const entry of current) {
        if (entry.status === 'SUGGESTED' && !suggestions.some((s) => s.key === entry.key)) await tx.preferenceEntry.delete({ where: { id: entry.id } });
      }
      for (const suggestion of suggestions) {
        const existing = byKey.get(suggestion.key);
        if (existing && (existing.status === 'ACTIVE' || (existing.status === 'REJECTED' && existing.rejectedAt !== null && existing.rejectedAt > reofferBefore))) continue;
        const data = { value: suggestion.value as Prisma.InputJsonValue, origin: 'INFERRED' as const, status: 'SUGGESTED' as const, source: 'USE_COUNTS_V1', evidenceDays: suggestion.evidenceDays, evidenceShare: suggestion.evidenceShare, rejectedAt: null, registryVersion: PREFERENCE_REGISTRY_VERSION };
        if (existing) {
          if (existing.status === 'SUGGESTED' && JSON.stringify(existing.value) === JSON.stringify(suggestion.value)) continue;
          await tx.preferenceEntry.update({ where: { id: existing.id }, data: { ...data, version: { increment: 1 } } });
        } else {
          await tx.preferenceEntry.create({ data: { userId, key: suggestion.key, ...data } });
        }
        created.push(suggestion.key);
        await this.store.change(tx, userId, suggestion.key, 'SUGGESTED', snapshotOf(existing ?? null), { value: suggestion.value, origin: 'INFERRED', status: 'SUGGESTED', source: 'USE_COUNTS_V1' }, undefined, { actor: 'ENGINE', reason: 'USE_COUNTS_V1' });
      }
    });
    return { consented, daysRead: new Set(rows.map((row) => row.day.toISOString())).size, suggested: created };
  }

  // ------------------------------------------------------------ adaptation (M14.2)

  /**
   * Applies at most one change by itself, and only when she chose `AUTO`, has given her consent and has not paused: enough days of
   * use, a clear margin over what she has now, nothing changed by the engine lately, and nothing she said no to lately. Her own
   * explicit choice is never replaced. Every change is explained and undoable.
   */
  async adapt(userId: string, now = new Date()): Promise<{ applied: string | null; reason: Decision | 'NOT_ALLOWED' | 'NOT_AUTO' | 'NOTHING_TO_APPLY' }> {
    if (!(await this.consented(userId)) || (await this.paused(userId))) return { applied: null, reason: 'NOT_ALLOWED' };
    const mode = await this.prisma.preferenceEntry.findUnique({ where: { userId_key: { userId, key: 'adaptation.mode' } } });
    if (!mode || mode.status !== 'ACTIVE' || mode.value !== 'AUTO') return { applied: null, reason: 'NOT_AUTO' };

    const counts = await this.windowCounts(userId, now);
    const candidates = infer(counts).sort((a, b) => b.evidenceDays - a.evidenceDays || a.key.localeCompare(b.key));
    const entries = new Map((await this.prisma.preferenceEntry.findMany({ where: { userId } })).map((entry) => [entry.key, entry]));
    const lastAuto = await this.prisma.preferenceChange.findFirst({ where: { userId, kind: 'AUTO_APPLIED' }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
    const noKinds = ['REJECTED', 'REVERTED', 'CLEARED'] as const;
    let firstReason: Decision | 'NOTHING_TO_APPLY' = 'NOTHING_TO_APPLY';
    for (const candidate of candidates) {
      const existing = entries.get(candidate.key);
      if (existing?.origin === 'EXPLICIT' && existing.status === 'ACTIVE') continue;
      if (existing?.status === 'ACTIVE' && JSON.stringify(existing.value) === JSON.stringify(candidate.value)) continue;
      const lastNo = await this.prisma.preferenceChange.findFirst({ where: { userId, key: candidate.key, kind: { in: [...noKinds] } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
      const currentShare = existing?.status === 'ACTIVE' ? shareOf(counts, candidate.key, existing.value) : null;
      // "not helpful" about this key counts as a no, from the day she said it (M14.3 D1)
      const notHelpful = await this.prisma.adaptationFeedback.findFirst({ where: { userId, key: candidate.key, verdict: 'NOT_HELPFUL' }, orderBy: { updatedAt: 'desc' }, select: { updatedAt: true } });
      const lastHerNoAt = [lastNo?.createdAt, notHelpful?.updatedAt].filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
      const decision = decide({ candidate, currentShare, now, lastAutoChangeAt: lastAuto?.createdAt ?? null, lastHerNoAt });
      if (decision !== 'APPLY') {
        if (firstReason === 'NOTHING_TO_APPLY') firstReason = decision;
        continue;
      }
      await this.prisma.$transaction(async (tx) => {
        const data = { value: candidate.value as Prisma.InputJsonValue, origin: 'INFERRED' as const, status: 'ACTIVE' as const, source: 'AUTO_APPLIED', evidenceDays: candidate.evidenceDays, evidenceShare: candidate.evidenceShare, rejectedAt: null, registryVersion: PREFERENCE_REGISTRY_VERSION };
        const row = existing
          ? await tx.preferenceEntry.update({ where: { id: existing.id }, data: { ...data, version: { increment: 1 } } })
          : await tx.preferenceEntry.create({ data: { userId, key: candidate.key, ...data } });
        await this.store.change(tx, userId, candidate.key, 'AUTO_APPLIED', snapshotOf(existing ?? null), snapshotOf(row), undefined, { actor: 'ENGINE', reason: 'USE_COUNTS_V1' });
      });
      await this.note(userId, 'AUTO_APPLIED', { key: candidate.key });
      return { applied: candidate.key, reason: 'APPLY' };
    }
    return { applied: null, reason: firstReason };
  }

  private async windowCounts(userId: string, now: Date) {
    const zone = (await this.preferences.getMine(userId)).timeZone;
    const since = new Date(`${addDays(dayInZone(now, zone), -(INFERENCE.windowDays - 1))}T00:00:00.000Z`);
    const rows = await this.prisma.engagementDay.findMany({ where: { userId, day: { gte: since } } });
    return rows.map((row) => ({ day: row.day.toISOString().slice(0, 10), kind: row.kind, key: row.key, count: row.count }));
  }

  /** One woman's pass: apply what the rule allows (only if she chose it), then refresh her suggestions. */
  async reevaluate(userId: string, now = new Date()) {
    const adapted = await this.adapt(userId, now);
    const refreshed = await this.refreshSuggestions(userId, now);
    return { applied: adapted.applied, suggested: refreshed.suggested };
  }

  /** The daily pass over every woman with recent counts: bounded pages, and one failure never stops the others. */
  async reevaluateAll(now = new Date(), pageSize = 200, maxPages = 50) {
    const since = new Date(now.getTime() - INFERENCE.windowDays * 86_400_000);
    let after = '';
    const result = { women: 0, applied: 0, failed: 0 };
    for (let page = 0; page < maxPages; page += 1) {
      const rows = await this.prisma.engagementDay.groupBy({ by: ['userId'], where: { day: { gte: since }, userId: { gt: after } }, orderBy: { userId: 'asc' }, take: pageSize });
      if (rows.length === 0) break;
      for (const row of rows) {
        after = row.userId;
        result.women += 1;
        try {
          if ((await this.reevaluate(row.userId, now)).applied) result.applied += 1;
        } catch {
          result.failed += 1;
        }
      }
      if (rows.length < pageSize) break;
    }
    return result;
  }

  /** What changed in her experience and why, newest first: hers, the engine's, and undos. */
  async changelog(userId: string, limit = 50) {
    const rows = await this.prisma.preferenceChange.findMany({ where: { userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: Math.min(Math.max(limit, 1), 100) });
    const sentence: Record<string, string> = {
      SET: 'You changed this.',
      CLEARED: 'You cleared this.',
      SUGGESTED: 'FEMME suggested this from how you use it. Nothing changed.',
      ACCEPTED: 'You accepted a suggestion.',
      REJECTED: 'You said no to a suggestion.',
      RESET: 'You reset this.',
      REVERTED: 'You undid a change.',
      AUTO_APPLIED: 'FEMME applied this because you chose automatic adaptation and use it on many days.',
    };
    return rows.map((row) => ({
      id: row.id,
      key: row.key,
      title: PREFERENCES[row.key]?.title ?? row.key,
      kind: row.kind,
      by: row.actor,
      reason: row.reason,
      sentence: sentence[row.kind],
      to: (row.after as Snapshot | null)?.value ?? null,
      at: row.createdAt.toISOString(),
    }));
  }

  // -------------------------------------------------------------------- views

  private entryView(entry: PreferenceEntry) {
    const definition = PREFERENCES[entry.key];
    return {
      key: entry.key,
      title: definition?.title ?? entry.key,
      value: entry.value,
      origin: entry.origin,
      status: entry.status,
      source: entry.source,
      why:
        entry.origin === 'EXPLICIT'
          ? 'You chose this.'
          : entry.source === 'AUTO_APPLIED'
            ? `FEMME applied this because you use it on many days (${entry.evidenceDays} of the last ${INFERENCE.windowDays}) and you allowed automatic adaptation. You can undo it.`
          : entry.status === 'SUGGESTED'
            ? `Suggested because you used it on ${entry.evidenceDays} different days in the last ${INFERENCE.windowDays}. Nothing changes unless you accept it.`
            : entry.status === 'REJECTED'
              ? 'You said no to this suggestion. It will not be offered again for a while.'
              : 'You accepted this suggestion.',
      label: labelOf(entry),
      confidence: entry.origin === 'INFERRED' ? confidenceBand(entry.evidenceDays, entry.evidenceShare) : null,
      evidenceDays: entry.evidenceDays,
      evidenceShare: entry.evidenceShare,
      version: entry.version,
      since: entry.updatedAt.toISOString(),
    };
  }

  /** Everything personalisation holds about her, and everything it reads from elsewhere, each with where it came from. */
  async view(userId: string) {
    const [entries, control, consented, settings, experience, stage, countDays] = await Promise.all([
      this.prisma.preferenceEntry.findMany({ where: { userId }, orderBy: { key: 'asc' } }),
      this.prisma.personalisationControl.findUnique({ where: { userId } }),
      this.consented(userId),
      this.preferences.getMine(userId),
      this.modules.experience(userId),
      this.lifeStage.current(userId),
      this.prisma.engagementDay.groupBy({ by: ['day'], where: { userId } }),
    ]);
    const paused = control?.collectionPaused ?? false;
    const shown = entries.map((entry) => this.entryView(entry));
    return {
      registryVersion: PREFERENCE_REGISTRY_VERSION,
      collection: { consent: consented, paused, collecting: consented && !paused, daysHeld: countDays.length, keptDays: INFERENCE.keepDays },
      yours: shown.filter((entry) => entry.status === 'ACTIVE'),
      suggestions: shown.filter((entry) => entry.status === 'SUGGESTED'),
      declined: shown.filter((entry) => entry.status === 'REJECTED'),
      readFromElsewhere: [
        { what: 'Language', value: settings.language, where: 'Settings' },
        { what: 'Time zone', value: settings.timeZone, where: 'Settings' },
        { what: 'How you like to interact', value: settings.interactionMode, where: 'Settings' },
        { what: 'How much detail in explanations', value: settings.explanationDetail, where: 'Settings' },
        { what: 'Journeys you chose', value: experience.journeys.map((journey) => journey.key), where: 'Your journeys' },
        { what: 'Modules switched on', value: experience.modules.map((module) => module.key), where: 'Your modules' },
        { what: 'Life stage you confirmed', value: stage.stage, where: 'Your life stage' },
      ],
      note: 'Nothing here is a health record, and how you use FEMME is never treated as a sign of any health condition.',
    };
  }

  async experience(userId: string) {
    const context = await this.context.read(userId);
    const label = (entry: (typeof context.entries)[number]) => (entry.origin === 'EXPLICIT' ? 'SET_BY_YOU' : entry.source === 'AUTO_APPLIED' ? 'APPLIED_AUTOMATICALLY' : 'ACCEPTED_SUGGESTION');
    const provenance = Object.fromEntries(
      context.entries.map((entry) => [entry.key, { label: label(entry) as 'SET_BY_YOU' | 'ACCEPTED_SUGGESTION' | 'APPLIED_AUTOMATICALLY', confidence: entry.origin === 'INFERRED' ? confidenceBand(entry.evidenceDays, entry.evidenceShare) : null }]),
    );
    const resolved = this.context.resolve(context, provenance);
    return {
      ...resolved,
      /** Which version of her inputs this experience was built from; FEMME AI and the other surfaces report the same one. */
      version: context.version,
      journeys: context.selection.journeys,
      interestedJourneys: context.selection.interestedJourneys,
      modules: context.selection.modules,
      lifeStage: context.stage,
      interaction: { mode: context.interactionMode, detail: context.explanationDetail, language: context.language },
      note: 'This only arranges what you see. It never hides a record, a module or a condition, and every section is still reachable.',
    };
  }
}
