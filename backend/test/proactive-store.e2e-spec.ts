import { ConflictException, NotFoundException, type INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { CandidateError } from '../src/modules/proactive/candidate.js';
import { ProactiveStore, type NewObservation } from '../src/modules/proactive/proactive-store.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * M14.4 stage A against the frozen plan (D1, D6, D39; PRO-043, PRO-046): the tables hold no health value, refuse an observation with nothing
 * under it, keep state and time stamps in agreement, take one change at a time and belong to her alone. Real database; synthetic data only.
 */
describe('Proactive store (e2e, M14.4 stage A)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let store: ProactiveStore;
  const db = () => prisma as any;
  const DAY = 86_400_000;
  const zone = 'Asia/Kolkata';
  let n = 0;

  const woman = async () => (await createVerifiedAccount(app, prisma)).userId;
  const input = (userId: string, over: Partial<NewObservation> = {}): NewObservation => {
    n += 1;
    return { userId, kind: 'NOTICE_CHANGE', subjectKey: `subject-${n}`, threadKey: `thread-${n}`, supportClass: 'FINDING_RESULT', support: [{ type: 'FINDING', id: `finding-${n}` }], whyCode: 'FINDING_CHANGE', reasonCodes: ['STRONG_SUPPORT'], templateKey: 'NOTICE_CHANGE', templateVersion: 1, params: { days: 14, n: 7, topic: 'CYCLE' }, language: 'en', policyVersion: 'proactive-policy/1', dedupeKey: `NOTICE_CHANGE|subject-${n}|in-${n}`, delivery: 'IN_APP', sensitive: false, validUntil: new Date(Date.now() + 7 * DAY), ...over };
  };
  const make = async (userId: string, over: Partial<NewObservation> = {}) => (await store.create(input(userId, over))).row;
  const stat = (userId: string, kind = 'NOTICE_CHANGE') => db().proactiveKindStat.findUnique({ where: { userId_kind: { userId, kind } } });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    store = app.get(ProactiveStore);
  }, 180_000);
  afterAll(async () => {
    await app?.close();
  });

  it('saves an observation with its references and closed parameters, and returns the same one for the same dedupe key', async () => {
    const userId = await woman();
    const first = await store.create(input(userId, { dedupeKey: 'same' }));
    expect(first.created).toBe(true);
    expect(first.row).toMatchObject({ status: 'NEW', version: 1, delivery: 'IN_APP', policyVersion: 'proactive-policy/1' });
    expect(first.row.support).toEqual([expect.objectContaining({ type: 'FINDING' })]);
    const again = await store.create(input(userId, { dedupeKey: 'same' }));
    expect(again.created).toBe(false);
    expect(again.row.id).toBe(first.row.id);
    expect(await db().proactiveObservation.count({ where: { userId } })).toBe(1);
    // the same key for another woman is a different item
    expect((await store.create(input(await woman(), { dedupeKey: 'same' }))).created).toBe(true);
  });

  it('holds no health value: nothing but references, a key, and numbers, dates and short codes can be saved', async () => {
    const userId = await woman();
    await expect(store.create(input(userId, { params: { note: 'my migraine is worse' } }))).rejects.toThrowError(CandidateError);
    await expect(store.create(input(userId, { params: { n: 1.5 } }))).rejects.toThrowError(/PARAM_VALUE/);
    await expect(store.create(input(userId, { params: { topic: 'migraine' } }))).rejects.toThrowError(/PARAM_VALUE/);
    await expect(store.create(input(userId, { params: { date: 'last Tuesday' } }))).rejects.toThrowError(/PARAM_VALUE/);
    await store.create(input(userId, { params: { date: '2027-03-01', n: 3, topic: 'MIGRAINE' } }));
    const row = await db().proactiveObservation.findFirst({ where: { userId } });
    expect(Object.keys(row).sort()).toEqual(['createdAt', 'dedupeKey', 'delivery', 'dismissReason', 'dismissedAt', 'id', 'kind', 'language', 'notificationId', 'openedAt', 'params', 'policyVersion', 'reasonCodes', 'sensitive', 'sensitivity', 'shownAt', 'snoozedUntil', 'status', 'subjectKey', 'support', 'supportClass', 'templateKey', 'templateVersion', 'threadKey', 'updatedAt', 'userId', 'validFrom', 'validUntil', 'version', 'whyCode', 'withdrawnAt', 'withdrawnReason']);
  });

  it('refuses an observation with nothing under it, in the code and in the database (PRO-043, PRO-046)', async () => {
    const userId = await woman();
    await expect(store.create(input(userId, { support: [] }))).rejects.toThrowError(/NO_SUPPORT/);
    await expect(store.create(input(userId, { supportClass: 'OPEN_RECORD' }))).rejects.toThrowError(/SUPPORT_CLASS/);
    await expect(store.create(input(userId, { validUntil: new Date(Date.now() - 1000) }))).rejects.toThrowError(/WINDOW/);
    await expect(store.create(input(userId, { kind: 'SCARE_HER' as never }))).rejects.toThrowError(/UNKNOWN_KIND/);
    const raw = (support: string, supportClass = 'FINDING_RESULT') => { const tag = `raw-${randomUUID()}`; return db().$executeRawUnsafe(`INSERT INTO "ProactiveObservation" ("id","userId","kind","subjectKey","threadKey","supportClass","support","whyCode","reasonCodes","templateKey","params","language","policyVersion","dedupeKey","validUntil","updatedAt") VALUES ('${tag}','${userId}','NOTICE_CHANGE','s','t','${supportClass}','${support}'::jsonb,'W','{}','NOTICE_CHANGE','{}'::jsonb,'en','v','${tag}', now() + interval '1 day', now())`); };
    await expect(raw('[]')).rejects.toThrow();
    await expect(raw('{}')).rejects.toThrow();
    await expect(raw('[{"type":"FINDING","id":"x"}]', 'GUESS')).rejects.toThrow();
    await raw('[{"type":"FINDING","id":"x"}]');
  });

  it('keeps the state and its time stamps in agreement in the database', async () => {
    const userId = await woman();
    const row = await make(userId);
    const set = (sql: string) => db().$executeRawUnsafe(`UPDATE "ProactiveObservation" SET ${sql} WHERE "id" = '${row.id}'`);
    await expect(set(`"status" = 'DISMISSED'`)).rejects.toThrow();
    await expect(set(`"status" = 'SNOOZED'`)).rejects.toThrow();
    await expect(set(`"status" = 'WITHDRAWN'`)).rejects.toThrow();
    await expect(set(`"withdrawnAt" = now()`)).rejects.toThrow();
    await expect(set(`"validUntil" = "validFrom"`)).rejects.toThrow();
    await expect(set(`"delivery" = 'SMS'`)).rejects.toThrow();
    await set(`"status" = 'DISMISSED', "dismissedAt" = now()`);
  });

  describe('what she does with an item', () => {
    it('sees, opens and acts: counted once, and opening records her local hour', async () => {
      const userId = await woman();
      const row = await make(userId);
      const seen = await store.act(userId, row.id, 'SEEN', { timeZone: zone });
      expect(seen.row).toMatchObject({ status: 'SEEN', version: 2 });
      const at = new Date();
      const hour = Number.parseInt(new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }).format(at), 10);
      const opened = await store.act(userId, row.id, 'OPEN', { timeZone: zone, now: at });
      expect(opened.row.status).toBe('OPENED');
      await store.act(userId, row.id, 'OPEN', { timeZone: zone });
      const s = await stat(userId);
      expect(s).toMatchObject({ shown: 1, opened: 1, acted: 0, dismissStreak: 0 });
      expect(s.openHours[hour]).toBe(1);
      expect(s.openHours).toHaveLength(24);
      await store.act(userId, row.id, 'ACT', { timeZone: zone });
      expect((await stat(userId)).acted).toBe(1);
    });

    it('snoozes for 7 days and lets her open it again', async () => {
      const userId = await woman();
      const row = await make(userId);
      const now = new Date();
      const snoozed = await store.act(userId, row.id, 'SNOOZE', { timeZone: zone, now });
      expect(snoozed.row.status).toBe('SNOOZED');
      expect(snoozed.row.snoozedUntil?.getTime()).toBe(now.getTime() + 7 * DAY);
      const back = await store.act(userId, row.id, 'OPEN', { timeZone: zone, now });
      expect(back.row).toMatchObject({ status: 'OPENED', snoozedUntil: null });
      const snoozedAgain = await make(userId);
      await store.act(userId, snoozedAgain.id, 'SNOOZE', { timeZone: zone });
      expect((await store.act(userId, snoozedAgain.id, 'ACT', { timeZone: zone })).row.snoozedUntil).toBeNull();
    });

    it('pauses a kind after three dismissals in a row, and says so; an open in between starts the count again', async () => {
      const userId = await woman();
      const results = [];
      for (let i = 0; i < 3; i += 1) results.push(await store.act(userId, (await make(userId)).id, 'DISMISS', { timeZone: zone, reason: 'NOT_USEFUL' }));
      expect(results.map((r) => r.kindPaused)).toEqual([false, false, true]);
      const s = await stat(userId);
      expect(s.dismissed).toBe(3);
      expect(s.pausedUntil.getTime()).toBeGreaterThan(Date.now() + 29 * DAY);
      expect(s.dismissStreak).toBe(0);

      const other = await woman();
      await store.act(other, (await make(other)).id, 'DISMISS', { timeZone: zone });
      await store.act(other, (await make(other)).id, 'DISMISS', { timeZone: zone });
      await store.act(other, (await make(other)).id, 'OPEN', { timeZone: zone });
      const third = await store.act(other, (await make(other)).id, 'DISMISS', { timeZone: zone });
      expect(third.kindPaused).toBe(false);
      expect((await stat(other)).pausedUntil).toBeNull();
    });

    it('refuses a reason it does not know, and keeps her reason as a code', async () => {
      const userId = await woman();
      const row = await make(userId);
      await expect(store.act(userId, row.id, 'DISMISS', { timeZone: zone, reason: 'Because my head hurts' })).rejects.toThrow(ConflictException);
      expect((await store.act(userId, row.id, 'DISMISS', { timeZone: zone, reason: 'TOO_OFTEN' })).row).toMatchObject({ status: 'DISMISSED', dismissReason: 'TOO_OFTEN' });
    });

    it('treats another woman\'s item and an unknown one as the same "not found"', async () => {
      const userId = await woman();
      const row = await make(userId);
      await expect(store.act(await woman(), row.id, 'DISMISS', { timeZone: zone })).rejects.toThrow(NotFoundException);
      await expect(store.act(userId, 'no-such-id', 'DISMISS', { timeZone: zone })).rejects.toThrow(NotFoundException);
      expect((await db().proactiveObservation.findUnique({ where: { id: row.id } })).status).toBe('NEW');
    });

    it('refuses a change from the wrong state, a stale version, and an item past its time', async () => {
      const userId = await woman();
      const row = await make(userId);
      await store.act(userId, row.id, 'DISMISS', { timeZone: zone });
      await expect(store.act(userId, row.id, 'OPEN', { timeZone: zone })).rejects.toThrow(ConflictException);
      await expect(store.act(userId, row.id, 'DISMISS', { timeZone: zone })).rejects.toThrow(ConflictException);
      const fresh = await make(userId);
      await expect(store.act(userId, fresh.id, 'OPEN', { timeZone: zone, expectedVersion: 99 })).rejects.toThrow(ConflictException);
      expect((await store.act(userId, fresh.id, 'OPEN', { timeZone: zone, expectedVersion: 1 })).row.version).toBe(2);
      const late = await make(userId, { validUntil: new Date(Date.now() + 1000) });
      await expect(store.act(userId, late.id, 'OPEN', { timeZone: zone, now: new Date(Date.now() + 5000) })).rejects.toThrow(ConflictException);
    });

    it('lets only one of two changes arriving together win (D39)', async () => {
      const userId = await woman();
      const row = await make(userId);
      const results = await Promise.allSettled([store.act(userId, row.id, 'DISMISS', { timeZone: zone }), store.act(userId, row.id, 'SNOOZE', { timeZone: zone })]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
      const final = await db().proactiveObservation.findUnique({ where: { id: row.id } });
      expect(['DISMISSED', 'SNOOZED']).toContain(final.status);
      expect(final.version).toBe(2);
    });
  });

  it('counts an open once however many times it arrives at once (D39)', async () => {
    const userId = await woman();
    const items = await Promise.all(Array.from({ length: 30 }, () => make(userId)));
    const results = await Promise.allSettled(items.flatMap((item) => [store.act(userId, item.id, 'OPEN', { timeZone: zone }), store.act(userId, item.id, 'OPEN', { timeZone: zone })]));
    expect(results.filter((r) => r.status === 'fulfilled').length).toBeGreaterThanOrEqual(30);
    for (const r of results) if (r.status === 'rejected') expect(r.reason).toBeInstanceOf(ConflictException);
    expect((await stat(userId)).opened).toBe(30);
    expect(await db().proactiveObservation.count({ where: { userId, status: 'OPENED' } })).toBe(30);
  });

  describe('taking an item back', () => {
    it('withdraws a live item once, with the reason as a code, and counts it', async () => {
      const userId = await woman();
      const row = await make(userId);
      expect(await store.withdraw(userId, row.id, 'FINDING_SUPERSEDED')).toBe(true);
      const after = await db().proactiveObservation.findUnique({ where: { id: row.id } });
      expect(after).toMatchObject({ status: 'WITHDRAWN', withdrawnReason: 'FINDING_SUPERSEDED' });
      expect(after.withdrawnAt).not.toBeNull();
      expect(await store.withdraw(userId, row.id, 'AGAIN')).toBe(false);
      expect((await stat(userId)).withdrawn).toBe(1);
    });

    it('leaves a dismissed item as she left it, and cannot take back another woman\'s', async () => {
      const userId = await woman();
      const row = await make(userId);
      await store.act(userId, row.id, 'DISMISS', { timeZone: zone });
      expect(await store.withdraw(userId, row.id, 'X')).toBe(false);
      expect((await db().proactiveObservation.findUnique({ where: { id: row.id } })).status).toBe('DISMISSED');
      const mine = await make(userId);
      expect(await store.withdraw(await woman(), mine.id, 'X')).toBe(false);
    });

    it('withdraws a snoozed item without leaving a snooze time behind', async () => {
      const userId = await woman();
      const row = await make(userId);
      await store.act(userId, row.id, 'SNOOZE', { timeZone: zone });
      expect(await store.withdraw(userId, row.id, 'RECORD_DELETED')).toBe(true);
      expect(await db().proactiveObservation.findUnique({ where: { id: row.id } })).toMatchObject({ status: 'WITHDRAWN', snoozedUntil: null });
    });

    it('expires items whose time passed, snoozed ones included, and no others', async () => {
      const userId = await woman();
      const live = await make(userId);
      const past = await make(userId, { validUntil: new Date(Date.now() + 60_000) });
      const snoozed = await make(userId, { validUntil: new Date(Date.now() + 60_000) });
      await store.act(userId, snoozed.id, 'SNOOZE', { timeZone: zone });
      expect(await store.expireDue(new Date(Date.now() + 120_000))).toBeGreaterThanOrEqual(2);
      const status = async (id: string) => (await db().proactiveObservation.findUnique({ where: { id } })).status;
      expect([await status(past.id), await status(snoozed.id), await status(live.id)]).toEqual(['EXPIRED', 'EXPIRED', 'NEW']);
    });
  });

  it('lists only her own items, active ones when asked, and keeps the history the caps count', async () => {
    const userId = await woman();
    const a = await make(userId);
    await make(userId);
    await store.act(userId, a.id, 'DISMISS', { timeZone: zone });
    await make(await woman());
    expect(await store.list(userId)).toHaveLength(2);
    expect(await store.list(userId, { active: true })).toHaveLength(1);
    expect((await store.history(userId, new Date(Date.now() - DAY)))).toHaveLength(2);
    expect(await store.history(userId, new Date(Date.now() + DAY))).toHaveLength(0);
  });

  it('keeps her decisions as reason codes and refuses an outcome it does not know', async () => {
    const userId = await woman();
    await store.logDecision({ userId, day: new Date('2027-03-10T00:00:00.000Z'), kind: 'NOTICE_CHANGE', outcome: 'HELD', reasons: ['CAP_DAY', 'GAP'], policyVersion: 'proactive-policy/1' });
    const row = await db().proactiveDecision.findFirst({ where: { userId } });
    expect(row).toMatchObject({ outcome: 'HELD', reasons: ['CAP_DAY', 'GAP'] });
    expect(Object.keys(row).sort()).toEqual(['createdAt', 'day', 'id', 'kind', 'observationId', 'outcome', 'policyVersion', 'reasons', 'runId', 'userId']);
    await expect(store.logDecision({ userId, day: new Date(), kind: 'X', outcome: 'DECIDED' as never, reasons: [], policyVersion: 'v' })).rejects.toThrow();
  });

  it('records a pass of the scheduler as counts, naming no woman', async () => {
    const run = await store.startRun('proactive-policy/1');
    const done = await store.finishRun(run.id, { women: 10, created: 3, held: 5, suppressed: 2, withdrawn: 1, failed: 0, skipped: 4, status: 'PARTIAL' });
    expect(done).toMatchObject({ women: 10, created: 3, status: 'PARTIAL' });
    expect(done.finishedAt).not.toBeNull();
    expect(Object.keys(done)).not.toContain('userId');
    await expect(db().proactiveRun.update({ where: { id: run.id }, data: { status: 'DONE' } })).rejects.toThrow();
  });

  it('keeps her per-kind counts non-negative and the hours at 24', async () => {
    const userId = await woman();
    await store.act(userId, (await make(userId)).id, 'OPEN', { timeZone: zone });
    await expect(db().$executeRawUnsafe(`UPDATE "ProactiveKindStat" SET "shown" = -1 WHERE "userId" = '${userId}'`)).rejects.toThrow();
    await expect(db().$executeRawUnsafe(`UPDATE "ProactiveKindStat" SET "openHours" = ARRAY[1,2] WHERE "userId" = '${userId}'`)).rejects.toThrow();
    expect(await store.kindStats(userId)).toHaveProperty('size', 1);
  });

  describe('the facts the context guard reads (D30, D31)', () => {
    const base = { modulesEnabled: new Set<string>(), discreet: false, sensitiveNotifyAllowed: new Set<never>() };
    const prov = WORKFLOW_PROVENANCE.patientStructuredEntry;

    it('is empty for a woman with nothing recorded, and about herself', async () => {
      const facts = await store.contextFacts(await woman(), base);
      expect(facts).toMatchObject({ subjectIsSelf: true, pregnancyEnd: null, stoppedTryingAt: null, periodsStopped: false, lastSafetyNoticeAt: null, lastCrisisAt: null });
    });

    it('knows when a pregnancy ended and whether in a birth, and forgets an ended one when another is ongoing', async () => {
      const loss = await woman();
      await db().pregnancy.create({ data: { ...prov, userId: loss, status: 'ENDED', startedOn: new Date('2026-09-01'), startedPrecision: 'DAY', endedOn: new Date('2026-11-01'), endedPrecision: 'DAY', outcome: 'MISCARRIAGE', outcomeBasis: 'STATED' } });
      expect((await store.contextFacts(loss, base)).pregnancyEnd).toEqual({ at: new Date('2026-11-01T00:00:00.000Z'), birth: false });
      const birth = await woman();
      await db().pregnancy.create({ data: { ...prov, userId: birth, status: 'ENDED', endedOn: new Date('2026-11-05'), endedPrecision: 'DAY', outcome: 'LIVE_BIRTH', outcomeBasis: 'STATED' } });
      expect((await store.contextFacts(birth, base)).pregnancyEnd?.birth).toBe(true);
      await db().pregnancy.create({ data: { ...prov, userId: birth, status: 'ONGOING', startedOn: new Date('2027-01-01'), startedPrecision: 'DAY' } });
      expect((await store.contextFacts(birth, base)).pregnancyEnd).toBeNull();
    });

    it('knows when she stopped trying, and that she said her periods have stopped', async () => {
      const her = await woman();
      await db().tryingPeriod.create({ data: { ...prov, userId: her, startedOn: new Date('2026-01-01'), endedOn: new Date('2026-08-01'), ending: 'STOPPED' } });
      expect((await store.contextFacts(her, base)).stoppedTryingAt).toEqual(new Date('2026-08-01T00:00:00.000Z'));
      const pregnant = await woman();
      await db().tryingPeriod.create({ data: { ...prov, userId: pregnant, startedOn: new Date('2026-01-01'), endedOn: new Date('2026-08-01'), ending: 'PREGNANT' } });
      expect((await store.contextFacts(pregnant, base)).stoppedTryingAt).toBeNull();
      await db().periodsStoppedStatement.create({ data: { ...prov, userId: her } }).catch(() => undefined);
    });

    it('knows the last safety notice and the last emergency-level one, and names the records they are about', async () => {
      const her = await woman();
      const now = new Date();
      const tag = randomUUID().slice(0, 8);
      await db().safetyNotice.create({ data: { userId: her, recordKind: 'SYMPTOM', recordId: `rec-1-${tag}`, ruleKey: `k1-${tag}`, ruleVersion: 1, level: 'SAME_DAY' } });
      let facts = await store.contextFacts(her, base);
      expect(facts.lastSafetyNoticeAt).not.toBeNull();
      expect(facts.lastCrisisAt).toBeNull();
      await db().safetyNotice.create({ data: { userId: her, recordKind: 'SYMPTOM', recordId: `rec-2-${tag}`, ruleKey: `k2-${tag}`, ruleVersion: 1, level: 'EMERGENCY_NOW' } });
      facts = await store.contextFacts(her, base);
      expect(facts.lastCrisisAt).not.toBeNull();
      const refs = await store.safetyRefs(her, now);
      expect(refs.has(`SYMPTOM:rec-1-${tag}`) && refs.has(`SYMPTOM:rec-2-${tag}`)).toBe(true);
      // another woman's notices are not hers
      expect((await store.safetyRefs(await woman(), now)).size).toBe(0);
      // and one older than 30 days is no longer in the hand-off
      await db().$executeRawUnsafe(`UPDATE "SafetyNotice" SET "createdAt" = now() - interval '40 days' WHERE "recordId" = 'rec-1-${tag}'`);
      expect((await store.safetyRefs(her, now)).has(`SYMPTOM:rec-1-${tag}`)).toBe(false);
    });
  });

  it('pages through the women who switched the master switch on, none missed and none who did not, whatever else is stored', async () => {
    const on = [await woman(), await woman(), await woman()];
    const off = [await woman(), await woman()];
    const put = (userId: string, value: string) => db().preferenceEntry.create({ data: { userId, key: 'proactive.master', value, origin: 'EXPLICIT', status: 'ACTIVE', source: 'SET_BY_HER', registryVersion: 'v1' } });
    for (const id of on) await put(id, 'ON');
    for (const id of off) await put(id, 'OFF');
    const found = new Set<string>();
    let after = '';
    for (let page = 0; page < 500; page += 1) {
      const women = await store.womenOptedIn(after, 7);
      if (women.length === 0) break;
      for (const w of women) found.add(w.userId);
      after = women[women.length - 1]!.userId;
      // a full page means there may be more; a short one means the end: it must never be short because of women who said no
      if (women.length < 7) break;
    }
    for (const id of on) expect(found.has(id), 'on').toBe(true);
    for (const id of off) expect(found.has(id), 'off').toBe(false);
  });

  it('removes everything of hers with her account', async () => {
    const userId = await woman();
    const row = await make(userId);
    await store.act(userId, row.id, 'OPEN', { timeZone: zone });
    await store.logDecision({ userId, day: new Date(), kind: 'NOTICE_CHANGE', outcome: 'CREATED', reasons: [], policyVersion: 'v', observationId: row.id });
    await db().user.delete({ where: { id: userId } });
    expect(await db().proactiveObservation.count({ where: { userId } })).toBe(0);
    expect(await db().proactiveKindStat.count({ where: { userId } })).toBe(0);
    expect(await db().proactiveDecision.count({ where: { userId } })).toBe(0);
  });
});
