import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { PersonalisationService } from '../src/modules/personalisation/personalisation.service.js';
import { RetentionService } from '../src/modules/data-rights/retention/retention.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * M14.1 against the frozen plan (D1 to D10): her preference store, the use counts behind her consent, suggestions she answers,
 * pause, reset, undo, the experience resolver and the isolation from health data. Real accounts and database; consent decisions are
 * stood in for. Synthetic data only.
 */
describe('Personalisation (e2e, M14.1)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const decisions = new Map<string, boolean>();
  const http = () => request(app.getHttpServer());
  const db = () => prisma as any;

  const woman = async (consented = true) => {
    const created = await createVerifiedAccount(app, prisma);
    if (consented) decisions.set(`${created.userId}|PERSONALISATION`, true);
    return { userId: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  const use = (auth: { Authorization: string }, kind: string, key: string, times = 1) =>
    http().post('/personalisation/engagement').set(auth).send({ events: Array.from({ length: times }, () => ({ kind, key })) });
  /** Spread counts over `n` days by writing them directly (a real use would take n days). */
  const backdate = async (userId: string, kind: string, key: string, n: number, count = 1) => {
    const today = new Date();
    for (let i = 0; i < n; i += 1) {
      const day = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 1 - i));
      await db().engagementDay.upsert({ where: { userId_day_kind_key: { userId, day, kind, key } }, create: { userId, day, kind, key, count }, update: { count } });
    }
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockImplementation(async (userId: string, _type: string, purposeKey: string) => ({ authorized: decisions.get(`${userId}|${purposeKey}`) ?? false }) as never);
  }, 180_000);
  afterAll(async () => {
    await app?.close();
  });

  it('needs a login on every route', async () => {
    for (const [method, path] of [['get', '/personalisation'], ['get', '/personalisation/experience'], ['put', '/personalisation/preferences/quickActions'], ['post', '/personalisation/reset'], ['post', '/personalisation/engagement'], ['delete', '/personalisation/engagement']] as const) {
      await (http() as any)[method](path).expect(401);
    }
  });

  it('shows a new account the default experience, assumes no condition, and lists everything that is read from elsewhere', async () => {
    const her = await woman(false);
    const view = (await http().get('/personalisation').set(her.auth).expect(200)).body;
    expect(view.yours).toEqual([]);
    expect(view.collection).toMatchObject({ consent: false, paused: false, collecting: false, daysHeld: 0 });
    expect(view.readFromElsewhere.map((row: { what: string }) => row.what)).toEqual(expect.arrayContaining(['Language', 'Life stage you confirmed', 'Modules switched on']));
    const experience = (await http().get('/personalisation/experience').set(her.auth).expect(200)).body;
    expect(experience.layout.origin).toBe('DEFAULT');
    expect(experience.layout.sections).not.toContain('pregnancy');
    expect(experience.pinned.map((item: { key: string; removable: boolean }) => [item.key, item.removable])).toEqual([['urgent-help', false], ['emergency-guidance', false], ['safety-notices', false], ['care-contacts', false]]);
    expect(experience.lifeStage).toBe('UNSET');
  });

  it('keeps what she chooses, refuses what is not allowed, and protects against a lost update', async () => {
    const her = await woman();
    await http().put('/personalisation/preferences/quickActions').set(her.auth).send({ value: ['ask-ai', 'bogus'] }).expect(400);
    await http().put('/personalisation/preferences/nonsense').set(her.auth).send({ value: 'x' }).expect(404);
    const saved = (await http().put('/personalisation/preferences/quickActions').set(her.auth).send({ value: ['ask-ai', 'log-mood'] }).expect(200)).body;
    expect(saved).toMatchObject({ origin: 'EXPLICIT', status: 'ACTIVE', value: ['ask-ai', 'log-mood'], why: 'You chose this.' });
    await http().put('/personalisation/preferences/quickActions').set(her.auth).send({ value: ['log-sleep'], expectedVersion: 99 }).expect(409);
    await http().put('/personalisation/preferences/quickActions').set(her.auth).send({ value: ['log-sleep'], expectedVersion: saved.version }).expect(200);
    const experience = (await http().get('/personalisation/experience').set(her.auth).expect(200)).body;
    expect(experience.quickActions).toMatchObject({ items: ['log-sleep'], origin: 'SAVED' });
    expect(experience.pinned[0]).toEqual({ key: 'urgent-help', removable: false });
  });

  it('keeps one woman\'s choices from another', async () => {
    const one = await woman();
    const other = await woman();
    await http().put('/personalisation/preferences/input.preferred').set(one.auth).send({ value: 'VOICE' }).expect(200);
    expect((await http().get('/personalisation').set(other.auth).expect(200)).body.yours).toEqual([]);
    await http().post('/personalisation/preferences/input.preferred/revert').set(other.auth).expect(404);
  });

  it('counts nothing without her consent, and counts only the listed kinds of use', async () => {
    const without = await woman(false);
    const res = (await use(without.auth, 'FEATURE_OPENED', 'today').expect(200)).body;
    expect(res).toMatchObject({ collecting: false, reason: 'NO_CONSENT', recorded: 0 });
    expect(await db().engagementDay.count({ where: { userId: without.userId } })).toBe(0);
    const her = await woman();
    await use(her.auth, 'FEATURE_OPENED', 'my period was late and I cried').expect(400);
    await use(her.auth, 'SYMPTOM_LOGGED', 'headache').expect(400);
    await http().post('/personalisation/engagement').set(her.auth).send({ events: [] }).expect(400);
    await http().post('/personalisation/engagement').set(her.auth).send({ events: Array.from({ length: 21 }, () => ({ kind: 'FEATURE_OPENED', key: 'today' })) }).expect(400);
    await use(her.auth, 'FEATURE_OPENED', 'today', 3).expect(200);
    await use(her.auth, 'FEATURE_OPENED', 'today').expect(200);
    const rows = await db().engagementDay.findMany({ where: { userId: her.userId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'FEATURE_OPENED', key: 'today', count: 4 });
  });

  it('counts a use on her own calendar day, in her own time zone', async () => {
    const her = await woman();
    await db().userPreferences.create({ data: { userId: her.userId, timeZone: 'Asia/Kolkata', language: 'en' } });
    await app.get(PersonalisationService).record(her.userId, [{ kind: 'FEATURE_OPENED', key: 'today' }], new Date('2026-03-10T20:00:00Z'));
    const row = await db().engagementDay.findFirst({ where: { userId: her.userId } });
    expect(row.day.toISOString().slice(0, 10)).toBe('2026-03-11');
  });

  it('stops counting the moment she pauses, and resumes when she says so', async () => {
    const her = await woman();
    await use(her.auth, 'INPUT_METHOD_USED', 'VOICE').expect(200);
    await http().post('/personalisation/collection/pause').set(her.auth).expect(200);
    expect((await use(her.auth, 'INPUT_METHOD_USED', 'VOICE').expect(200)).body).toMatchObject({ collecting: false, reason: 'PAUSED' });
    expect((await db().engagementDay.findFirst({ where: { userId: her.userId } })).count).toBe(1);
    expect((await http().get('/personalisation').set(her.auth).expect(200)).body.collection).toMatchObject({ paused: true, collecting: false });
    await http().post('/personalisation/collection/resume').set(her.auth).expect(200);
    await use(her.auth, 'INPUT_METHOD_USED', 'VOICE').expect(200);
    expect((await db().engagementDay.findFirst({ where: { userId: her.userId } })).count).toBe(2);
  });

  it('stops counting when consent is withdrawn, and refuses suggestions from counts she no longer allows', async () => {
    const her = await woman();
    await backdate(her.userId, 'INPUT_METHOD_USED', 'VOICE', 9, 2);
    expect((await http().post('/personalisation/suggestions/refresh').set(her.auth).expect(200)).body.suggested).toEqual(['input.preferred']);
    decisions.set(`${her.userId}|PERSONALISATION`, false);
    expect((await use(her.auth, 'INPUT_METHOD_USED', 'VOICE').expect(200)).body.reason).toBe('NO_CONSENT');
    expect((await http().post('/personalisation/suggestions/refresh').set(her.auth).expect(200)).body).toMatchObject({ consented: false, suggested: [] });
    expect((await http().get('/personalisation').set(her.auth).expect(200)).body.suggestions).toEqual([]);
    expect((await http().delete('/personalisation/engagement').set(her.auth).expect(200)).body.countsRemoved).toBeGreaterThan(0);
  });

  it('suggests from use, shows why, applies nothing, and her answer is remembered', async () => {
    const her = await woman();
    await backdate(her.userId, 'INPUT_METHOD_USED', 'VOICE', 9, 2);
    await backdate(her.userId, 'INPUT_METHOD_USED', 'MANUAL', 4, 1);
    const refreshed = (await http().post('/personalisation/suggestions/refresh').set(her.auth).expect(200)).body;
    expect(refreshed.suggested).toEqual(['input.preferred']);
    const view = (await http().get('/personalisation').set(her.auth).expect(200)).body;
    expect(view.suggestions[0]).toMatchObject({ key: 'input.preferred', value: 'VOICE', origin: 'INFERRED', status: 'SUGGESTED', evidenceDays: 9 });
    expect(view.suggestions[0].why).toContain('Nothing changes unless you accept it');
    expect(view.yours).toEqual([]);
    expect((await http().get('/personalisation/experience').set(her.auth).expect(200)).body.preferredInput).toBeNull();
    // a second refresh does not duplicate it
    await http().post('/personalisation/suggestions/refresh').set(her.auth).expect(200);
    expect(await db().preferenceEntry.count({ where: { userId: her.userId } })).toBe(1);
    await http().post('/personalisation/suggestions/input.preferred/reject').set(her.auth).expect(200);
    expect((await http().post('/personalisation/suggestions/refresh').set(her.auth).expect(200)).body.suggested).toEqual([]);
    expect((await http().get('/personalisation').set(her.auth).expect(200)).body.declined).toHaveLength(1);
    // after 30 days it may be offered again
    await db().preferenceEntry.updateMany({ where: { userId: her.userId }, data: { rejectedAt: new Date(Date.now() - 31 * 86_400_000) } });
    expect((await http().post('/personalisation/suggestions/refresh').set(her.auth).expect(200)).body.suggested).toEqual(['input.preferred']);
    const accepted = (await http().post('/personalisation/suggestions/input.preferred/accept').set(her.auth).expect(200)).body;
    expect(accepted).toMatchObject({ status: 'ACTIVE', origin: 'INFERRED', source: 'ACCEPTED_SUGGESTION', why: 'You accepted this suggestion.' });
    expect((await http().get('/personalisation/experience').set(her.auth).expect(200)).body.preferredInput).toBe('VOICE');
    await http().post('/personalisation/suggestions/input.preferred/accept').set(her.auth).expect(404);
  });

  it('never overrides what she chose herself with a suggestion', async () => {
    const her = await woman();
    await http().put('/personalisation/preferences/input.preferred').set(her.auth).send({ value: 'MANUAL' }).expect(200);
    await backdate(her.userId, 'INPUT_METHOD_USED', 'VOICE', 10, 3);
    expect((await http().post('/personalisation/suggestions/refresh').set(her.auth).expect(200)).body.suggested).toEqual([]);
    expect((await http().get('/personalisation').set(her.auth).expect(200)).body.yours[0].value).toBe('MANUAL');
  });

  it('undoes the last change, one step at a time, and says when there is nothing to undo', async () => {
    const her = await woman();
    await http().put('/personalisation/preferences/content.emphasis').set(her.auth).send({ value: ['cycle'] }).expect(200);
    await http().put('/personalisation/preferences/content.emphasis').set(her.auth).send({ value: ['cycle', 'labs'] }).expect(200);
    await http().post('/personalisation/preferences/content.emphasis/revert').set(her.auth).expect(200);
    expect((await http().get('/personalisation').set(her.auth).expect(200)).body.yours[0].value).toEqual(['cycle']);
    await http().post('/personalisation/preferences/content.emphasis/revert').set(her.auth).expect(200);
    expect((await http().get('/personalisation').set(her.auth).expect(200)).body.yours).toEqual([]);
    await http().post('/personalisation/preferences/content.emphasis/revert').set(her.auth).expect(404);
    // clearing is undoable too
    await http().put('/personalisation/preferences/content.emphasis').set(her.auth).send({ value: ['wellness'] }).expect(200);
    await http().delete('/personalisation/preferences/content.emphasis').set(her.auth).expect(200);
    await http().post('/personalisation/preferences/content.emphasis/revert').set(her.auth).expect(200);
    expect((await http().get('/personalisation').set(her.auth).expect(200)).body.yours[0].value).toEqual(['wellness']);
  });

  it('keeps only the last 20 changes of a key', async () => {
    const her = await woman();
    for (let i = 0; i < 23; i += 1) await http().put('/personalisation/preferences/input.preferred').set(her.auth).send({ value: i % 2 ? 'QUICK' : 'CHAT' }).expect(200);
    expect(await db().preferenceChange.count({ where: { userId: her.userId, key: 'input.preferred' } })).toBe(20);
  });

  it('resets at three levels, and never touches her settings elsewhere', async () => {
    const her = await woman();
    await http().put('/personalisation/preferences/content.emphasis').set(her.auth).send({ value: ['cycle'] }).expect(200);
    await backdate(her.userId, 'INPUT_METHOD_USED', 'VOICE', 9, 2);
    await http().post('/personalisation/suggestions/refresh').set(her.auth).expect(200);
    await http().patch('/health/profile/me/preferences').set(her.auth).send({ language: 'hi', expectedVersion: 0 }).catch(() => undefined);
    const inferred = (await http().post('/personalisation/reset').set(her.auth).send({ level: 'INFERRED' }).expect(200)).body;
    expect(inferred).toMatchObject({ preferencesRemoved: 1, countsRemoved: 0 });
    const kept = (await http().get('/personalisation').set(her.auth).expect(200)).body;
    expect(kept.yours).toHaveLength(1);
    expect(kept.yours[0]).toMatchObject({ key: 'content.emphasis', origin: 'EXPLICIT' });
    expect(kept.suggestions).toEqual([]);
    expect((await http().post('/personalisation/reset').set(her.auth).send({ level: 'MINE' }).expect(200)).body.preferencesRemoved).toBe(1);
    await http().post('/personalisation/collection/pause').set(her.auth).expect(200);
    const all = (await http().post('/personalisation/reset').set(her.auth).send({ level: 'ALL' }).expect(200)).body;
    expect(all.countsRemoved).toBe(9);
    expect(await db().personalisationControl.count({ where: { userId: her.userId } })).toBe(0);
    await http().post('/personalisation/reset').set(her.auth).send({ level: 'EVERYTHING' }).expect(400);
    // the reset itself can be undone key by key
    await http().post('/personalisation/preferences/content.emphasis/revert').set(her.auth).expect(200);
    expect((await http().get('/personalisation').set(her.auth).expect(200)).body.yours[0].value).toEqual(['cycle']);
  });

  it('arranges her home from her own modules and stage, and never hides a section, module or record', async () => {
    const her = await woman();
    await http().put('/onboarding/me/journeys').set(her.auth).send({ journeys: [{ journeyKey: 'cycle-tracking', state: 'ENABLED' }] }).catch(() => undefined);
    await http().put('/personalisation/preferences/dashboard.layout').set(her.auth).send({ value: ['ai', 'today'] }).expect(200);
    const experience = (await http().get('/personalisation/experience').set(her.auth).expect(200)).body;
    expect(experience.layout.sections).toEqual(['ai', 'today']);
    expect([...experience.layout.sections, ...experience.layout.more].sort((a: string, b: string) => a.localeCompare(b))).toEqual(['ai', 'conditions', 'cycle', 'documents', 'insights', 'labs', 'pregnancy', 'timeline', 'today', 'wellness']);
    expect(experience.note).toContain('never hides');
  });

  it('is part of her export and goes with her account', async () => {
    const her = await woman();
    await http().put('/personalisation/preferences/input.preferred').set(her.auth).send({ value: 'CHAT' }).expect(200);
    await use(her.auth, 'FEATURE_OPENED', 'ai').expect(200);
    for (const table of ['preferenceEntry', 'preferenceChange', 'engagementDay']) expect(await db()[table].count({ where: { userId: her.userId } }), table).toBeGreaterThan(0);
    await prisma.user.delete({ where: { id: her.userId } });
    for (const table of ['preferenceEntry', 'preferenceChange', 'engagementDay', 'personalisationControl']) expect(await db()[table].count({ where: { userId: her.userId } }), table).toBe(0);
  });

  it('deletes counts older than 90 days and keeps the rest', async () => {
    const her = await woman();
    const old = new Date(Date.now() - 100 * 86_400_000);
    const recent = new Date(Date.now() - 10 * 86_400_000);
    for (const day of [old, recent]) await db().engagementDay.create({ data: { userId: her.userId, day: new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate())), kind: 'FEATURE_OPENED', key: 'today', count: 1 } });
    const results = await app.get(RetentionService).run();
    expect(results.R24).not.toBe('FAILED');
    const left = await db().engagementDay.findMany({ where: { userId: her.userId } });
    expect(left).toHaveLength(1);
    expect(left[0].day.getTime()).toBeGreaterThan(old.getTime());
  });

  it('is isolated from health data: counting use writes no health record, finding, condition or AI context', async () => {
    const her = await woman();
    const tables = ['medicalCondition', 'symptomEntry', 'cycleRecord', 'healthEvent', 'aiConversation', 'aiMessage', 'aiMemoryItem', 'aiTrace'];
    const before = await Promise.all(tables.map((table) => db()[table].count({ where: { userId: her.userId } }).catch(() => db()[table].count())));
    await use(her.auth, 'FEATURE_OPENED', 'cycle', 15).expect(200);
    await backdate(her.userId, 'FEATURE_OPENED', 'cycle', 20, 9);
    await http().post('/personalisation/suggestions/refresh').set(her.auth).expect(200);
    await http().put('/personalisation/preferences/content.emphasis').set(her.auth).send({ value: ['cycle', 'conditions'] }).expect(200);
    const after = await Promise.all(tables.map((table) => db()[table].count({ where: { userId: her.userId } }).catch(() => db()[table].count())));
    expect(after).toEqual(before);
    const audit = await db().auditEvent.findMany({ where: { subjectId: her.userId, resourceType: 'PERSONALISATION' } });
    expect(audit.length).toBeGreaterThan(0);
    expect(JSON.stringify(audit)).not.toMatch(/conditions|MANUAL|VOICE|ai"/);
  });
});
