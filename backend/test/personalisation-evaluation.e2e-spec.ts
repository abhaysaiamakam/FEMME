import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { EvaluationService } from '../src/modules/personalisation/evaluation.service.js';
import { OutcomesService } from '../src/modules/personalisation/outcomes.service.js';
import { PersonalisationService } from '../src/modules/personalisation/personalisation.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/**
 * M14.3 against the frozen plan (D1 to D10): her feedback, what became of each change, the aggregate evaluation with its floor of five,
 * and the advice that changes nothing. Real accounts and database; consent decisions are stood in for. Synthetic data only.
 */
describe('Personalisation evaluation (e2e, M14.3)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let service: PersonalisationService;
  let outcomes: OutcomesService;
  let evaluation: EvaluationService;
  const staff = new Map<string, TestStaff>();
  const decisions = new Map<string, boolean>();
  const http = () => request(app.getHttpServer());
  const db = () => prisma as any;
  const day = (n: number) => { const t = new Date(); return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() - n)); };

  const woman = async (opts: { consent?: boolean; auto?: boolean } = {}) => {
    const created = await createVerifiedAccount(app, prisma);
    decisions.set(`${created.userId}|PERSONALISATION`, opts.consent !== false);
    const auth = { Authorization: `Bearer ${(await login(app, created)).accessToken}` };
    if (opts.auto) await http().put('/personalisation/preferences/adaptation.mode').set(auth).send({ value: 'AUTO' }).expect(200);
    return { userId: created.userId, auth };
  };
  const use = async (userId: string, kind: string, key: string, n: number, count = 1, from = 1) => {
    for (let i = from; i < from + n; i += 1) await db().engagementDay.upsert({ where: { userId_day_kind_key: { userId, day: day(i), kind, key } }, create: { userId, day: day(i), kind, key, count }, update: { count } });
  };
  const outcomeRows = (userId: string) => db().adaptationOutcome.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } });
  const autoChange = async (userId: string) => {
    await use(userId, 'INPUT_METHOD_USED', 'VOICE', 16, 2);
    expect((await service.adapt(userId)).applied).toBe('input.preferred');
    return (await db().preferenceChange.findFirst({ where: { userId, kind: 'AUTO_APPLIED' } })).id as string;
  };
  const report = async (days = 90) => (await http().get(`/staff/personalisation/evaluation?days=${days}`).set(staffBearer(staff.get('security')!.token)).expect(200)).body;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    service = app.get(PersonalisationService);
    outcomes = app.get(OutcomesService);
    evaluation = app.get(EvaluationService);
    staff.set('security', await createStaff(app, prisma, [StaffRole.SECURITY], 'm143-security'));
    staff.set('support', await createStaff(app, prisma, [StaffRole.SUPPORT], 'm143-support'));
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockImplementation(async (userId: string, _type: string, purposeKey: string) => ({ authorized: decisions.get(`${userId}|${purposeKey}`) === true }) as never);
  }, 180_000);
  afterAll(async () => {
    vi.restoreAllMocks();
    await removeTestStaff(prisma);
    await app?.close();
  });

  it('keeps what became of a change only with her consent and while collection is not paused, and never keeps a value', async () => {
    const her = await woman();
    await http().put('/personalisation/preferences/input.preferred').set(her.auth).send({ value: 'VOICE' }).expect(200);
    const rows = await outcomeRows(her.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ key: 'input.preferred', how: 'SET_BY_HER' });
    expect(JSON.stringify(rows[0])).not.toContain('VOICE');
    expect(Object.keys(rows[0]).sort()).toEqual(['appliedOn', 'changeId', 'createdAt', 'how', 'id', 'key', 'revertedOn', 'settledOn', 'shareAfterPct', 'shareBeforePct', 'useAfter', 'useBefore', 'userId']);

    const noConsent = await woman({ consent: false });
    await http().put('/personalisation/preferences/input.preferred').set(noConsent.auth).send({ value: 'VOICE' }).expect(200);
    expect(await outcomeRows(noConsent.userId)).toHaveLength(0);

    const paused = await woman();
    await http().post('/personalisation/collection/pause').set(paused.auth).expect((r) => expect([200, 201, 204, 404]).toContain(r.status));
    await db().personalisationControl.upsert({ where: { userId: paused.userId }, create: { userId: paused.userId, collectionPaused: true }, update: { collectionPaused: true } });
    await http().put('/personalisation/preferences/input.preferred').set(paused.auth).send({ value: 'VOICE' }).expect(200);
    expect(await outcomeRows(paused.userId)).toHaveLength(0);
  });

  it('records an undo on the change it undid, and shows her what became of it in plain words', async () => {
    const her = await woman({ auto: true });
    const changeId = await autoChange(her.userId);
    expect((await outcomeRows(her.userId)).find((r: any) => r.changeId === changeId)).toMatchObject({ how: 'AUTO_APPLIED', revertedOn: null });
    await http().post('/personalisation/preferences/input.preferred/revert').set(her.auth).expect(200);
    const rows = await outcomeRows(her.userId);
    expect(rows.find((r: any) => r.changeId === changeId).revertedOn).not.toBeNull();
    expect(rows.some((r: any) => r.how === 'REVERTED')).toBe(true);

    const mine = (await http().get('/personalisation/outcomes').set(her.auth).expect(200)).body;
    const auto = mine.find((m: any) => m.changeId === changeId);
    expect(auto).toMatchObject({ how: 'AUTO_APPLIED', kept: false, yourAnswer: null });
    expect(auto.sentence).toContain('automatic');
    expect(JSON.stringify(mine)).not.toContain('"value"');
    await http().get('/personalisation/outcomes').expect(401);
  });

  it('takes her answer on one of her own changes: hers only, one per change, and changeable', async () => {
    const her = await woman({ auto: true });
    const other = await woman();
    const changeId = await autoChange(her.userId);
    await http().post(`/personalisation/changelog/${changeId}/feedback`).set(other.auth).send({ verdict: 'HELPFUL' }).expect(404);
    await http().post('/personalisation/changelog/no-such-change/feedback').set(her.auth).send({ verdict: 'HELPFUL' }).expect(404);
    await http().post(`/personalisation/changelog/${changeId}/feedback`).set(her.auth).send({ verdict: 'MAYBE' }).expect(400);
    await http().post(`/personalisation/changelog/${changeId}/feedback`).set(her.auth).send({ verdict: 'HELPFUL', note: 'free text' }).expect((r) => expect([200, 400]).toContain(r.status));
    await http().post(`/personalisation/changelog/${changeId}/feedback`).send({ verdict: 'HELPFUL' }).expect(401);

    await http().post(`/personalisation/changelog/${changeId}/feedback`).set(her.auth).send({ verdict: 'HELPFUL' }).expect(200);
    const second = (await http().post(`/personalisation/changelog/${changeId}/feedback`).set(her.auth).send({ verdict: 'NOT_HELPFUL' }).expect(200)).body;
    expect(second).toMatchObject({ verdict: 'NOT_HELPFUL', quietDays: 30, offerUndo: true });
    const stored = await db().adaptationFeedback.findMany({ where: { userId: her.userId } });
    expect(stored).toHaveLength(1);
    expect(stored[0].verdict).toBe('NOT_HELPFUL');
    expect(Object.keys(stored[0]).sort()).toEqual(['changeId', 'createdAt', 'id', 'key', 'updatedAt', 'userId', 'verdict']);
    expect((await http().get('/personalisation/outcomes').set(her.auth).expect(200)).body.find((m: any) => m.changeId === changeId).yourAnswer).toBe('NOT_HELPFUL');
  });

  it('treats "not helpful" as a no: it never undoes by itself, and holds a different automatic choice for that setting for 30 days', async () => {
    const her = await woman({ auto: true });
    const changeId = await autoChange(her.userId);
    // she is now using quick entry far more, which would be a new automatic choice once the 14-day period has passed
    await db().$executeRawUnsafe(`UPDATE "PreferenceChange" SET "createdAt" = "createdAt" - interval '15 days' WHERE "userId" = '${her.userId}'`);
    await db().engagementDay.deleteMany({ where: { userId: her.userId, key: 'VOICE' } });
    await use(her.userId, 'INPUT_METHOD_USED', 'QUICK', 20, 9, 1);
    // without her answer the engine would go ahead and change this very setting (this proves the test can fail)
    const control = await woman({ auto: true });
    await autoChange(control.userId);
    await db().$executeRawUnsafe(`UPDATE "PreferenceChange" SET "createdAt" = "createdAt" - interval '15 days' WHERE "userId" = '${control.userId}'`);
    await db().engagementDay.deleteMany({ where: { userId: control.userId, key: 'VOICE' } });
    await use(control.userId, 'INPUT_METHOD_USED', 'QUICK', 20, 9, 1);
    const age = (id: string) => db().$executeRawUnsafe(`UPDATE "PreferenceChange" SET "createdAt" = "createdAt" - interval '15 days' WHERE "userId" = '${id}'`);
    const applied = async (id: string) => { const keys: string[] = []; for (let i = 0; i < 4; i += 1) { const r = await service.adapt(id); if (r.applied) keys.push(r.applied); await age(id); } return keys; };
    expect(await applied(control.userId)).toContain('input.preferred');

    await http().post(`/personalisation/changelog/${changeId}/feedback`).set(her.auth).send({ verdict: 'NOT_HELPFUL' }).expect(200);
    const valueOf = async () => (await db().preferenceEntry.findUnique({ where: { userId_key: { userId: her.userId, key: 'input.preferred' } } }));
    expect(await valueOf()).toMatchObject({ status: 'ACTIVE', source: 'AUTO_APPLIED', value: 'VOICE' });
    // 29 days after she said it the setting is still held, however many times the period limit would have allowed a change
    await db().adaptationFeedback.updateMany({ where: { userId: her.userId }, data: { updatedAt: new Date(Date.now() - 29 * 86_400_000) } });
    expect(await applied(her.userId)).not.toContain('input.preferred');
    expect((await valueOf()).value).toBe('VOICE');
    // 31 days after, it is free again
    await db().adaptationFeedback.updateMany({ where: { userId: her.userId }, data: { updatedAt: new Date(Date.now() - 31 * 86_400_000) } });
    expect(await applied(her.userId)).toContain('input.preferred');
    expect((await valueOf()).value).toBe('QUICK');
  });

  it('settles a change with the use before and after it, from her own counts', async () => {
    const her = await woman();
    await use(her.userId, 'QUICK_ACTION_USED', 'log-pain', 8, 4, 20); // 20..27 days ago: before
    await use(her.userId, 'QUICK_ACTION_USED', 'log-mood', 6, 1, 20);
    await http().put('/personalisation/preferences/quickActions').set(her.auth).send({ value: ['log-pain', 'log-mood', 'log-sleep', 'log-symptom', 'log-medication', 'log-food'] }).expect(200);
    const row = (await outcomeRows(her.userId))[0];
    await db().adaptationOutcome.update({ where: { id: row.id }, data: { appliedOn: day(16) } });
    await db().preferenceChange.update({ where: { id: row.changeId }, data: { createdAt: day(16) } });
    await use(her.userId, 'QUICK_ACTION_USED', 'log-pain', 5, 3, 1);
    expect((await outcomes.settle()).settled).toBeGreaterThanOrEqual(1);
    const settled = (await outcomeRows(her.userId))[0];
    expect(settled.settledOn).not.toBeNull();
    expect(settled.useAfter).toBeGreaterThan(0);
    expect(settled.shareAfterPct).toBe(100);
    // a second pass does not change it
    await outcomes.settle();
    expect((await outcomeRows(her.userId))[0].settledOn.getTime()).toBe(settled.settledOn.getTime());
  });

  it('shows staff aggregates only: behind the permission, with every figure under five withheld, and no woman or value', async () => {
    const group = [await woman(), await woman(), await woman()];
    for (const her of group) await http().put('/personalisation/preferences/input.preferred').set(her.auth).send({ value: 'VOICE' }).expect(200);
    await http().get('/staff/personalisation/evaluation').expect(401);
    await http().get('/staff/personalisation/evaluation').set(staffBearer(staff.get('support')!.token)).expect(403);
    await http().get('/staff/personalisation/evaluation/trend').set(staffBearer(staff.get('support')!.token)).expect(403);
    const body = await report();
    expect(body.floor).toBe(5);
    for (const scope of body.scopes) for (const c of Object.values(scope.metrics) as Array<{ women: number; value: number | null }>) if (c.women < 5) expect(c.value).toBeNull();
    const text = JSON.stringify(body);
    for (const her of group) expect(text).not.toContain(her.userId);
    expect(text).not.toContain('VOICE');
    expect(body.reminderUsefulness).toMatchObject({ status: 'AVAILABLE', at: 'GET /staff/proactive/usefulness' });
    for (const r of body.recommendations) expect(r.status).toBe('ADVISORY_NOTHING_CHANGED');
    expect(body.limits.join(' ')).toContain('cannot show that anyone');
  });

  it('shows a figure once five women stand behind it, and withdrawing one woman\'s consent removes her at once', async () => {
    const before = (await report()).scopes.find((s: any) => s.scope === 'ALL').metrics.SET_BY_HER.women as number;
    const group = [await woman(), await woman(), await woman(), await woman(), await woman()];
    for (const her of group) await http().put('/personalisation/preferences/input.preferred').set(her.auth).send({ value: 'VOICE' }).expect(200);
    const after = (await report()).scopes.find((s: any) => s.scope === 'ALL').metrics.SET_BY_HER;
    expect(after.women).toBe(before + 5);
    expect(after.value).not.toBeNull();
    decisions.set(`${group[0]!.userId}|PERSONALISATION`, false);
    expect((await report()).scopes.find((s: any) => s.scope === 'ALL').metrics.SET_BY_HER.women).toBe(before + 4);
    await db().personalisationControl.upsert({ where: { userId: group[1]!.userId }, create: { userId: group[1]!.userId, collectionPaused: true }, update: { collectionPaused: true } });
    expect((await report()).scopes.find((s: any) => s.scope === 'ALL').metrics.SET_BY_HER.women).toBe(before + 3);
  });

  it('keeps the daily aggregates without a woman, and the database refuses a figure for fewer than five', async () => {
    expect((await evaluation.snapshot()).rows).toBeGreaterThan(0);
    const trend = (await http().get('/staff/personalisation/evaluation/trend?metric=SET_BY_HER').set(staffBearer(staff.get('security')!.token)).expect(200)).body;
    expect(trend.length).toBeGreaterThan(0);
    expect(Object.keys(trend[0]).sort()).toEqual(['day', 'reason', 'value', 'women']);
    await expect(db().$executeRawUnsafe(`INSERT INTO "PersonalisationMetricDay" ("id","day","scope","metric","women","value") VALUES ('floor-test', CURRENT_DATE, 'floor-test', 'X', 4, 9)`)).rejects.toThrow();
  });

  it('changes nothing about anyone when the evaluation runs', async () => {
    const her = await woman({ auto: true });
    await autoChange(her.userId);
    const snapshot = async () => JSON.stringify([await db().preferenceEntry.findMany({ where: { userId: her.userId }, orderBy: { key: 'asc' } }), await db().preferenceChange.count({ where: { userId: her.userId } })]);
    const before = await snapshot();
    await report();
    await evaluation.snapshot();
    await outcomes.settle();
    expect(await snapshot()).toBe(before);
  });

  it('forgets what became of her changes when she forgets her counts, and with her account', async () => {
    const her = await woman({ auto: true });
    const changeId = await autoChange(her.userId);
    await http().post(`/personalisation/changelog/${changeId}/feedback`).set(her.auth).send({ verdict: 'HELPFUL' }).expect(200);
    await service.forget(her.userId);
    expect(await outcomeRows(her.userId)).toHaveLength(0);
    expect(await db().adaptationFeedback.count({ where: { userId: her.userId } })).toBe(1);
    await service.reset(her.userId, 'ALL');
    expect(await db().adaptationFeedback.count({ where: { userId: her.userId } })).toBe(0);

    const gone = await woman();
    await http().put('/personalisation/preferences/input.preferred').set(gone.auth).send({ value: 'VOICE' }).expect(200);
    const changeOfGone = (await outcomeRows(gone.userId))[0].changeId;
    await http().post(`/personalisation/changelog/${changeOfGone}/feedback`).set(gone.auth).send({ verdict: 'HELPFUL' }).expect(200);
    await db().user.delete({ where: { id: gone.userId } });
    expect(await outcomeRows(gone.userId)).toHaveLength(0);
    expect(await db().adaptationFeedback.count({ where: { userId: gone.userId } })).toBe(0);
  });
});
