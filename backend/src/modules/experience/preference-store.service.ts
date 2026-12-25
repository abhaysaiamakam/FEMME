import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, Prisma, type PreferenceEntry } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { ConsentService } from '../consent/consent.service.js';
import { CONSENT_PURPOSES } from '../consent/consent-purposes.js';
import { HOW_OF_KIND, OUTCOME_WINDOW_DAYS, placedOf, placedSharePct, USE_KIND_OF_KEY } from './outcome-math.js';
import { normaliseValue, PREFERENCE_KEYS, PREFERENCE_REGISTRY_VERSION, PreferenceValueError } from './preference-registry.js';

export const HISTORY_PER_KEY = 20;

export interface Snapshot {
  value: unknown;
  origin: 'EXPLICIT' | 'INFERRED';
  status: 'ACTIVE' | 'SUGGESTED' | 'REJECTED';
  source: string;
}

export const snapshotOf = (entry: PreferenceEntry | null): Snapshot | null => (entry ? { value: entry.value, origin: entry.origin, status: entry.status, source: entry.source } : null);
const json = (value: Snapshot | null) => (value === null ? Prisma.DbNull : (value as unknown as Prisma.InputJsonValue));

/**
 * The one place a preference is written when she chooses it, and the one place a change is recorded (M14.5 D15). Her screens, the
 * controlled action in FEMME AI chat and the automatic adaptation of M14.2 all go through here, so there is **one authoritative store** and
 * one history: a value she sets by chat is validated by the same registry, versioned by the same counter and undone by the same revert.
 * It holds no health data and no use counts.
 */
@Injectable()
export class PreferenceStoreService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly consent: ConsentService,
  ) {}

  requireKey(key: string): void {
    if (!PREFERENCE_KEYS.includes(key)) throw new NotFoundException('That is not a preference FEMME keeps.');
  }

  /** The audit record holds what kind of change happened, never a value. */
  async note(userId: string, op: string, extra: Record<string, string | number | boolean> = {}): Promise<void> {
    try {
      await this.audit.record({ subjectId: userId, actorId: userId, action: AuditAction.UPDATE, resourceType: 'PERSONALISATION', resourceId: null, metadata: { op, ...extra } });
    } catch {
      // the record is a courtesy to her; the change itself is already made
    }
  }

  async change(tx: Prisma.TransactionClient, userId: string, key: string, kind: Prisma.PreferenceChangeCreateInput['kind'], before: Snapshot | null, after: Snapshot | null, revertedChangeId?: string, by: { actor: 'HER' | 'ENGINE'; reason: string } = { actor: 'HER', reason: '' }) {
    const created = await tx.preferenceChange.create({ data: { userId, key, kind, actor: by.actor, reason: by.actor === 'ENGINE' ? by.reason : null, before: json(before), after: json(after), revertedChangeId: revertedChangeId ?? null } });
    const old = await tx.preferenceChange.findMany({ where: { userId, key }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: HISTORY_PER_KEY, select: { id: true } });
    if (old.length > 0) await tx.preferenceChange.deleteMany({ where: { id: { in: old.map((row) => row.id) } } });
    if (await this.counted(tx, userId)) await this.recordOutcome(tx, userId, key, kind, before, created.id, created.createdAt, revertedChangeId);
    return created;
  }

  /** Outcomes are kept only with her PERSONALISATION consent and while collection is not paused (M14.3 D2, D4), the same rule as use counts. */
  private async counted(tx: Prisma.TransactionClient, userId: string): Promise<boolean> {
    const purpose = CONSENT_PURPOSES.PERSONALISATION;
    if (!(await this.consent.checkConsent(userId, purpose.consentType, purpose.key, tx)).authorized) return false;
    return !((await tx.personalisationControl.findUnique({ where: { userId }, select: { collectionPaused: true } }))?.collectionPaused ?? false);
  }

  /**
   * What became of this change, kept after the 20-change history has rolled over (M14.3 D2): the key, how it came about, the day, and what
   * share of the related use fell on what she had placed first just before. **No value is stored.** A suggestion changes nothing, so it has no outcome.
   */
  private async recordOutcome(tx: Prisma.TransactionClient, userId: string, key: string, kind: string, before: Snapshot | null, changeId: string, at: Date, revertedChangeId?: string): Promise<void> {
    const day = new Date(`${at.toISOString().slice(0, 10)}T00:00:00.000Z`);
    if (kind === 'REVERTED' && revertedChangeId) await tx.adaptationOutcome.updateMany({ where: { changeId: revertedChangeId, userId, revertedOn: null }, data: { revertedOn: day } });
    const how = HOW_OF_KIND[kind];
    if (!how) return;
    let shareBeforePct: number | null = null;
    const useKind = USE_KIND_OF_KEY[key];
    if (useKind) {
      const since = new Date(day.getTime() - OUTCOME_WINDOW_DAYS * 86_400_000);
      const rows = await tx.engagementDay.findMany({ where: { userId, kind: useKind, day: { gte: since, lt: day } }, select: { key: true, count: true } });
      shareBeforePct = placedSharePct(rows, placedOf(key, before?.value));
    }
    await tx.adaptationOutcome.upsert({ where: { changeId }, create: { userId, changeId, key, how, appliedOn: day, shareBeforePct }, update: {} });
  }

  /** The version of what she has stored for a key (0 when nothing), for a change that must name what she was shown. */
  /**
   * What a learning pass needs to know before the engine may change one preference by itself (M14.4 D28): she chose automatic adaptation,
   * consented, has not paused, did not set the key herself, and when the engine and she last acted on it. Read only.
   */
  async autoFacts(userId: string, key: string): Promise<{ autoAllowed: boolean; explicit: boolean; value: unknown; lastAutoChangeAt: Date | null; lastHerNoAt: Date | null }> {
    this.requireKey(key);
    const purpose = CONSENT_PURPOSES.PERSONALISATION;
    const [consent, control, mode, entry, lastAuto, lastNo, notHelpful] = await Promise.all([
      this.consent.checkConsent(userId, purpose.consentType, purpose.key),
      this.prisma.personalisationControl.findUnique({ where: { userId }, select: { collectionPaused: true } }),
      this.prisma.preferenceEntry.findUnique({ where: { userId_key: { userId, key: 'adaptation.mode' } } }),
      this.prisma.preferenceEntry.findUnique({ where: { userId_key: { userId, key } } }),
      this.prisma.preferenceChange.findFirst({ where: { userId, kind: 'AUTO_APPLIED' }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
      this.prisma.preferenceChange.findFirst({ where: { userId, key, kind: { in: ['REJECTED', 'REVERTED', 'CLEARED'] } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
      this.prisma.adaptationFeedback.findFirst({ where: { userId, key, verdict: 'NOT_HELPFUL' }, orderBy: { updatedAt: 'desc' }, select: { updatedAt: true } }),
    ]);
    const nos = [lastNo?.createdAt, notHelpful?.updatedAt].filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime());
    return {
      autoAllowed: consent.authorized && !(control?.collectionPaused ?? false) && mode?.status === 'ACTIVE' && mode.value === 'AUTO',
      explicit: entry?.origin === 'EXPLICIT' && entry.status === 'ACTIVE',
      value: entry?.status === 'ACTIVE' ? entry.value : null,
      lastAutoChangeAt: lastAuto?.createdAt ?? null,
      lastHerNoAt: nos[0] ?? null,
    };
  }

  /** Which of these women may be counted in a report about personalisation or what it shows: consent active and collection not paused (the one rule, M14.3 D2). */
  async countedWomen(userIds: readonly string[]): Promise<Set<string>> {
    const purpose = CONSENT_PURPOSES.PERSONALISATION;
    const paused = new Set((await this.prisma.personalisationControl.findMany({ where: { userId: { in: [...userIds] }, collectionPaused: true }, select: { userId: true } })).map((row) => row.userId));
    const keep = new Set<string>();
    for (const userId of userIds) {
      if (paused.has(userId)) continue;
      if ((await this.consent.checkConsent(userId, purpose.consentType, purpose.key)).authorized) keep.add(userId);
    }
    return keep;
  }

  /** The engine changes one preference by itself, the way M14.2 does: written as inferred, explained in her changelog, undoable. */
  async applyAuto(userId: string, key: string, value: string, evidence: { days: number; share: number }, reason: string): Promise<void> {
    this.requireKey(key);
    const normalised = normaliseValue(key, value);
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.preferenceEntry.findUnique({ where: { userId_key: { userId, key } } });
      const data = { value: normalised as Prisma.InputJsonValue, origin: 'INFERRED' as const, status: 'ACTIVE' as const, source: 'AUTO_APPLIED', evidenceDays: evidence.days, evidenceShare: evidence.share, rejectedAt: null, registryVersion: PREFERENCE_REGISTRY_VERSION };
      const row = existing
        ? await tx.preferenceEntry.update({ where: { id: existing.id }, data: { ...data, version: { increment: 1 } } })
        : await tx.preferenceEntry.create({ data: { userId, key, ...data } });
      await this.change(tx, userId, key, 'AUTO_APPLIED', snapshotOf(existing), snapshotOf(row), undefined, { actor: 'ENGINE', reason });
    });
    await this.note(userId, 'AUTO_APPLIED', { key });
  }

  async versionOf(userId: string, key: string): Promise<number> {
    return (await this.prisma.preferenceEntry.findUnique({ where: { userId_key: { userId, key } }, select: { version: true } }))?.version ?? 0;
  }

  /** She sets a preference. Validated by the registry; refused if it changed since she looked (`expectedVersion`). */
  async setExplicit(userId: string, key: string, value: unknown, expectedVersion?: number): Promise<PreferenceEntry> {
    this.requireKey(key);
    let normalised: string | string[];
    try {
      normalised = normaliseValue(key, value);
    } catch (error) {
      if (error instanceof PreferenceValueError) throw new BadRequestException(error.message);
      throw error;
    }
    const result = await this.prisma.$transaction(async (tx) => {
      const current = await tx.preferenceEntry.findUnique({ where: { userId_key: { userId, key } } });
      if (expectedVersion !== undefined && (current?.version ?? 0) !== expectedVersion) throw new ConflictException('This preference changed since you last looked. Reload it and try again.');
      const data = { value: normalised as Prisma.InputJsonValue, origin: 'EXPLICIT' as const, status: 'ACTIVE' as const, source: 'SET_BY_HER', evidenceDays: null, evidenceShare: null, rejectedAt: null, registryVersion: PREFERENCE_REGISTRY_VERSION };
      const row = current
        ? await tx.preferenceEntry.update({ where: { id: current.id }, data: { ...data, version: { increment: 1 } } })
        : await tx.preferenceEntry.create({ data: { userId, key, ...data } });
      await this.change(tx, userId, key, 'SET', snapshotOf(current), snapshotOf(row));
      return row;
    });
    await this.note(userId, 'SET', { key });
    return result;
  }
}
