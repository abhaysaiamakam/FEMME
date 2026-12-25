import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { PersonalisationService } from '../src/modules/personalisation/personalisation.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * M14.2 against the frozen plan (D1 to D12): automatic adaptation under the stability rule, its changelog and undo, consent and pause,
 * the daily pass, and the home she is given. Real accounts and database; consent decisions are stood in for. Synthetic data only.
 */
describe('Adaptive experience (e2e, M14.2)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let service: PersonalisationService;
  const decisions = new Map<string, boolean>();
  const http = () => request(app.getHttpServer());
  const db = () => prisma as any;
  const day = (n: number) => { const t = new Date(); return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() - n)); };
  /** Makes everything the engine and she did `n` days older, so that the periods can be tested without waiting. */
  const age = (userId: string, n: number) => db().$executeRawUnsafe(`UPDATE "PreferenceChange" SET "createdAt" = "createdAt" - interval '${n} days' WHERE "userId" = '${userId}'`);

  const woman = async (mode?: 'AUTO') => {
    const created = await createVerifiedAccount(app, prisma);
    decisions.set(`${created.userId}|PERSONALISATION`, true);
    const auth = { Authorization: `Bearer ${(await login(app, created)).accessToken}` };
    if (mode) await http().put('/personalisation/preferences/adaptation.mode').set(auth).send({ value: mode }).expect(200);
    return { userId: created.userId, auth };
  };
  /** `n` days of use, ending yesterday. */
  const use = async (userId: string, kind: string, key: string, n: number, count = 1) => {
    for (let i = 1; i <= n; i += 1) await db().engagementDay.upsert({ where: { userId_day_kind_key: { userId, day: day(i), kind, key } }, create: { userId, day: day(i), kind, key, count }, update: { count } });
  };
  const entry = (userId: string, key: string) => db().preferenceEntry.findUnique({ where: { userId_key: { userId, key } } });
  const view = async (her: { auth: { Authorization: string } }) => (await http().get('/personalisation').set(her.auth).expect(200)).body;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    service = app.get(PersonalisationService);
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockImplementation(async (userId: string, _type: string, purposeKey: string) => ({ authorized: decisions.get(`${userId}|${purposeKey}`) ?? false }) as never);
  }, 180_000);
  afterAll(async () => {
    await app?.close();
  });

  it('changes nothing by itself unless she chose automatic: the default only suggests', async () => {
    const her = await woman();
    await use(her.userId, 'INPUT_METHOD_USED', 'VOICE', 20, 2);
    expect(await service.adapt(her.userId)).toEqual({ applied: null, reason: 'NOT_AUTO' });
    expect((await service.reevaluate(her.userId)).suggested).toContain('input.preferred');
    expect((await view(her)).yours).toEqual([]);
    expect((await http().get('/personalisation/experience').set(her.auth).expect(200)).body.adaptation.mode).toBe('SUGGEST');
  });

  it('applies one explained change when she chose automatic, and shows it as applied automatically', async () => {
    const her = await woman('AUTO');
    await use(her.userId, 'INPUT_METHOD_USED', 'VOICE', 16, 2);
    expect(await service.adapt(her.userId)).toEqual({ applied: 'input.preferred', reason: 'APPLY' });
    expect(await entry(her.userId, 'input.preferred')).toMatchObject({ origin: 'INFERRED', status: 'ACTIVE', source: 'AUTO_APPLIED', value: 'VOICE', evidenceDays: 16 });
    const mine = (await view(her)).yours.find((item: { key: string }) => item.key === 'input.preferred');
    expect(mine).toMatchObject({ label: 'APPLIED_AUTOMATICALLY', confidence: 'MEDIUM' });
    expect(mine.why).toContain('You can undo it');
    const experience = (await http().get('/personalisation/experience').set(her.auth).expect(200)).body;
    expect(experience.preferredInput).toBe('VOICE');
    expect(experience.inputMethods.order[0]).toBe('VOICE');
    expect(experience.inputMethods.order).toHaveLength(5);
    expect(experience.labels['input.preferred']).toMatchObject({ label: 'APPLIED_AUTOMATICALLY' });
    const log = (await http().get('/personalisation/changelog').set(her.auth).expect(200)).body;
    expect(log[0]).toMatchObject({ key: 'input.preferred', kind: 'AUTO_APPLIED', by: 'ENGINE', reason: 'USE_COUNTS_V1', to: 'VOICE' });
    expect(log[0].sentence).toContain('automatic adaptation');
    expect(log.find((row: { kind: string }) => row.kind === 'SET')).toMatchObject({ by: 'HER', reason: null });
  });

  it('waits for enough days: 13 days of use changes nothing', async () => {
    const her = await woman('AUTO');
    await use(her.userId, 'INPUT_METHOD_USED', 'VOICE', 13, 2);
    expect(await service.adapt(her.userId)).toEqual({ applied: null, reason: 'TOO_LITTLE_EVIDENCE' });
    expect(await entry(her.userId, 'input.preferred')).toBeNull();
  });

  it('never replaces a choice she made herself', async () => {
    const her = await woman('AUTO');
    await http().put('/personalisation/preferences/input.preferred').set(her.auth).send({ value: 'MANUAL' }).expect(200);
    await use(her.userId, 'INPUT_METHOD_USED', 'VOICE', 20, 3);
    expect((await service.adapt(her.userId)).applied).toBeNull();
    expect(await entry(her.userId, 'input.preferred')).toMatchObject({ origin: 'EXPLICIT', value: 'MANUAL' });
  });

  it('changes at most one thing in 14 days, and the next after the period', async () => {
    const her = await woman('AUTO');
    await use(her.userId, 'INPUT_METHOD_USED', 'VOICE', 20, 2);
    await use(her.userId, 'QUICK_ACTION_USED', 'log-mood', 20);
    const first = await service.adapt(her.userId);
    expect(first.applied).toBe('input.preferred');
    expect(await service.adapt(her.userId)).toEqual({ applied: null, reason: 'PERIOD_LIMIT' });
    expect(await entry(her.userId, 'quickActions')).toBeNull();
    await age(her.userId, 15);
    expect(await service.adapt(her.userId)).toMatchObject({ applied: 'quickActions' });
    expect(await db().preferenceChange.count({ where: { userId: her.userId, kind: 'AUTO_APPLIED' } })).toBe(2);
  });

  it('does not apply the same value twice', async () => {
    const her = await woman('AUTO');
    await use(her.userId, 'INPUT_METHOD_USED', 'VOICE', 20, 2);
    await service.adapt(her.userId);
    await age(her.userId, 15);
    expect(await service.adapt(her.userId)).toEqual({ applied: null, reason: 'NOTHING_TO_APPLY' });
    expect(await db().preferenceChange.count({ where: { userId: her.userId, kind: 'AUTO_APPLIED' } })).toBe(1);
  });

  it('keeps a current automatic list unless the new one beats it by a clear margin', async () => {
    const her = await woman('AUTO');
    await use(her.userId, 'QUICK_ACTION_USED', 'log-mood', 20, 9);
    expect((await service.adapt(her.userId)).applied).toBe('quickActions');
    expect((await entry(her.userId, 'quickActions')).value).toEqual(['log-mood']);
    // a second action joins at a tenth of the use: the new list is better by only 0.1
    await use(her.userId, 'QUICK_ACTION_USED', 'log-symptom', 20, 1);
    await age(her.userId, 15);
    expect(await service.adapt(her.userId)).toEqual({ applied: null, reason: 'NO_MARGIN' });
    expect((await entry(her.userId, 'quickActions')).value).toEqual(['log-mood']);
    // the second action grows to half of the use: now the margin is clear
    await use(her.userId, 'QUICK_ACTION_USED', 'log-symptom', 20, 9);
    expect((await service.adapt(her.userId)).applied).toBe('quickActions');
    expect((await entry(her.userId, 'quickActions')).value).toEqual(['log-mood', 'log-symptom']);
  });

  it('can be undone, and then leaves that key alone for 30 days', async () => {
    const her = await woman('AUTO');
    await use(her.userId, 'INPUT_METHOD_USED', 'VOICE', 20, 2);
    await service.adapt(her.userId);
    await http().post('/personalisation/preferences/input.preferred/revert').set(her.auth).expect(200);
    expect(await entry(her.userId, 'input.preferred')).toBeNull();
    await age(her.userId, 15);
    expect(await service.adapt(her.userId)).toEqual({ applied: null, reason: 'QUIET_PERIOD' });
    await age(her.userId, 14);
    expect(await service.adapt(her.userId)).toEqual({ applied: null, reason: 'QUIET_PERIOD' });
    await age(her.userId, 2);
    expect((await service.adapt(her.userId)).applied).toBe('input.preferred');
  });

  it('stops at once when consent is withdrawn or collection is paused', async () => {
    const her = await woman('AUTO');
    await use(her.userId, 'INPUT_METHOD_USED', 'VOICE', 20, 2);
    await http().post('/personalisation/collection/pause').set(her.auth).expect(200);
    expect(await service.adapt(her.userId)).toEqual({ applied: null, reason: 'NOT_ALLOWED' });
    await http().post('/personalisation/collection/resume').set(her.auth).expect(200);
    decisions.set(`${her.userId}|PERSONALISATION`, false);
    expect(await service.adapt(her.userId)).toEqual({ applied: null, reason: 'NOT_ALLOWED' });
    expect(await entry(her.userId, 'input.preferred')).toBeNull();
  });

  it('keeps a current automatic choice unless a new one beats it by a clear margin', async () => {
    const her = await woman('AUTO');
    await use(her.userId, 'INPUT_METHOD_USED', 'VOICE', 20, 3);
    await use(her.userId, 'INPUT_METHOD_USED', 'CHAT', 20, 2);
    await service.adapt(her.userId);
    expect((await entry(her.userId, 'input.preferred')).value).toBe('VOICE');
    // use drifts: CHAT is now only slightly ahead: no change
    await db().engagementDay.deleteMany({ where: { userId: her.userId } });
    await use(her.userId, 'INPUT_METHOD_USED', 'VOICE', 20, 5);
    await use(her.userId, 'INPUT_METHOD_USED', 'CHAT', 20, 6);
    await age(her.userId, 15);
    expect((await service.adapt(her.userId)).applied).toBeNull();
    expect((await entry(her.userId, 'input.preferred')).value).toBe('VOICE');
    // CHAT clearly ahead: changes
    await db().engagementDay.deleteMany({ where: { userId: her.userId } });
    await use(her.userId, 'INPUT_METHOD_USED', 'VOICE', 20, 1);
    await use(her.userId, 'INPUT_METHOD_USED', 'CHAT', 20, 9);
    await age(her.userId, 15);
    expect((await service.adapt(her.userId)).applied).toBe('input.preferred');
    expect((await entry(her.userId, 'input.preferred')).value).toBe('CHAT');
  });

  it('runs the daily pass over everyone with recent use, and one failure does not stop the others', async () => {
    const a = await woman('AUTO');
    const b = await woman('AUTO');
    const c = await woman('AUTO');
    for (const her of [a, b, c]) await use(her.userId, 'INPUT_METHOD_USED', 'VOICE', 16, 2);
    const original = service.reevaluate.bind(service);
    const spy = vi.spyOn(service, 'reevaluate').mockImplementation(async (userId: string, now?: Date) => {
      if (userId === b.userId) throw new Error('synthetic failure');
      return original(userId, now);
    });
    const result = await service.reevaluateAll(new Date(), 1, 5000);
    spy.mockRestore();
    expect(result.failed).toBeGreaterThanOrEqual(1);
    expect(result.women).toBeGreaterThanOrEqual(3);
    expect(await entry(a.userId, 'input.preferred')).toMatchObject({ source: 'AUTO_APPLIED' });
    expect(await entry(b.userId, 'input.preferred')).toBeNull();
    expect(await entry(c.userId, 'input.preferred')).toMatchObject({ source: 'AUTO_APPLIED' });
  });

  it('gives each woman only her own changelog, and needs a login', async () => {
    await http().get('/personalisation/changelog').expect(401);
    const one = await woman('AUTO');
    const other = await woman();
    await use(one.userId, 'INPUT_METHOD_USED', 'VOICE', 16, 2);
    await service.adapt(one.userId);
    expect((await http().get('/personalisation/changelog').set(other.auth).expect(200)).body).toEqual([]);
    expect((await http().get('/personalisation/changelog?limit=1').set(one.auth).expect(200)).body).toHaveLength(1);
  });

  it('builds her template from the modules she switched on, and from nothing else', async () => {
    const her = await woman();
    const cold = (await http().get('/personalisation/experience').set(her.auth).expect(200)).body;
    expect(cold.template.contexts.map((c: { key: string }) => c.key)).toEqual(['documents']);
    expect(cold.layout.widgets.timeline.map((widget: { key: string }) => widget.key)).toContain('timeline');
    await http().put('/health/profile/me/modules/cycle-tracking').set(her.auth).send({ enabled: true }).expect(200);
    const warm = (await http().get('/personalisation/experience').set(her.auth).expect(200)).body;
    expect(warm.template.contexts.map((c: { key: string }) => c.key)).toContain('cycle-tracking');
    expect(warm.layout.widgets.cycle.map((widget: { source: string }) => widget.source)).toContain('/health/cycle-predictions');
    expect(JSON.stringify(warm.template)).not.toMatch(/pcos|migraine|thyroid/i);
    // heavy use of a section never adds a condition she did not choose
    await use(her.userId, 'FEATURE_OPENED', 'conditions', 20, 5);
    expect(JSON.stringify((await http().get('/personalisation/experience').set(her.auth).expect(200)).body.template)).not.toMatch(/pcos|migraine|thyroid/i);
  });

  it('is part of the same isolation: applying a change writes no health record', async () => {
    const her = await woman('AUTO');
    const tables = ['medicalCondition', 'symptomEntry', 'cycleRecord', 'healthEvent', 'aiMessage', 'aiMemoryItem'];
    const count = () => Promise.all(tables.map((table) => db()[table].count({ where: { userId: her.userId } }).catch(() => db()[table].count())));
    const before = await count();
    await use(her.userId, 'FEATURE_OPENED', 'cycle', 20, 3);
    await service.reevaluate(her.userId);
    expect(await count()).toEqual(before);
  });
});
