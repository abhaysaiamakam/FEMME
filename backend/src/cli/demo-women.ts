import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';

import { PrismaService } from '../database/prisma/prisma.service.js';
import { ConsentPolicyStatus } from '../generated/prisma/client.js';
import { AVAILABLE_AI_CATEGORIES } from '../modules/ai-platform/ai-categories.js';
import { CONSENT_PURPOSES } from '../modules/consent/consent-purposes.js';
import { assertDemoDatabase } from '../modules/demo/demo-mode.js';
import { CycleRecordsService } from '../modules/cycle-records/cycle-records.service.js';
import { MeasurementsService } from '../modules/measurements/measurements.service.js';
import { MedicalConditionsService } from '../modules/medical-conditions/medical-conditions.service.js';
import { MedicationsService } from '../modules/medications/medications.service.js';
import { ReproductiveObservationsService } from '../modules/reproductive-observations/reproductive-observations.service.js';
import { MigraineEpisodesService } from '../modules/migraine/migraine-episodes.service.js';
import { ModuleSelectionService } from '../modules/onboarding/module-selection.service.js';
import { SymptomEntriesService } from '../modules/symptom-entries/symptom-entries.service.js';
import { ActivityEntriesService } from '../modules/wellbeing/activity-entries.service.js';
import { CheckInsService } from '../modules/wellbeing/check-ins.service.js';
import { HydrationEntriesService } from '../modules/wellbeing/hydration-entries.service.js';
import { SleepEntriesService } from '../modules/wellbeing/sleep-entries.service.js';
import { addDays, generateLife, LIFE_KEYS, type Life } from './demo-data/life-generator.js';

/**
 * The four demonstration women (H2): made-up lives of 14 to 16 months, written through the application's own services so that consent,
 * ownership, validation, provenance and revisions are the real ones. **A demonstration, test or scratch database only.** The records are
 * synthetic; nothing a user sees says "demo". Nothing here approves a rule or changes a status.
 */
const PURPOSES = [
  'PERSONAL_HEALTH_MANAGEMENT', 'PERSONALISATION', 'DOCUMENT_REVIEW', 'CROSS_CONDITION_INTELLIGENCE', 'LIFESTYLE_INSIGHTS', 'CYCLE_PREDICTION', 'CYCLE_INSIGHTS',
  'AI_HEALTH_ASSISTANCE', 'AI_CATEGORY_ACCESS',
] as const;

/** H5: the demonstration women have let FEMME AI use every kind it can use, her sleep, activity, food and wellbeing records included, through the real settings route. */
const AI_CATEGORIES = AVAILABLE_AI_CATEGORIES;

/** H5: the goals each demonstration woman set herself (the goal catalogue's own keys), so that goal progress has something true to count. */
const GOALS: Readonly<Record<string, readonly string[]>> = {
  asha: ['UNDERSTAND_MY_CYCLE', 'TRACK_SYMPTOMS', 'STAY_ACTIVE', 'NOTICE_SLEEP'],
  meera: ['UNDERSTAND_MY_CYCLE', 'PLAN_PREGNANCY'],
  priya: ['PREPARE_FOR_APPOINTMENTS', 'TRACK_SYMPTOMS'],
  lakshmi: ['UNDERSTAND_MY_CYCLE', 'NOTICE_SLEEP', 'MEDICATION_ROUTINE'],
  kavya: ['PREPARE_FOR_APPOINTMENTS', 'STAY_ACTIVE'],
};

const WOMEN: Record<Life['key'], { email: string; stage: string; condition?: { name: string; termCode?: string }; medication?: { name: string; dosage: string; dosageUnit: string } }> = {
  asha: { email: 'asha.menon@example.com', stage: 'TRACKING', condition: { name: 'PCOS', termCode: 'PCOS' }, medication: { name: 'Metformin', dosage: '500', dosageUnit: 'mg' } },
  meera: { email: 'meera.iyer@example.com', stage: 'CONCEIVING' },
  priya: { email: 'priya.nair@example.com', stage: 'PREGNANT' },
  lakshmi: { email: 'lakshmi.rao@example.com', stage: 'PERIMENOPAUSE' },
};

/** Her onboarding choice, through the real routes. */
async function chooseJourneys(call: <T = any>(method: string, path: string, body?: unknown, token?: string, expect?: number) => Promise<T>, token: string, keys: readonly string[]): Promise<void> {
  const state = await call<{ version: number }>('GET', '/onboarding/me', undefined, token);
  await call('PUT', '/onboarding/me/journeys', { journeys: keys.map((key) => ({ key, state: 'ENABLED' })), expectedVersion: state.version }, token);
  await call('POST', '/onboarding/me/complete', {}, token);
}

export interface DemoWoman { key: Life['key']; email: string; password: string; userId: string; records: Record<string, number> }

export async function seedDemoWomen(app: INestApplication, baseUrl: string, options: { lastDay?: string; only?: ReadonlyArray<Life['key']>; databaseUrl?: string; passwords?: Readonly<Record<string, string>> } = {}): Promise<DemoWoman[]> {
  assertDemoDatabase(options.databaseUrl ?? process.env.DATABASE_URL);
  const prisma = app.get(PrismaService);
  const lastDay = options.lastDay ?? new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const call = async <T = any>(method: string, path: string, body?: unknown, token?: string, expect = 200): Promise<T> => {
    const response = await fetch(`${baseUrl}${path}`, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    if (response.status >= 300 && response.status !== expect) throw new Error(`DEMO_STEP_FAILED: ${method} ${path} answered ${response.status} ${(await response.text()).slice(0, 160)}`);
    return (response.status === 204 ? undefined : await response.json()) as T;
  };
  const cycles = app.get(CycleRecordsService);
  const symptoms = app.get(SymptomEntriesService);
  const migraine = app.get(MigraineEpisodesService);
  const modules = app.get(ModuleSelectionService);
  const sleeps = app.get(SleepEntriesService);
  const drinks = app.get(HydrationEntriesService);
  const checkIns = app.get(CheckInsService);
  const activities = app.get(ActivityEntriesService);
  const observations = app.get(ReproductiveObservationsService);
  const measurements = app.get(MeasurementsService);
  const conditions = app.get(MedicalConditionsService);
  const medications = app.get(MedicationsService);
  const date = (day: string) => ({ value: day, precision: 'DAY' });

  const out: DemoWoman[] = [];
  for (const key of options.only ?? LIFE_KEYS) {
    const who = WOMEN[key];
    if (await prisma.user.findUnique({ where: { email: who.email }, select: { id: true } })) continue;
    const password = options.passwords?.[key] ?? `Fm-${randomUUID()}!`;
    await call('POST', '/auth/register', { email: who.email, password }, undefined, 201);
    const user = await prisma.user.update({ where: { email: who.email }, data: { status: 'ACTIVE', emailVerifiedAt: new Date() }, select: { id: true } });
    const token = (await call<{ accessToken: string }>('POST', '/auth/login', { email: who.email, password })).accessToken;
    for (const purposeKey of PURPOSES) {
      const policy = await prisma.consentPolicy.findFirst({ where: { purposeKey: CONSENT_PURPOSES[purposeKey].key, status: ConsentPolicyStatus.ACTIVE, isLegacy: false, effectiveAt: { lte: new Date() }, OR: [{ retiredAt: null }, { retiredAt: { gt: new Date() } }] }, orderBy: { effectiveAt: 'desc' } });
      if (policy) await call('POST', '/consent/grant', { policyId: policy.id, accepted: true }, token, 201);
    }
    await call('PATCH', '/ai/settings', { categories: [...AI_CATEGORIES] }, token);
    for (const goalKey of GOALS[key] ?? []) await call('POST', '/health/profile/me/goals', { goalKey }, token, 201);

    const life = generateLife(key, lastDay);
    const userId = user.id;
    const count: Record<string, number> = {};
    const bump = (name: string) => { count[name] = (count[name] ?? 0) + 1; };
    let conditionId: string | undefined;
    if (who.condition) {
      const created = (await conditions.createCondition(userId, { name: who.condition.name, status: 'ACTIVE', diagnosedOn: date(addDays(lastDay, -900)) } as never)) as { id: string };
      conditionId = created.id;
      bump('conditions');
    }
    if (who.medication) {
      await medications.createMedication(userId, { name: who.medication.name, dosage: who.medication.dosage, dosageUnit: who.medication.dosageUnit, status: 'ACTIVE', startedOn: date(addDays(lastDay, -400)), conditionId } as never);
      bump('medications');
    }
    for (const cycle of life.cycles) { await cycles.createCycleRecord(userId, { periodStart: cycle.periodStart, periodEnd: cycle.periodEnd, bleedingIntensity: cycle.bleedingIntensity } as never); bump('cycles'); }
    if (key === 'asha') await modules.setMine(userId, 'migraine', true);
    let headaches = 0;
    for (const s of life.symptoms) {
      const base = { name: s.name, termCode: s.termCode, severity: s.severity, painScore: s.painScore, startedOn: date(s.day) };
      if (key === 'asha' && s.termCode === 'HEADACHE') {
        // her headaches are logged as migraine episodes, some with the things she noticed
        headaches += 1;
        const details = { nausea: headaches % 3 !== 0, lightSensitivity: headaches % 2 === 0, headAreas: [headaches % 2 ? 'LEFT_SIDE' : 'TEMPLE'], ...(headaches % 4 === 0 ? { triggers: ['POOR_SLEEP'] } : headaches % 5 === 0 ? { triggers: ['STRESS'] } : {}) };
        await migraine.log(userId, { ...base, details } as never);
        bump('migraine episodes');
      } else {
        await symptoms.createSymptom(userId, base as never);
        bump('symptoms');
      }
    }
    for (const s of life.sleeps) { await sleeps.create(userId, { startedOn: date(s.day), durationMinutes: s.durationMinutes, quality: s.quality, note: s.note } as never, 'FORM'); bump('sleep'); }
    for (const d of life.drinks) { await drinks.create(userId, { amount: d.millilitres, unit: 'mL', drink: 'Water', occurredOn: date(d.day) } as never, 'FORM'); bump('drinks'); }
    for (const c of life.checkIns) { await checkIns.create(userId, { kind: c.kind, rating: c.rating, stressLevel: c.stressLevel, note: c.note, occurredOn: date(c.day) } as never, 'FORM'); bump('check-ins'); }
    for (const a of life.activities) { await activities.create(userId, { name: a.name, effort: a.effort, durationMinutes: a.durationMinutes, startedOn: date(a.day) } as never, 'FORM'); bump('activities'); }
    for (const o of life.observations) { await observations.createObservation(userId, { type: o.type, observedOn: o.day, numericValue: o.numericValue, valueCode: o.valueCode, ...(o.type === 'BASAL_BODY_TEMPERATURE' ? { temperatureUnit: 'CELSIUS', measurementMethod: 'ORAL' } : {}) } as never); bump('observations'); }
    for (const m of life.measurements.filter((item) => item.type === 'WEIGHT')) { await measurements.createMeasurement(userId, { type: m.type, value: m.value, unit: m.unit, measuredOn: date(m.day) } as never); bump('measurements'); }

    if (key === 'priya') {
      // H3: her pregnancy and the tools of her pregnancy, all through the real routes (consent, ownership, provenance and revisions are the real ones)
      const lmp = life.cycles.at(-1)?.periodStart ?? addDays(lastDay, -182);
      const pregnancyId = (await call<{ id: string }>('POST', '/health/profile/me/pregnancies', { status: 'ONGOING', startedOn: date(lmp) }, token, 201)).id;
      bump('pregnancies');
      const visit = async (offset: number, title: string, attended: boolean, startTime: string) => {
        const created = await call<{ id: string; revision: number }>('POST', '/health/appointments', { kind: 'ANTENATAL', title, day: addDays(lastDay, offset), startTime, place: 'Sample Maternity Clinic', clinicianName: 'Dr. Sample (made up)', pregnancyId }, token, 201);
        if (attended) await call('PATCH', `/health/appointments/${created.id}`, { status: 'ATTENDED', expectedRevision: created.revision }, token);
        bump('appointments');
      };
      await visit(-150, 'First antenatal visit', true, '10:30');
      await visit(-112, 'First scan', true, '09:00');
      await visit(-56, 'Anomaly scan', true, '11:15');
      await visit(-14, 'Glucose test and check', true, '11:15');
      await visit(12, 'Routine antenatal check', false, '08:30');
      await visit(26, 'Growth scan', false, '11:15');
      // baby-movement counting: a few evenings of the last three weeks (a count is hers; nothing here calls it normal or low)
      for (const [daysBack, minutes, movements] of [[20, 40, 10], [17, 55, 10], [14, 35, 11], [11, 50, 10], [8, 45, 12], [5, 40, 10], [2, 50, 11]] as const) {
        const start = new Date(`${addDays(lastDay, -daysBack)}T14:30:00.000Z`); // eight in the evening in India
        await call('POST', `/health/pregnancy/${pregnancyId}/movement-sessions`, { startedAt: start.toISOString(), endedAt: new Date(start.getTime() + minutes * 60_000).toISOString(), movements }, token, 201);
        bump('movement sessions');
      }
      // the hospital bag list (standard lines, some ticked) and a birth plan she has started
      await call('POST', `/health/pregnancy/${pregnancyId}/plan-items/default-checklist`, {}, token, 201);
      const lines = (await call<{ data: Array<{ id: string; kind: string; revision: number }> }>('GET', `/health/pregnancy/${pregnancyId}/plan-items`, undefined, token)).data.filter((item) => item.kind === 'CHECKLIST');
      for (const line of lines.slice(0, 4)) { await call('PATCH', `/health/pregnancy/${pregnancyId}/plan-items/${line.id}`, { done: true, expectedRevision: line.revision }, token); bump('checklist lines ticked'); }
      for (const [section, text] of [['Support', 'My sister to be with me; my husband for the first stage'], ['Pain relief', 'I would like to keep my options open and decide on the day'], ['After the birth', 'Skin-to-skin contact as soon as possible']] as const) {
        await call('POST', `/health/pregnancy/${pregnancyId}/plan-items`, { kind: 'BIRTH_PLAN', section, text }, token, 201);
        bump('birth plan lines');
      }
      // her supplements are ordinary medication records, so the pregnancy overview reads them from where they already are
      await medications.createMedication(userId, { name: 'Iron and folic acid tablets', status: 'ACTIVE', startedOn: date(lmp) } as never);
      bump('medications');
    }
    await call('POST', '/life-stage/transitions', { stage: who.stage, day: lastDay }, token);
    // what she would have chosen at onboarding: her screens adapt to it (no journey means no cycle card)
    await chooseJourneys(call, token, who.stage === 'PREGNANT' ? ['pregnancy', 'records-only'] : ['cycle-tracking', 'records-only']);
    // so her links and anything worth pointing out are there the moment she signs in, not only after a daily pass
    // needs the intelligence service; without it she still loads, and "demo:check" reports the service
    await call('POST', '/health/findings/refresh', {}, token).catch((error: unknown) => {
      if (!(error instanceof Error) || !error.message.includes('answered 503')) throw error;
      process.stderr.write(`${key}: links not calculated, the intelligence service did not answer\n`);
    });
    await call('POST', '/proactive/look', {}, token);
    out.push({ key, email: who.email, password, userId, records: count });
  }
  return out;
}

/**
 * The fifth demonstration woman (H3 stage C): Kavya, about six weeks after a birth she recorded when she ended her pregnancy. Written through the same
 * routes and services as the others. She has no generated life: a few made-up records, her feeding log, two postpartum visits and a check-in.
 * **A demonstration, test or scratch database only.** Left alone if she already exists.
 */
export async function seedPostpartumWoman(app: INestApplication, baseUrl: string, options: { lastDay?: string; databaseUrl?: string; password?: string } = {}): Promise<DemoWoman | null> {
  assertDemoDatabase(options.databaseUrl ?? process.env.DATABASE_URL);
  const prisma = app.get(PrismaService);
  const lastDay = options.lastDay ?? new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const email = 'kavya.pillai@example.com';
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) return null;
  const call = async <T = any>(method: string, path: string, body?: unknown, token?: string, expect = 200): Promise<T> => {
    const response = await fetch(`${baseUrl}${path}`, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    if (response.status >= 300 && response.status !== expect) throw new Error(`DEMO_STEP_FAILED: ${method} ${path} answered ${response.status} ${(await response.text()).slice(0, 160)}`);
    return (response.status === 204 ? undefined : await response.json()) as T;
  };
  const password = options.password ?? `Fm-${randomUUID()}!`;
  await call('POST', '/auth/register', { email, password }, undefined, 201);
  const user = await prisma.user.update({ where: { email }, data: { status: 'ACTIVE', emailVerifiedAt: new Date() }, select: { id: true } });
  const token = (await call<{ accessToken: string }>('POST', '/auth/login', { email, password })).accessToken;
  for (const purposeKey of PURPOSES) {
    const policy = await prisma.consentPolicy.findFirst({ where: { purposeKey: CONSENT_PURPOSES[purposeKey].key, status: ConsentPolicyStatus.ACTIVE, isLegacy: false, effectiveAt: { lte: new Date() }, OR: [{ retiredAt: null }, { retiredAt: { gt: new Date() } }] }, orderBy: { effectiveAt: 'desc' } });
    if (policy) await call('POST', '/consent/grant', { policyId: policy.id, accepted: true }, token, 201);
  }
  await call('PATCH', '/ai/settings', { categories: [...AI_CATEGORIES] }, token);
  for (const goalKey of GOALS.kavya ?? []) await call('POST', '/health/profile/me/goals', { goalKey }, token, 201);
  const date = (day: string) => ({ value: day, precision: 'DAY' });
  const count: Record<string, number> = {};
  const bump = (name: string) => { count[name] = (count[name] ?? 0) + 1; };
  const birthDay = addDays(lastDay, -42);
  // the birth is the ended pregnancy: one record, so nothing can disagree with it
  const pregnancyId = (await call<{ id: string }>('POST', '/health/profile/me/pregnancies', { status: 'ENDED', startedOn: date(addDays(birthDay, -273)), endedOn: date(birthDay), outcome: 'LIVE_BIRTH', plurality: 1, gestationWeeksAtEnd: 39, deliveryMode: 'VAGINAL' }, token, 201)).id;
  bump('pregnancies');
  for (const [offset, title, attended] of [[-28, 'Two-week midwife check', true], [3, 'Six-week postnatal check', false]] as const) {
    const created = await call<{ id: string; revision: number }>('POST', '/health/appointments', { kind: 'POSTPARTUM', title, day: addDays(lastDay, offset), startTime: '10:00', place: 'Sample Maternity Clinic', clinicianName: 'Dr. Sample (made up)', pregnancyId }, token, 201);
    if (attended) await call('PATCH', `/health/appointments/${created.id}`, { status: 'ATTENDED', expectedRevision: created.revision }, token);
    bump('appointments');
  }
  // her feeding log: a fortnight of mostly breast feeds, some expressed milk, a little formula; each unit kept as she gave it
  for (let back = 13; back >= 0; back -= 1) {
    const day = addDays(lastDay, -back);
    for (const [time, side] of [['06:30', 'LEFT'], ['10:00', 'RIGHT'], ['14:30', 'LEFT'], ['19:00', 'RIGHT']] as const) {
      await call('POST', '/health/feeding', { kind: 'BREAST', day, startTime: time, side, durationMinutes: 12 + ((back + time.length) % 9) }, token, 201);
      bump('feeds');
    }
    await call('POST', '/health/feeding', { kind: back % 3 === 0 ? 'FORMULA' : 'EXPRESSED_MILK', day, startTime: '23:00', amount: back % 3 === 0 ? 90 : 120, amountUnit: 'ML' }, token, 201);
    bump('feeds');
  }
  await call('POST', '/health/feeding', { kind: 'BREAST', day: addDays(lastDay, -9), startTime: '03:00', side: 'LEFT', durationMinutes: 6, concern: true, note: 'Left breast is sore and warm' }, token, 201);
  bump('feeds');
  const symptoms = app.get(SymptomEntriesService);
  for (const [back, name, severity] of [[30, 'Tiredness', 'MODERATE'], [21, 'Lower back ache', 'MILD'], [12, 'Tiredness', 'MILD'], [6, 'Lower back ache', 'MILD']] as const) {
    await symptoms.createSymptom(user.id, { name, severity, startedOn: date(addDays(lastDay, -back)) } as never);
    bump('symptoms');
  }
  await app.get(CheckInsService).create(user.id, { kind: 'MOOD', rating: 3, note: 'Tired but managing', occurredOn: date(addDays(lastDay, -2)) } as never, 'FORM');
  bump('check-ins');
  await call('POST', '/life-stage/transitions', { stage: 'POSTPARTUM', day: lastDay }, token);
  await chooseJourneys(call, token, ['records-only']);
  return { key: 'kavya' as never, email, password, userId: user.id, records: count };
}
