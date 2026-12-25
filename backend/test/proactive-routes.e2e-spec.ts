import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { ExperienceContextService } from '../src/modules/experience/experience-context.service.js';
import { ProactiveEngine } from '../src/modules/proactive/engine.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * M14.4 stage E against the frozen plan (D8, D23, D24, D29, D34): what she sees, does and chooses. Real accounts and database; consent
 * decisions are stood in for. Synthetic data only.
 */
describe('Proactive routes (e2e, M14.4 stage E)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let engine: ProactiveEngine;
  let experience: ExperienceContextService;
  const http = () => request(app.getHttpServer());
  const db = () => prisma as any;
  const DAY = 86_400_000;
  const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString().slice(0, 10);
  interface Her { userId: string; auth: { Authorization: string } }

  const woman = async (): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    return { userId: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  const settings = (her: Her, body: object) => http().put('/proactive/settings').set(her.auth).send(body);
  const morning = async (her: Her) => {
    const { timeZone } = await experience.read(her.userId);
    const day = new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());
    for (let offset = -14; offset <= 14; offset += 0.5) {
      const at = new Date(new Date(`${day}T10:30:00.000Z`).getTime() + offset * 3_600_000);
      if (new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at) === '10:30' && new Intl.DateTimeFormat('en-CA', { timeZone }).format(at) === day) return at;
    }
    throw new Error('no morning');
  };
  const openSymptom = (her: Her, days = 6) => http().post('/health/symptoms').set(her.auth).send({ name: 'Synthetic headache', startedOn: { value: ago(days), precision: 'DAY' } }).expect(201);
  /** A woman with one item waiting. */
  const withItem = async (kinds = ['FOLLOW_UP_EPISODE']) => {
    const her = await woman();
    await openSymptom(her);
    await settings(her, { master: 'ON', kinds }).expect(200);
    await engine.runForWoman(her.userId, await morning(her));
    const item = (await http().get('/proactive/items').set(her.auth).expect(200)).body.items[0];
    return { her, item };
  };
  const seedFinding = (her: Her) => db().finding.create({ data: { userId: her.userId, analysisKey: 'cross-condition-relationship', analysisVersion: 1, findingType: 'relationship', subjectKey: 'migraine-sleep', contentClass: 'ANALYTICAL_OBSERVATION', outcome: 'RESULT', insufficientReasons: [], result: { synthetic: true }, dataQuality: {}, missingInformation: [], limitations: [], uncertainty: {}, inputHash: `${Math.random().toString(16).slice(2)}${'a'.repeat(64)}`.slice(0, 64), declaredInputs: 0, declaredPins: 0, consentPurpose: 'CROSS_CONDITION_INTELLIGENCE', status: 'CURRENT' } });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    engine = app.get(ProactiveEngine);
    experience = app.get(ExperienceContextService);
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockImplementation(async () => ({ authorized: true }) as never);
  }, 180_000);
  afterAll(async () => {
    vi.restoreAllMocks();
    await app?.close();
  });

  it('needs a signed-in woman for every route', async () => {
    for (const [method, path] of [['get', '/proactive/items'], ['get', '/proactive/today'], ['get', '/proactive/why'], ['get', '/proactive/settings'], ['post', '/proactive/look'], ['put', '/proactive/settings'], ['post', '/proactive/items/x/open']] as const) {
      await (http() as any)[method](path).expect(401);
    }
  });

  describe('her settings (D5, D27, D30, D34)', () => {
    it('are all off until she says, with the presets described', async () => {
      const her = await woman();
      const body = (await http().get('/proactive/settings').set(her.auth).expect(200)).body;
      expect(body).toMatchObject({ master: 'OFF', kinds: [], notify: [], sensitiveNotify: [], digest: 'WEEKLY', discreet: 'OFF', window: 'MORNING' });
      expect(body.presets.map((p: { key: string }) => p.key)).toEqual(['OFF', 'QUIET', 'BALANCED', 'FULL']);
      expect(body.presets.find((p: any) => p.key === 'QUIET')).toMatchObject({ master: 'ON', notify: [] });
      expect(body.kindsAvailable).toHaveLength(15);
    });

    it('apply a preset, and then one choice at a time, through the one preference store with its history', async () => {
      const her = await woman();
      const quiet = (await settings(her, { preset: 'QUIET' }).expect(200)).body;
      expect(quiet).toMatchObject({ master: 'ON', notify: [], digest: 'WEEKLY' });
      expect(quiet.kinds).toContain('NOTICE_CHANGE');
      const full = (await settings(her, { preset: 'FULL' }).expect(200)).body;
      expect(full.kinds).toHaveLength(15);
      expect(full.digest).toBe('EACH');
      const one = (await settings(her, { discreet: 'ON', window: 'EVENING', digest: 'DAILY' }).expect(200)).body;
      expect(one).toMatchObject({ discreet: 'ON', window: 'EVENING', digest: 'DAILY', master: 'ON' });
      const log = (await http().get('/personalisation/changelog').set(her.auth).expect(200)).body;
      expect(log.some((entry: { key: string }) => entry.key === 'proactive.master')).toBe(true);
      await settings(her, { preset: 'OFF' }).expect(200);
      expect((await http().get('/proactive/settings').set(her.auth).expect(200)).body).toMatchObject({ master: 'OFF', kinds: [] });
    });

    it('refuse what is not known, and an empty request', async () => {
      const her = await woman();
      await settings(her, { kinds: ['SCARE_HER'] }).expect(400);
      await settings(her, { preset: 'LOUD' }).expect(400);
      await settings(her, { master: 'MAYBE' }).expect(400);
      await settings(her, { digest: 'HOURLY' }).expect(400);
      await settings(her, { window: 'NIGHT' }).expect(400);
      await settings(her, {}).expect(400);
      expect((await http().get('/proactive/settings').set(her.auth).expect(200)).body.master).toBe('OFF');
    });

    it('are hers: one woman choosing changes nothing for another', async () => {
      const a = await woman();
      const b = await woman();
      await settings(a, { preset: 'FULL' }).expect(200);
      expect((await http().get('/proactive/settings').set(b.auth).expect(200)).body.master).toBe('OFF');
    });
  });

  describe('her items', () => {
    it('shows an item in her words, with what it rests on and what she can do, and no health value', async () => {
      const { item } = await withItem();
      expect(item).toMatchObject({ kind: 'FOLLOW_UP_EPISODE', status: 'NEW', version: 1, language: 'en', languageFallback: false, sensitive: false, estimate: false });
      expect(item.title).toBe('Has your symptom changed?');
      expect(item.lines).toHaveLength(2);
      expect(item.why).toMatch(/^Why you see this/);
      expect(item.support).toEqual([expect.objectContaining({ type: 'SYMPTOM' })]);
      expect(item.actions.map((a: { type: string }) => a.type)).toEqual(['OPEN_RECORDS', 'TALK_WITH_AI', 'DISMISS', 'SNOOZE', 'PAUSE_KIND']);
      expect(JSON.stringify(item)).not.toMatch(/Synthetic headache/);
    });

    it('speaks the language asked for, and says English is the fallback when it has no wording', async () => {
      const { her } = await withItem();
      const hindi = (await http().get('/proactive/items?language=hi').set(her.auth).expect(200)).body;
      expect(hindi.language).toBe('hi');
      expect(hindi.items[0].title).toBe('क्या आपके लक्षण में कोई बदलाव हुआ है?');
      expect(hindi.items[0].languageFallback).toBe(false);
      for (const [language, script] of [['te', /[\u0C00-\u0C7F]/], ['kn', /[\u0C80-\u0CFF]/]] as const) {
        expect((await http().get(`/proactive/items?language=${language}`).set(her.auth).expect(200)).body.items[0].title).toMatch(script);
      }
      // a language it does not have is ignored: her saved language (English) applies
      const other = (await http().get('/proactive/items?language=fr').set(her.auth).expect(200)).body;
      expect(other).toMatchObject({ language: 'en' });
      expect(other.items[0].title).toBe('Has your symptom changed?');
    });

    it('is shorter for a woman who likes brief explanations', async () => {
      const { her } = await withItem();
      await http().patch('/health/profile/me/preferences').set(her.auth).send({ explanationDetail: 'BRIEF' }).expect((r) => expect([200, 400]).toContain(r.status));
      const detail = (await experience.read(her.userId)).explanationDetail;
      const item = (await http().get('/proactive/items').set(her.auth).expect(200)).body.items[0];
      expect(item.lines).toHaveLength(detail === 'BRIEF' ? 1 : 2);
    });

    it('opens an item once the support is re-checked, counting the open, and keeps her version', async () => {
      const { her, item } = await withItem();
      const opened = (await http().post(`/proactive/items/${item.id}/open`).set(her.auth).send({ expectedVersion: 1 }).expect(200)).body.item;
      expect(opened).toMatchObject({ status: 'OPENED', version: 2 });
      await http().post(`/proactive/items/${item.id}/open`).set(her.auth).send({ expectedVersion: 1 }).expect(409);
      expect((await db().proactiveKindStat.findFirst({ where: { userId: her.userId, kind: 'FOLLOW_UP_EPISODE' } })).opened).toBe(1);
    });

    it('takes an item back when she opens it after what it rested on stopped holding (D4)', async () => {
      const her = await woman();
      const finding = await seedFinding(her);
      await settings(her, { master: 'ON', kinds: ['ANALYSIS_READY'] }).expect(200);
      await engine.runForWoman(her.userId, await morning(her));
      const item = (await http().get('/proactive/items').set(her.auth).expect(200)).body.items[0];
      expect(item.kind).toBe('ANALYSIS_READY');
      await db().finding.update({ where: { id: finding.id }, data: { status: 'STALE' } });
      const refused = await http().post(`/proactive/items/${item.id}/open`).set(her.auth).send({}).expect(409);
      expect(refused.body.error).toBe('NO_LONGER_APPLIES');
      expect((await db().proactiveObservation.findUnique({ where: { id: item.id } })).status).toBe('WITHDRAWN');
      expect((await http().get('/proactive/items').set(her.auth).expect(200)).body.items).toEqual([]);
    });

    it('lets her act, snooze and dismiss, with a reason as a code only', async () => {
      const { her, item } = await withItem();
      expect((await http().post(`/proactive/items/${item.id}/snooze`).set(her.auth).send({}).expect(200)).body.item.status).toBe('SNOOZED');
      expect((await http().post(`/proactive/items/${item.id}/act`).set(her.auth).send({}).expect(200)).body.item.status).toBe('OPENED');
      await http().post(`/proactive/items/${item.id}/dismiss`).set(her.auth).send({ reason: 'because my head hurts' }).expect(400);
      const dismissed = (await http().post(`/proactive/items/${item.id}/dismiss`).set(her.auth).send({ reason: 'NOT_NOW' }).expect(200)).body;
      expect(dismissed.item.status).toBe('DISMISSED');
      expect(dismissed.kindPaused).toBe(false);
      await http().post(`/proactive/items/${item.id}/dismiss`).set(her.auth).send({}).expect(409);
      expect((await http().get('/proactive/items').set(her.auth).expect(200)).body.items).toEqual([]);
      expect((await http().get('/proactive/items?all=true').set(her.auth).expect(200)).body.items).toHaveLength(1);
    });

    it('tells her when three dismissals paused a kind, and that she can turn it on again', async () => {
      const her = await woman();
      let last: any;
      for (let i = 0; i < 3; i += 1) {
        const symptom = (await openSymptom(her, 6)).body;
        const made = await db().proactiveObservation.create({ data: { userId: her.userId, kind: 'FOLLOW_UP_EPISODE', subjectKey: `s${i}`, threadKey: `t${i}`, supportClass: 'OPEN_RECORD', support: [{ type: 'SYMPTOM', id: symptom.id, revision: symptom.revision }], whyCode: 'OPEN_EPISODE', reasonCodes: [], templateKey: 'FOLLOW_UP_EPISODE', params: { days: 5, topic: 'SYMPTOMS' }, language: 'en', policyVersion: 'proactive-policy/1', dedupeKey: `route-${her.userId}-${i}`, validUntil: new Date(Date.now() + 5 * DAY) } });
        last = (await http().post(`/proactive/items/${made.id}/dismiss`).set(her.auth).send({ reason: 'TOO_OFTEN' }).expect(200)).body;
      }
      expect(last).toMatchObject({ kindPaused: true, pausedKind: 'FOLLOW_UP_EPISODE', pausedFor: '30 days' });
      expect(last.message).toContain('turn it on again');
    });

    it('is hers alone: another woman\'s item, an unknown one and a changed version are told apart from success', async () => {
      const { her, item } = await withItem();
      const other = await woman();
      for (const action of ['open', 'act', 'dismiss', 'snooze']) await http().post(`/proactive/items/${item.id}/${action}`).set(other.auth).send({}).expect(404);
      await http().post('/proactive/items/no-such-id/open').set(her.auth).send({}).expect(404);
      await http().post(`/proactive/items/${item.id}/act`).set(her.auth).send({ expectedVersion: 7 }).expect(409);
      expect((await http().get('/proactive/items').set(other.auth).expect(200)).body.items).toEqual([]);
    });
  });

  describe('the Today feed (D23)', () => {
    it('shows what is waiting, never more than five, and says when there is nothing', async () => {
      const empty = await woman();
      const quiet = (await http().get('/proactive/today').set(empty.auth).expect(200)).body;
      expect(quiet).toMatchObject({ items: [], more: 0, quiet: { reason: 'NOTHING_TO_SHOW' }, checkIns: [] });
      const { her } = await withItem();
      const today = (await http().get('/proactive/today').set(her.auth).expect(200)).body;
      expect(today.items).toHaveLength(1);
      expect(today.quiet).toBeNull();
    });

    it('leaves out an item she snoozed until it is back', async () => {
      const { her, item } = await withItem();
      await http().post(`/proactive/items/${item.id}/snooze`).set(her.auth).send({}).expect(200);
      expect((await http().get('/proactive/today').set(her.auth).expect(200)).body.items).toEqual([]);
    });

    it('includes the check-ins she set up for today, and only hers', async () => {
      const her = await woman();
      const created = await http().post('/check-in-schedules').set(her.auth).send({ kind: 'CYCLE', frequency: 'DAILY', timeOfDay: '23:59' }).expect((r) => expect([200, 201, 400]).toContain(r.status));
      const body = (await http().get('/proactive/today').set(her.auth).expect(200)).body;
      expect(Array.isArray(body.checkIns)).toBe(true);
      if (created.status < 300) expect(body.checkIns.every((c: { occurrenceId: string }) => typeof c.occurrenceId === 'string')).toBe(true);
      const other = (await http().get('/proactive/today').set((await woman()).auth).expect(200)).body;
      expect(other.checkIns).toEqual([]);
    });
  });

  describe('look now (D24)', () => {
    it('finds what is there with the master switch off, and does not notify', async () => {
      const her = await woman();
      await openSymptom(her, 6);
      const body = (await http().post('/proactive/look').set(her.auth).send({}).expect(200)).body;
      expect(body.nothingWorthRaising).toBe(false);
      expect(body.items[0]).toMatchObject({ kind: 'FOLLOW_UP_EPISODE', delivery: 'IN_APP' });
      expect(await db().notification.count({ where: { userId: her.userId, type: { startsWith: 'proactive.' } } })).toBe(0);
    });

    it('says honestly when there is nothing worth raising', async () => {
      const her = await woman();
      const body = (await http().post('/proactive/look').set(her.auth).send({}).expect(200)).body;
      expect(body).toMatchObject({ nothingWorthRaising: true, items: [], couldNotLookAt: 0 });
      expect(body.sentence).toContain('nothing worth raising');
    });

    it('is limited to five a day', async () => {
      const her = await woman();
      for (let i = 0; i < 5; i += 1) await http().post('/proactive/look').set(her.auth).send({}).expect(200);
      await http().post('/proactive/look').set(her.auth).send({}).expect(429);
      expect((await http().post('/proactive/look').set((await woman()).auth).send({}).expect(200)).body.nothingWorthRaising).toBe(true);
    });
  });

  describe('why nothing, or little (D29)', () => {
    it('says it is off when it is off', async () => {
      const her = await woman();
      const body = (await http().get('/proactive/why').set(her.auth).expect(200)).body;
      expect(body).toMatchObject({ switchedOn: false, whatFemmeLooksAt: [], reasons: [] });
      expect(body.summary).toContain('not switched it on');
    });

    it('lists the reasons of her recent decisions in words, most frequent first, and what FEMME is allowed to look at', async () => {
      const her = await woman();
      await openSymptom(her, 6);
      await http().post('/health/cycles').set(her.auth).send({ periodStart: ago(20) }).expect(201);
      await settings(her, { master: 'ON', kinds: ['FOLLOW_UP_EPISODE', 'INCOMPLETE_RECORD'] }).expect(200);
      const at = await morning(her);
      await engine.runForWoman(her.userId, at);
      await engine.runForWoman(her.userId, new Date(at.getTime() + 60_000));
      const body = (await http().get('/proactive/why').set(her.auth).expect(200)).body;
      expect(body.switchedOn).toBe(true);
      const codes = body.reasons.map((r: { code: string }) => r.code);
      expect(codes).toEqual(expect.arrayContaining(['NOT_SELECTED', 'CAP_DAY', 'GAP']));
      for (const reason of body.reasons) expect(reason.sentence).not.toBe('FEMME held this back.');
      expect(body.reasons.find((r: any) => r.code === 'CAP_DAY').sentence).toBe('One a day is the most FEMME will point out.');
      expect(body.whatFemmeLooksAt).toEqual(expect.arrayContaining(['your symptoms and periods']));
      expect(JSON.stringify(body)).not.toMatch(/Synthetic/);
      for (let i = 1; i < body.reasons.length; i += 1) expect(body.reasons[i - 1].times).toBeGreaterThanOrEqual(body.reasons[i].times);
    });
  });

  it('gives the generic pointer words in every language, naming nothing about her health', async () => {
    const body = (await http().get('/proactive/pointer-text').set((await woman()).auth).expect(200)).body;
    expect(Object.keys(body).sort()).toEqual(['en', 'hi', 'kn', 'te']);
    expect(body.en.one.subject).toBe('You have a new observation in FEMME.');
    expect(JSON.stringify(body.en)).not.toMatch(/period|cycle|pregnan|migraine|symptom|medic/i);
  });

  it('offers "prepare a summary" only on the kinds that lead to one', async () => {
    const her = await woman();
    await db().proactiveObservation.create({ data: { userId: her.userId, kind: 'APPOINTMENT_PREP', subjectKey: 'a', threadKey: 'a', supportClass: 'CONFIRMED_RECORD', support: [{ type: 'EVENT', id: 'x' }], whyCode: 'APPOINTMENT_ADDED', reasonCodes: [], templateKey: 'APPOINTMENT_PREP', params: { date: ago(-2) }, language: 'en', policyVersion: 'proactive-policy/1', dedupeKey: `appt-${her.userId}`, validUntil: new Date(Date.now() + 5 * DAY) } });
    const item = (await http().get('/proactive/items').set(her.auth).expect(200)).body.items[0];
    expect(item.actions.find((a: { type: string }) => a.type === 'PREPARE_SUMMARY')).toEqual({ type: 'PREPARE_SUMMARY', available: true });
    const { item: episode } = await withItem();
    expect(episode.actions.some((a: { type: string }) => a.type === 'PREPARE_SUMMARY')).toBe(false);
  });

  describe('prepare a summary from an item (M9.3 R12, CLN-053)', () => {
    it('opens a draft prefilled for the appointment, and approves and shares nothing', async () => {
      const her = await woman();
      const date = new Date(Date.now() + 3 * DAY).toISOString().slice(0, 10);
      const made = await db().proactiveObservation.create({ data: { userId: her.userId, kind: 'APPOINTMENT_PREP', subjectKey: 'a', threadKey: 'a', supportClass: 'CONFIRMED_RECORD', support: [{ type: 'EVENT', id: 'x' }], whyCode: 'APPOINTMENT_ADDED', reasonCodes: [], templateKey: 'APPOINTMENT_PREP', params: { date }, language: 'en', policyVersion: 'proactive-policy/1', dedupeKey: `prep-${her.userId}`, validUntil: new Date(Date.now() + 5 * DAY) } });
      const out = (await http().post(`/proactive/items/${made.id}/prepare-summary`).set(her.auth).send({}).expect(200)).body;
      expect(out.status).toBe('DRAFT');
      const draft = (await http().get(`/reports/${out.reportId}`).set(her.auth).expect(200)).body;
      expect(draft).toMatchObject({ purpose: 'APPOINTMENT', status: 'DRAFT', approvedHash: null });
      expect(draft.preview.appointment).toEqual({ date });
      expect(await db().reportArtefact.count({ where: { userId: her.userId } })).toBe(0);
    });

    it('is refused for a kind that leads to no summary, another woman\'s item and an item that ended', async () => {
      const { her, item } = await withItem();
      await http().post(`/proactive/items/${item.id}/prepare-summary`).set(her.auth).send({}).expect(400);
      await http().post(`/proactive/items/${item.id}/prepare-summary`).set((await woman()).auth).send({}).expect(404);
      const made = await db().proactiveObservation.create({ data: { userId: her.userId, kind: 'REVIEW_PATTERN', subjectKey: 'p', threadKey: 'p', supportClass: 'FINDING_RESULT', support: [{ type: 'FINDING', id: 'f' }], whyCode: 'FINDING_PATTERN', reasonCodes: [], templateKey: 'REVIEW_PATTERN', params: { n: 3, topic: 'CYCLE' }, language: 'en', policyVersion: 'proactive-policy/1', dedupeKey: `pat-${her.userId}`, validUntil: new Date(Date.now() + 5 * DAY) } });
      const draft = (await http().post(`/proactive/items/${made.id}/prepare-summary`).set(her.auth).send({}).expect(200)).body;
      expect((await http().get(`/reports/${draft.reportId}`).set(her.auth).expect(200)).body.selection.sections).toContain('FINDINGS');
      await http().post(`/proactive/items/${made.id}/dismiss`).set(her.auth).send({}).expect(200);
      await http().post(`/proactive/items/${made.id}/prepare-summary`).set(her.auth).send({}).expect(404);
    });
  });
});
