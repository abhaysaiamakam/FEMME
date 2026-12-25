import { Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { PREFERENCES } from '../experience/preference-registry.js';
import { OUTCOME_WINDOW_DAYS, USE_KIND_OF_KEY, placedOf, placedSharePct } from '../experience/outcome-math.js';
import { PreferenceStoreService, type Snapshot } from '../experience/preference-store.service.js';

export type Verdict = 'HELPFUL' | 'NOT_HELPFUL';

const SENTENCE: Record<string, string> = {
  SET_BY_HER: 'You changed this yourself.',
  AUTO_APPLIED: 'FEMME applied this because you chose automatic adaptation.',
  ACCEPTED: 'You accepted a suggestion.',
  REJECTED: 'You said no to a suggestion.',
  CLEARED: 'You cleared this.',
  RESET: 'You reset this.',
  REVERTED: 'You undid a change.',
};

/**
 * Her answer to "was this helpful?" and what became of each change (M14.3 D1, D2, D7). Feedback is **never a health record** (INT-051):
 * a code, no text, no value. It starts the same quiet days as an undo when she calls an automatic change not helpful, and offers the undo;
 * it never undoes anything itself.
 */
@Injectable()
export class OutcomesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly store: PreferenceStoreService,
  ) {}

  /** Her answer about one change of hers. A change that is not hers, or does not exist, is the same "not found". */
  async feedback(userId: string, changeId: string, verdict: Verdict) {
    const change = await this.prisma.preferenceChange.findFirst({ where: { id: changeId, userId }, select: { id: true, key: true, kind: true } });
    const outcome = change ? null : await this.prisma.adaptationOutcome.findFirst({ where: { changeId, userId }, select: { key: true, how: true } });
    if (!change && !outcome) throw new NotFoundException('That change was not found.');
    const key = (change?.key ?? outcome?.key) as string;
    const kind = change?.kind ?? outcome?.how;
    if (kind === 'SUGGESTED') throw new NotFoundException('That change was not found.');
    await this.prisma.adaptationFeedback.upsert({ where: { userId_changeId: { userId, changeId } }, create: { userId, changeId, key, verdict }, update: { verdict } });
    await this.store.note(userId, 'ADAPTATION_FEEDBACK', { key, verdict });
    const current = await this.prisma.preferenceEntry.findUnique({ where: { userId_key: { userId, key } }, select: { origin: true, status: true } });
    const canUndo = verdict === 'NOT_HELPFUL' && current?.status === 'ACTIVE' && current.origin === 'INFERRED';
    return { changeId, key, verdict, quietDays: verdict === 'NOT_HELPFUL' && (kind === 'AUTO_APPLIED' || kind === 'ACCEPTED') ? 30 : 0, offerUndo: canUndo };
  }

  /** What became of her changes, in plain sentences. No score about her health, and no value. */
  async mine(userId: string, limit = 50) {
    const rows = await this.prisma.adaptationOutcome.findMany({ where: { userId }, orderBy: [{ appliedOn: 'desc' }, { id: 'desc' }], take: Math.min(Math.max(limit, 1), 100) });
    const answers = new Map((await this.prisma.adaptationFeedback.findMany({ where: { userId, changeId: { in: rows.map((row) => row.changeId) } } })).map((row) => [row.changeId, row.verdict]));
    return rows.map((row) => ({
      changeId: row.changeId,
      key: row.key,
      title: PREFERENCES[row.key]?.title ?? row.key,
      how: row.how,
      sentence: SENTENCE[row.how] ?? 'This changed.',
      on: row.appliedOn.toISOString().slice(0, 10),
      kept: row.revertedOn === null,
      undoneOn: row.revertedOn?.toISOString().slice(0, 10) ?? null,
      useBefore: row.useBefore,
      useAfter: row.useAfter,
      easier: row.shareBeforePct !== null && row.shareAfterPct !== null ? row.shareAfterPct - row.shareBeforePct : null,
      yourAnswer: answers.get(row.changeId) ?? null,
    }));
  }

  /**
   * Fills in the use of the 14 days before and after for changes old enough to judge. Reads her own counts only; a change whose own
   * value has rolled out of the history still gets the counts, without the share after.
   */
  async settle(now = new Date(), batch = 500): Promise<{ settled: number }> {
    const today = new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`);
    const cutoff = new Date(today.getTime() - OUTCOME_WINDOW_DAYS * 86_400_000);
    const rows = await this.prisma.adaptationOutcome.findMany({ where: { settledOn: null, appliedOn: { lte: cutoff } }, orderBy: { appliedOn: 'asc' }, take: batch });
    let settled = 0;
    for (const row of rows) {
      try {
        const kind = USE_KIND_OF_KEY[row.key];
        let useBefore: number | null = null;
        let useAfter: number | null = null;
        let shareAfterPct: number | null = null;
        let shareBeforePct: number | null = row.shareBeforePct;
        if (kind) {
          const before = new Date(row.appliedOn.getTime() - OUTCOME_WINDOW_DAYS * 86_400_000);
          const after = new Date(row.appliedOn.getTime() + OUTCOME_WINDOW_DAYS * 86_400_000);
          const [b, a] = await Promise.all([
            this.prisma.engagementDay.findMany({ where: { userId: row.userId, kind, day: { gte: before, lt: row.appliedOn } }, select: { key: true, count: true } }),
            this.prisma.engagementDay.findMany({ where: { userId: row.userId, kind, day: { gte: row.appliedOn, lt: after } }, select: { key: true, count: true } }),
          ]);
          useBefore = b.reduce((sum, r) => sum + r.count, 0);
          useAfter = a.reduce((sum, r) => sum + r.count, 0);
          const change = await this.prisma.preferenceChange.findFirst({ where: { id: row.changeId, userId: row.userId }, select: { before: true, after: true } });
          shareAfterPct = placedSharePct(a, placedOf(row.key, (change?.after as Snapshot | null)?.value));
          // measured again from the day of the change itself, so a count that arrived late is still counted
          if (change) shareBeforePct = placedSharePct(b, placedOf(row.key, (change.before as Snapshot | null)?.value));
        }
        await this.prisma.adaptationOutcome.update({ where: { id: row.id }, data: { useBefore, useAfter, shareBeforePct, shareAfterPct, settledOn: today } });
        settled += 1;
      } catch {
        // one change that cannot be settled never stops the others
      }
    }
    return { settled };
  }
}
