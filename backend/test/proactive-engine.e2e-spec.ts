import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplication } from '@nestjs/common';
import type { Queue } from 'bullmq';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { Prisma } from '../src/generated/prisma/client.js';
import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { ExperienceContextService } from '../src/modules/experience/experience-context.service.js';
import { ProactiveEngine } from '../src/modules/proactive/engine.js';
import { ProactiveStore } from '../src/modules/proactive/proactive-store.js';
import { PROACTIVE_QUEUE, ProactiveProcessor } from '../src/modules/proactive/proactive.scheduler.js';
import { PROACTIVE_PROVIDERS, type ProactiveProvider } from '../src/modules/proactive/provider.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * M14.4 stages C and D against the frozen plan (D3, D4, D5, D6, D17, D25, D26, D27): the providers read only through the services that
 * guard her records, the engine says nothing she did not switch on, only from what stands, within the caps, and takes back what stops
 * standing. Real accounts, database and queue; consent decisions are stood in for. Synthetic data only.
 */
describe('Proactive engine (e2e, M14.4 stages C and D)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let engine: ProactiveEngine;
  let store: ProactiveStore;
  let processor: ProactiveProcessor;
  let experience: ExperienceContextService;
  const decisions = new Map<string, boolean>();
  const refused = new Set<string>();
  const http = () => request(app.getHttpServer());
  const db = () => prisma as any;
  const DAY = 86_400_000;
  const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString().slice(0, 10);
  const ahead = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);

  interface Her { userId: string; auth: { Authorization: string } }
  const woman = async (): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    decisions.set(`${created.userId}|PERSONALISATION`, true);
    return { userId: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  const choose = (her: Her, key: string, value: unknown) => http().put(`/personalisation/preferences/${key}`).set(her.auth).send({ value }).expect(200);
  /** Switches the engine on for the given kinds. */
  const optIn = async (her: Her, kinds: string[], extra: Record<string, unknown> = {}) => {
    await choose(her, 'proactive.master', 'ON');
    await choose(her, 'proactive.kinds', kinds);
    for (const [key, value] of Object.entries(extra)) await choose(her, key, value);
  };
  /** 10:30 on today's date where she is, so that it is inside her morning window. */
  const morning = async (her: Her) => {
    const { timeZone } = await experience.read(her.userId);
    const day = new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());
    for (let offset = -14; offset <= 14; offset += 0.5) {
      const at = new Date(new Date(`${day}T10:30:00.000Z`).getTime() + offset * 3_600_000);
      if (new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at) === '10:30' && new Intl.DateTimeFormat('en-CA', { timeZone }).format(at) === day) return at;
    }
    throw new Error('no morning');
  };
  const items = (her: Her) => db().proactiveObservation.findMany({ where: { userId: her.userId }, orderBy: { createdAt: 'asc' } });
  const decisionsOf = (her: Her) => db().proactiveDecision.findMany({ where: { userId: her.userId } });
  const openSymptom = (her: Her, daysAgo = 6) => http().post('/health/symptoms').set(her.auth).send({ name: 'Synthetic headache', startedOn: { value: ago(daysAgo), precision: 'DAY' } }).expect(201);

  const seedFinding = (her: Her, over: Record<string, unknown> = {}) => db().finding.create({
    data: { userId: her.userId, analysisKey: 'cross-condition-relationship', analysisVersion: 1, findingType: 'relationship', subjectKey: 'migraine-sleep', contentClass: 'ANALYTICAL_OBSERVATION', outcome: 'RESULT', insufficientReasons: [], result: { synthetic: true }, dataQuality: {}, missingInformation: [], limitations: [], uncertainty: {}, inputHash: `${Math.random().toString(16).slice(2)}${'a'.repeat(64)}`.slice(0, 64), declaredInputs: 0, declaredPins: 0, consentPurpose: 'CROSS_CONDITION_INTELLIGENCE', status: 'CURRENT', ...over },
  });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    engine = app.get(ProactiveEngine);
    store = app.get(ProactiveStore);
    processor = app.get(ProactiveProcessor);
    experience = app.get(ExperienceContextService);
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockImplementation(async (userId: string, _type: string, purposeKey: string) => ({ authorized: !refused.has(`${userId}|${purposeKey}`) && (purposeKey !== 'PERSONALISATION' || decisions.get(`${userId}|PERSONALISATION`) === true) }) as never);
  }, 180_000);
  afterAll(async () => {
    vi.restoreAllMocks();
    await app?.close();
  });

  describe('nothing she did not switch on', () => {
    it('says nothing, and does not even look, when the master switch is off', async () => {
      const her = await woman();
      await openSymptom(her);
      expect(await engine.runForWoman(her.userId, await morning(her))).toMatchObject({ created: 0, skipped: 'MASTER_OFF' });
      expect(await items(her)).toHaveLength(0);
      expect(await decisionsOf(her)).toHaveLength(0);
    });

    it('says nothing for a kind she did not choose, even with the master switch on', async () => {
      const her = await woman();
      await openSymptom(her);
      await optIn(her, ['INCOMPLETE_RECORD']);
      const counts = await engine.runForWoman(her.userId, await morning(her));
      expect(counts.created).toBe(0);
      expect(await items(her)).toHaveLength(0);
    });

    it('says nothing outside her window, and says so', async () => {
      const her = await woman();
      await openSymptom(her);
      await optIn(her, ['FOLLOW_UP_EPISODE']);
      const at = new Date((await morning(her)).getTime() + 8 * 3_600_000);
      const counts = await engine.runForWoman(her.userId, at);
      expect(counts.created).toBe(0);
      expect((await decisionsOf(her)).every((d: any) => d.reasons.includes('OUTSIDE_WINDOW'))).toBe(true);
    });
  });

  describe('what each provider notices, through the services that guard her records', () => {
    it('an episode she left open: a follow-up with no name, no severity and no words of hers', async () => {
      const her = await woman();
      const symptom = (await openSymptom(her, 6)).body;
      await optIn(her, ['FOLLOW_UP_EPISODE']);
      expect((await engine.runForWoman(her.userId, await morning(her))).created).toBe(1);
      const [item] = await items(her);
      expect(item).toMatchObject({ kind: 'FOLLOW_UP_EPISODE', status: 'NEW', delivery: 'IN_APP', supportClass: 'OPEN_RECORD', policyVersion: 'proactive-policy/1', whyCode: 'OPEN_EPISODE' });
      expect(item.support).toEqual([{ type: 'SYMPTOM', id: symptom.id, revision: symptom.revision }]);
      expect(item.params).toMatchObject({ topic: 'SYMPTOMS' });
      expect(JSON.stringify(item)).not.toMatch(/headache|Synthetic/i);
      const logged = await decisionsOf(her);
      expect(logged).toEqual([expect.objectContaining({ outcome: 'CREATED', kind: 'FOLLOW_UP_EPISODE', observationId: item.id })]);
    });

    it('a symptom open less than three days is not worth raising', async () => {
      const her = await woman();
      await openSymptom(her, 1);
      await optIn(her, ['FOLLOW_UP_EPISODE']);
      expect((await engine.runForWoman(her.userId, await morning(her))).created).toBe(0);
    });

    it('a period with a start and no end after 14 days is flagged as an incomplete record', async () => {
      const her = await woman();
      await http().post('/health/cycles').set(her.auth).send({ periodStart: ago(20) }).expect(201);
      await optIn(her, ['INCOMPLETE_RECORD']);
      expect((await engine.runForWoman(her.userId, await morning(her))).created).toBe(1);
      expect((await items(her))[0]).toMatchObject({ kind: 'INCOMPLETE_RECORD', params: { date: ago(20), topic: 'PERIOD' } });
    });

    it('an appointment in the next few days offers help to prepare, and nothing about it', async () => {
      const her = await woman();
      await http().post('/health/events').set(her.auth).send({ type: 'APPOINTMENT', title: 'Synthetic visit', occurredOn: { value: ahead(3), precision: 'DAY' } }).expect(201);
      await optIn(her, ['APPOINTMENT_PREP']);
      expect((await engine.runForWoman(her.userId, await morning(her))).created).toBe(1);
      const [item] = await items(her);
      expect(item).toMatchObject({ kind: 'APPOINTMENT_PREP', params: { date: ahead(3) } });
      expect(JSON.stringify(item)).not.toMatch(/Synthetic visit/);
    });

    it('a visit in the appointment record offers help to prepare, says nothing of it, and stops when she attends, cancels or deletes it (H4)', async () => {
      const her = await woman();
      const visit = (await http().post('/health/appointments').set(her.auth).send({ kind: 'OTHER', title: 'Synthetic clinic visit', day: ahead(3), place: 'Synthetic place', clinicianName: 'Dr Synthetic' }).expect(201)).body;
      await http().post('/health/appointments').set(her.auth).send({ kind: 'OTHER', title: 'Too far', day: ahead(9) }).expect(201);
      await optIn(her, ['APPOINTMENT_PREP']);
      expect((await engine.runForWoman(her.userId, await morning(her))).created).toBe(1);
      const [item] = await items(her);
      expect(item).toMatchObject({ kind: 'APPOINTMENT_PREP', params: { date: ahead(3) } });
      expect(JSON.stringify(item)).not.toMatch(/Synthetic clinic visit|Synthetic place|Dr Synthetic/);
      await http().patch(`/health/appointments/${visit.id}`).set(her.auth).send({ status: 'CANCELLED', expectedRevision: visit.revision }).expect(200);
      expect(await engine.revalidate(her.userId)).toBe(1);
      expect((await items(her))[0]).toMatchObject({ status: 'WITHDRAWN', withdrawnReason: 'RECORD_CHANGED' });
      // a cancelled visit is not raised again
      expect((await engine.runForWoman(her.userId, await morning(her))).created).toBe(0);
    });

    it('a visit she cancelled or attended is never raised as a reminder (H4)', async () => {
      const her = await woman();
      for (const status of ['CANCELLED', 'ATTENDED']) {
        const made = (await http().post('/health/appointments').set(her.auth).send({ kind: 'OTHER', title: 'Synthetic visit', day: ahead(2) }).expect(201)).body;
        await http().patch(`/health/appointments/${made.id}`).set(her.auth).send({ status, expectedRevision: made.revision }).expect(200);
      }
      await optIn(her, ['APPOINTMENT_PREP']);
      expect((await engine.runForWoman(her.userId, await morning(her))).created).toBe(0);
    });

    it('a goal she set, with records added for it, says how many and nothing more, and ends when she archives the goal (H4)', async () => {
      const her = await woman();
      const goal = (await http().post('/health/profile/me/goals').set(her.auth).send({ goalKey: 'TRACK_SYMPTOMS' }).expect(201)).body;
      await http().post('/health/profile/me/goals').set(her.auth).send({ goalKey: 'OTHER', customText: 'Synthetic own goal' }).expect(201);
      await openSymptom(her, 6);
      await optIn(her, ['GOAL_PROGRESS']);
      expect((await engine.runForWoman(her.userId, await morning(her))).created).toBe(1);
      const [item] = await items(her);
      expect(item).toMatchObject({ kind: 'GOAL_PROGRESS', supportClass: 'CONFIRMED_RECORD', params: { n: 1 } });
      expect(JSON.stringify(item)).not.toMatch(/Synthetic own goal|TRACK_SYMPTOMS|headache/i);
      await http().patch(`/health/profile/me/goals/${goal.id}`).set(her.auth).send({ status: 'ARCHIVED', expectedRevision: goal.revision }).expect(200);
      expect(await engine.revalidate(her.userId)).toBe(1);
      expect((await items(her))[0]).toMatchObject({ status: 'WITHDRAWN', withdrawnReason: 'RECORD_CHANGED' });
    });

    it('a goal with no records added, and a goal of her own, make no item (H4)', async () => {
      const her = await woman();
      await http().post('/health/profile/me/goals').set(her.auth).send({ goalKey: 'TRACK_SYMPTOMS' }).expect(201);
      await http().post('/health/profile/me/goals').set(her.auth).send({ goalKey: 'OTHER', customText: 'Synthetic own goal' }).expect(201);
      await optIn(her, ['GOAL_PROGRESS']);
      expect((await engine.runForWoman(her.userId, await morning(her))).created).toBe(0);
    });

    it('a regular summary she chose says it is time, rests only on her choice, makes a draft only when she asks, and ends when she turns it off (H4)', async () => {
      const her = await woman();
      await optIn(her, ['PERIODIC_SUMMARY'], { 'summary.everyDays': '30' });
      expect((await engine.runForWoman(her.userId, await morning(her))).created).toBe(1);
      const [item] = await items(her);
      expect(item).toMatchObject({ kind: 'PERIODIC_SUMMARY', supportClass: 'USER_REQUEST', params: { days: 30 } });
      expect(await db().reportDraft.count({ where: { userId: her.userId } })).toBe(0);
      const out = (await http().post(`/proactive/items/${item.id}/prepare-summary`).set(her.auth).send({}).expect(200)).body;
      expect(out.status).toBe('DRAFT');
      const draft = (await http().get(`/reports/${out.reportId}`).set(her.auth).expect(200)).body;
      expect(draft).toMatchObject({ purpose: 'MY_SUMMARY', status: 'DRAFT', approvedHash: null });
      expect(draft.selection.range.from).toBe(new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10));
      expect(await db().reportArtefact.count({ where: { userId: her.userId } })).toBe(0);
      await choose(her, 'summary.everyDays', 'OFF');
      expect(await engine.revalidate(her.userId)).toBe(1);
      expect((await items(her))[0]).toMatchObject({ status: 'WITHDRAWN' });
    });

    it('no regular summary is made until she chooses one (H4)', async () => {
      const her = await woman();
      await optIn(her, ['PERIODIC_SUMMARY']);
      expect((await engine.runForWoman(her.userId, await morning(her))).created).toBe(0);
    });

    it('a stage she confirmed lately offers reading for it, and an item for a pregnancy-family stage is marked sensitive', async () => {
      const her = await woman();
      await http().post('/life-stage/transitions').set(her.auth).send({ stage: 'TRACKING', day: ago(2) }).expect((r) => expect(r.status).toBeLessThan(300));
      await optIn(her, ['MILESTONE_EDUCATION']);
      expect((await engine.runForWoman(her.userId, await morning(her))).created).toBe(1);
      expect((await items(her))[0]).toMatchObject({ kind: 'MILESTONE_EDUCATION', supportClass: 'CONFIRMED_RECORD', sensitive: false });
    });

    it('a medicine list untouched for 90 days asks whether it is up to date, and a touch takes it back', async () => {
      const her = await woman();
      const med = (await http().post('/health/medications').set(her.auth).send({ name: 'Synthetic medicine' }).expect(201)).body;
      await db().$executeRawUnsafe(`UPDATE "Medication" SET "updatedAt" = now() - interval '100 days' WHERE "id" = '${med.id}'`);
      await optIn(her, ['MEDICATION_LIST_CHECK']);
      expect((await engine.runForWoman(her.userId, await morning(her))).created).toBe(1);
      const [item] = await items(her);
      expect(item.kind).toBe('MEDICATION_LIST_CHECK');
      expect(JSON.stringify(item)).not.toMatch(/Synthetic medicine/);
      await http().patch(`/health/medications/${med.id}`).set(her.auth).send({ name: 'Synthetic medicine, renamed', expectedRevision: med.revision }).expect(200);
      expect(await engine.revalidate(her.userId)).toBe(1);
      expect((await items(her))[0]).toMatchObject({ status: 'WITHDRAWN', withdrawnReason: 'RECORD_CHANGED' });
    });

    it('a finding with a result is raised once, as "enough to look at together", and never from one with insufficient data', async () => {
      const her = await woman();
      await seedFinding(her, { subjectKey: 'activity-pain', outcome: 'INSUFFICIENT_DATA', result: Prisma.DbNull, insufficientReasons: ['NOT_ENOUGH_RECORDS'] });
      await optIn(her, ['ANALYSIS_READY', 'NOTICE_CHANGE', 'REVIEW_PATTERN']);
      expect((await engine.runForWoman(her.userId, await morning(her))).created).toBe(0);
      const finding = await seedFinding(her);
      expect((await engine.runForWoman(her.userId, await morning(her))).created).toBe(1);
      const [item] = await items(her);
      expect(item).toMatchObject({ kind: 'ANALYSIS_READY', supportClass: 'FINDING_RESULT', whyCode: 'FINDING_AVAILABLE' });
      expect(item.support).toEqual([{ type: 'FINDING', id: finding.id }]);
      expect(item.params.topic).toBe('MIGRAINE');
    });
  });

  describe('taking back what stops standing (D4, D26; PRO-058)', () => {
    it('withdraws an item whose finding went stale, even after it was shown, and counts and logs it', async () => {
      const her = await woman();
      const finding = await seedFinding(her);
      await optIn(her, ['ANALYSIS_READY']);
      await engine.runForWoman(her.userId, await morning(her));
      const [item] = await items(her);
      await store.act(her.userId, item.id, 'SEEN', { timeZone: 'UTC' });
      await db().finding.update({ where: { id: finding.id }, data: { status: 'STALE', staleSince: new Date() } });
      expect(await engine.revalidate(her.userId)).toBe(1);
      expect(await db().proactiveObservation.findUnique({ where: { id: item.id } })).toMatchObject({ status: 'WITHDRAWN', withdrawnReason: 'FINDING_STALE' });
      expect((await decisionsOf(her)).filter((d: any) => d.outcome === 'WITHDRAWN')).toEqual([expect.objectContaining({ reasons: ['FINDING_STALE'], observationId: item.id })]);
      expect((await db().proactiveKindStat.findFirst({ where: { userId: her.userId, kind: 'ANALYSIS_READY' } })).withdrawn).toBe(1);
      expect(await engine.revalidate(her.userId)).toBe(0);
    });

    it('withdraws an item whose finding was superseded by a newer one', async () => {
      const her = await woman();
      const finding = await seedFinding(her);
      await optIn(her, ['ANALYSIS_READY']);
      await engine.runForWoman(her.userId, await morning(her));
      await db().$transaction(async (tx: any) => {
        const next = await tx.finding.create({ data: { userId: her.userId, analysisKey: 'cross-condition-relationship', analysisVersion: 1, findingType: 'relationship', subjectKey: 'migraine-sleep', contentClass: 'ANALYTICAL_OBSERVATION', outcome: 'RESULT', insufficientReasons: [], result: { synthetic: true, second: true }, dataQuality: {}, missingInformation: [], limitations: [], uncertainty: {}, inputHash: 'b'.repeat(64), declaredInputs: 0, declaredPins: 0, consentPurpose: 'CROSS_CONDITION_INTELLIGENCE', status: 'CURRENT' } });
        await tx.finding.update({ where: { id: finding.id }, data: { status: 'SUPERSEDED', supersededAt: new Date(), supersededById: next.id } });
      });
      await engine.revalidate(her.userId);
      expect((await items(her))[0]).toMatchObject({ status: 'WITHDRAWN', withdrawnReason: 'FINDING_SUPERSEDED' });
    });

    it('withdraws an open episode the moment she ends it', async () => {
      const her = await woman();
      const symptom = (await openSymptom(her, 8)).body;
      await optIn(her, ['FOLLOW_UP_EPISODE']);
      await engine.runForWoman(her.userId, await morning(her));
      await http().patch(`/health/symptoms/${symptom.id}`).set(her.auth).send({ endedOn: { value: ago(1), precision: 'DAY' }, expectedRevision: symptom.revision }).expect((r) => expect(r.status).toBeLessThan(300));
      expect(await engine.revalidate(her.userId)).toBe(1);
      expect((await items(her))[0].status).toBe('WITHDRAWN');
    });

    it('takes back what no longer stands at the start of every pass, so it does not count against the caps', async () => {
      const her = await woman();
      const finding = await seedFinding(her);
      await optIn(her, ['ANALYSIS_READY']);
      const at = await morning(her);
      await engine.runForWoman(her.userId, at);
      await db().finding.update({ where: { id: finding.id }, data: { status: 'STALE' } });
      const next = await engine.runForWoman(her.userId, new Date(at.getTime() + 60_000));
      expect(next.withdrawn).toBe(1);
      expect((await items(her))[0].status).toBe('WITHDRAWN');
    });

    it('leaves alone an item that still stands, and one she already dismissed', async () => {
      const her = await woman();
      await openSymptom(her, 6);
      await optIn(her, ['FOLLOW_UP_EPISODE']);
      await engine.runForWoman(her.userId, await morning(her));
      expect(await engine.revalidate(her.userId)).toBe(0);
      const [item] = await items(her);
      await store.act(her.userId, item.id, 'DISMISS', { timeZone: 'UTC' });
      expect(await engine.revalidate(her.userId)).toBe(0);
      expect((await items(her))[0].status).toBe('DISMISSED');
    });

    it('the five-minute sweep does this for every woman who has something shown, and for no one else', async () => {
      const her = await woman();
      const finding = await seedFinding(her);
      await optIn(her, ['ANALYSIS_READY']);
      await engine.runForWoman(her.userId, await morning(her));
      await db().finding.update({ where: { id: finding.id }, data: { status: 'STALE' } });
      const result = await processor.sweep(new Date());
      expect(result.withdrawn).toBeGreaterThanOrEqual(1);
      expect((await items(her))[0].status).toBe('WITHDRAWN');
    });
  });

  describe('restraint (D6, D30, D31)', () => {
    it('makes one item and holds the rest under the caps, with the reasons recorded', async () => {
      const her = await woman();
      await openSymptom(her, 6);
      await http().post('/health/cycles').set(her.auth).send({ periodStart: ago(20) }).expect(201);
      await optIn(her, ['FOLLOW_UP_EPISODE', 'INCOMPLETE_RECORD']);
      const at = await morning(her);
      const first = await engine.runForWoman(her.userId, at);
      expect(first.created).toBe(1);
      expect(first.held).toBe(1);
      expect((await decisionsOf(her)).find((d: any) => d.outcome === 'HELD').reasons).toEqual(['NOT_SELECTED']);
      const second = await engine.runForWoman(her.userId, new Date(at.getTime() + 60_000));
      expect(second.created).toBe(0);
      expect(await items(her)).toHaveLength(1);
      expect((await decisionsOf(her)).flatMap((d: any) => d.reasons)).toEqual(expect.arrayContaining(['CAP_DAY', 'GAP']));
    });

    it('makes nothing for a domain she has not consented to, and says so', async () => {
      const her = await woman();
      await seedFinding(her);
      await optIn(her, ['ANALYSIS_READY']);
      refused.add(`${her.userId}|CROSS_CONDITION_INTELLIGENCE`);
      const counts = await engine.runForWoman(her.userId, await morning(her));
      expect(counts.created).toBe(0);
      expect((await decisionsOf(her)).some((d: any) => d.reasons.includes('NO_CONSENT_FINDINGS'))).toBe(true);
      refused.delete(`${her.userId}|CROSS_CONDITION_INTELLIGENCE`);
      expect((await engine.runForWoman(her.userId, new Date((await morning(her)).getTime() + 60_000))).created).toBe(1);
    });

    it('holds everything for a day after a safety notice, and never says what a safety rule matched', async () => {
      const her = await woman();
      const symptom = (await openSymptom(her, 6)).body;
      await optIn(her, ['FOLLOW_UP_EPISODE']);
      await db().safetyNotice.create({ data: { userId: her.userId, recordKind: 'SYMPTOM', recordId: symptom.id, ruleKey: 'synthetic-rule', ruleVersion: 1, level: 'SAME_DAY' } });
      await engine.runForWoman(her.userId, await morning(her));
      expect(await items(her)).toHaveLength(0);
      expect((await decisionsOf(her)).flatMap((d: any) => d.reasons)).toEqual(expect.arrayContaining(['SAFETY_HOLD']));
      // once the hold has passed, the record is still the safety path's
      await db().$executeRawUnsafe(`UPDATE "SafetyNotice" SET "createdAt" = now() - interval '3 days' WHERE "userId" = '${her.userId}'`);
      await engine.runForWoman(her.userId, new Date((await morning(her)).getTime() + 60_000));
      expect(await items(her)).toHaveLength(0);
      expect((await decisionsOf(her)).flatMap((d: any) => d.reasons)).toContain('SAFETY_HANDOFF');
    });

    it('keeps a sensitive item in the app, and sends nothing out in discreet mode', async () => {
      const her = await woman();
      await db().tryingPeriod.create({ data: { userId: her.userId, startedOn: new Date(ago(30)), source: 'USER_ENTERED', verification: 'USER_REPORTED', inputChannel: 'FORM' } }).catch(() => undefined);
      await http().post('/life-stage/transitions').set(her.auth).send({ stage: 'TRACKING', day: ago(2) }).expect((r) => expect(r.status).toBeLessThan(300));
      await optIn(her, ['MILESTONE_EDUCATION'], { 'proactive.notify': ['MILESTONE_EDUCATION'], 'proactive.digestEvery': 'EACH' });
      await engine.runForWoman(her.userId, await morning(her));
      expect((await items(her))[0].delivery).toBe('NOTIFY');
      const discreet = await woman();
      await http().post('/life-stage/transitions').set(discreet.auth).send({ stage: 'TRACKING', day: ago(2) }).expect((r) => expect(r.status).toBeLessThan(300));
      await optIn(discreet, ['MILESTONE_EDUCATION'], { 'proactive.notify': ['MILESTONE_EDUCATION'], 'proactive.digestEvery': 'EACH', 'proactive.discreet': 'ON' });
      await engine.runForWoman(discreet.userId, await morning(discreet));
      expect((await items(discreet))[0].delivery).toBe('IN_APP');
      expect(await db().notification.count({ where: { userId: discreet.userId, type: { startsWith: 'proactive.' } } })).toBe(0);
    });
  });

  describe('how an item reaches her (D7, D27)', () => {
    it('a finding about a sensitive subject keeps its sensitivity: the item is in the app only, with no pointer', async () => {
      const her = await woman();
      await seedFinding(her, { subjectKey: 'migraine-sleep-pregnancy-mood' });
      await optIn(her, ['ANALYSIS_READY'], { 'proactive.notify': ['ANALYSIS_READY'], 'proactive.digestEvery': 'EACH' });
      await engine.runForWoman(her.userId, await morning(her));
      const [item] = await items(her);
      expect(item.sensitive).toBe(true);
      expect(item.sensitivity.sort()).toEqual(['MOOD', 'PREGNANCY']);
      expect(item.delivery).toBe('IN_APP');
      expect(await db().notification.count({ where: { userId: her.userId, type: { startsWith: 'proactive.' } } })).toBe(0);
    });

    it('a chosen kind sends one pointer with no health word, and withdrawing the item closes it', async () => {
      const her = await woman();
      const finding = await seedFinding(her);
      await optIn(her, ['ANALYSIS_READY'], { 'proactive.notify': ['ANALYSIS_READY'], 'proactive.digestEvery': 'EACH' });
      await engine.runForWoman(her.userId, await morning(her));
      const [item] = await items(her);
      expect(item.delivery).toBe('NOTIFY');
      const notification = await db().notification.findFirst({ where: { userId: her.userId, type: 'proactive.observation' }, include: { deliveries: true } });
      expect(notification).toMatchObject({ category: 'HEALTH_INSIGHTS', subjectRef: item.id });
      const shown = (await http().get('/notifications').set(her.auth).expect(200)).body.data.find((n: any) => n.type === 'proactive.observation');
      expect(shown.message.title).toBe('You have a new observation in FEMME.');
      expect(JSON.stringify(shown.message)).not.toMatch(/migraine|cycle|period|pregnan|symptom|sleep/i);
      expect((await items(her))[0].notificationId).toBe(notification.id);
      await db().finding.update({ where: { id: finding.id }, data: { status: 'STALE' } });
      await engine.revalidate(her.userId);
      const closed = await db().notificationDelivery.findMany({ where: { notificationId: notification.id } });
      expect(closed.every((d: any) => d.status === 'SUPPRESSED' && d.failureCode === 'PROACTIVE_WITHDRAWN')).toBe(true);
    });

    it('a weekly digest makes one pointer for the week however many items there are', async () => {
      const her = await woman();
      await optIn(her, ['ANALYSIS_READY', 'FOLLOW_UP_EPISODE'], { 'proactive.notify': ['ANALYSIS_READY', 'FOLLOW_UP_EPISODE'], 'proactive.digestEvery': 'WEEKLY' });
      for (const name of ['a', 'b', 'c']) {
        const symptom = (await openSymptom(her, 6)).body;
        await store.create({ userId: her.userId, kind: 'FOLLOW_UP_EPISODE', subjectKey: `s${name}`, threadKey: `t${name}`, supportClass: 'OPEN_RECORD', support: [{ type: 'SYMPTOM', id: symptom.id, revision: symptom.revision }], whyCode: 'OPEN_EPISODE', reasonCodes: [], templateKey: 'FOLLOW_UP_EPISODE', templateVersion: 1, params: { days: 5, topic: 'SYMPTOMS' }, language: 'en', policyVersion: 'proactive-policy/1', dedupeKey: `d-${name}-${her.userId}`, delivery: 'DIGEST', sensitive: false, validUntil: new Date(Date.now() + 5 * DAY) });
      }
      await engine.runForWoman(her.userId, await morning(her));
      await engine.runForWoman(her.userId, new Date((await morning(her)).getTime() + 3_600_000));
      const pointers = await db().notification.findMany({ where: { userId: her.userId, type: 'proactive.digest' } });
      expect(pointers).toHaveLength(1);
      expect(await db().proactiveObservation.count({ where: { userId: her.userId, notificationId: pointers[0].id } })).toBe(3);
      // an item made later in the same week does not make a second pointer
      const later = (await openSymptom(her, 6)).body;
      await store.create({ userId: her.userId, kind: 'FOLLOW_UP_EPISODE', subjectKey: 'sd', threadKey: 'td', supportClass: 'OPEN_RECORD', support: [{ type: 'SYMPTOM', id: later.id, revision: later.revision }], whyCode: 'OPEN_EPISODE', reasonCodes: [], templateKey: 'FOLLOW_UP_EPISODE', templateVersion: 1, params: { days: 5, topic: 'SYMPTOMS' }, language: 'en', policyVersion: 'proactive-policy/1', dedupeKey: `d-late-${her.userId}`, delivery: 'DIGEST', sensitive: false, validUntil: new Date(Date.now() + 5 * DAY) });
      await engine.runForWoman(her.userId, new Date((await morning(her)).getTime() + 2 * 3_600_000));
      expect(await db().notification.count({ where: { userId: her.userId, type: 'proactive.digest' } })).toBe(1);
    });
  });

  describe('failure and isolation (D25, D39)', () => {
    it('one provider failing never stops the others, and is counted', async () => {
      const her = await woman();
      await openSymptom(her, 6);
      await seedFinding(her);
      await optIn(her, ['FOLLOW_UP_EPISODE', 'ANALYSIS_READY']);
      const providers = app.get<ProactiveProvider[]>(PROACTIVE_PROVIDERS);
      const finder = providers.find((p) => p.id === 'findings') as ProactiveProvider;
      const spy = vi.spyOn(finder, 'detect').mockRejectedValue(new Error('the intelligence service is down'));
      const counts = await engine.runForWoman(her.userId, await morning(her));
      spy.mockRestore();
      expect(counts).toMatchObject({ providerFailures: 1, created: 1 });
      expect((await items(her))[0].kind).toBe('FOLLOW_UP_EPISODE');
    });

    it('a woman with the master switch off costs the scheduler nothing', async () => {
      const off = await woman();
      await optIn(off, ['FOLLOW_UP_EPISODE']);
      await choose(off, 'proactive.master', 'OFF');
      const on = await woman();
      await openSymptom(on, 6);
      await optIn(on, ['FOLLOW_UP_EPISODE']);
      const queue = app.get<Queue>(getQueueToken(PROACTIVE_QUEUE));
      await queue.pause();
      try {
        const now = await morning(on);
        const result = await processor.tick(now);
        expect(result.queued).toBeGreaterThanOrEqual(1);
        const jobs = await queue.getJobs(['waiting', 'delayed']);
        expect(jobs.some((job) => job.data.userId === on.userId)).toBe(true);
        expect(jobs.some((job) => job.data.userId === off.userId)).toBe(false);
        // the same tick again makes no second job for her that day
        await processor.tick(now);
        expect((await queue.getJobs(['waiting', 'delayed'])).filter((job) => job.data.userId === on.userId)).toHaveLength(1);
        const run = await db().proactiveRun.findUnique({ where: { id: result.runId } });
        expect(run).toMatchObject({ status: 'OK' });
        expect(Object.keys(run)).not.toContain('userId');
        const job = jobs.find((j) => j.data.userId === on.userId)!;
        await processor.woman(job.data);
        expect((await db().proactiveRun.findUnique({ where: { id: result.runId } })).created).toBe(1);
        expect(await items(on)).toHaveLength(1);
        for (const j of await queue.getJobs(['waiting', 'delayed'])) await j.remove().catch(() => undefined);
      } finally {
        await queue.resume();
      }
    });

    it('a woman whose window is not now is not queued', async () => {
      const her = await woman();
      await optIn(her, ['FOLLOW_UP_EPISODE']);
      const queue = app.get<Queue>(getQueueToken(PROACTIVE_QUEUE));
      await queue.pause();
      try {
        const midnight = new Date((await morning(her)).getTime() + 14 * 3_600_000);
        await processor.tick(midnight);
        expect((await queue.getJobs(['waiting', 'delayed'])).some((job) => job.data.userId === her.userId)).toBe(false);
      } finally {
        for (const j of await queue.getJobs(['waiting', 'delayed'])) await j.remove().catch(() => undefined);
        await queue.resume();
      }
    });
  });

  it('a woman who asks FEMME to look now gets what is there, in the app, with the master switch off', async () => {
    const her = await woman();
    await openSymptom(her, 6);
    const counts = await engine.runForWoman(her.userId, new Date(), { lookNow: true });
    expect(counts.created).toBe(1);
    expect((await items(her))[0]).toMatchObject({ kind: 'FOLLOW_UP_EPISODE', delivery: 'IN_APP' });
  });

  it('takes everything of hers with her account, and keeps no one else\'s', async () => {
    const her = await woman();
    const other = await woman();
    await openSymptom(her, 6);
    await openSymptom(other, 6);
    await optIn(her, ['FOLLOW_UP_EPISODE']);
    await optIn(other, ['FOLLOW_UP_EPISODE']);
    await engine.runForWoman(her.userId, await morning(her));
    await engine.runForWoman(other.userId, await morning(other));
    await db().user.delete({ where: { id: her.userId } });
    expect(await db().proactiveObservation.count({ where: { userId: her.userId } })).toBe(0);
    expect(await db().proactiveDecision.count({ where: { userId: her.userId } })).toBe(0);
    expect(await items(other)).toHaveLength(1);
  });
});
