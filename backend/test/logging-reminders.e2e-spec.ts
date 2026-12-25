import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentPolicyStatus, NotificationCategory, NotificationChannel, StaffRole } from '../src/generated/prisma/client.js';
import { CONSENT_PURPOSES } from '../src/modules/consent/consent-purposes.js';
import { AnalysisRecalculationProcessor } from '../src/modules/findings/analysis-recalculation.processor.js';
import { RELATIONSHIP_ANALYSIS_KEY } from '../src/modules/findings/findings.constants.js';
import { LoggingRemindersProcessor } from '../src/modules/logging-reminders/logging-reminders.processor.js';
import { LoggingRemindersService } from '../src/modules/logging-reminders/logging-reminders.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { computingNow } from './helpers/computing-now.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/** M11.5 stage B2, AC R11. Synthetic relationships and records; today is her cycle day 9. */
describe('Reminders to log what is still needed (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let reminders: LoggingRemindersService;
  let compute: ReturnType<typeof computingNow>;
  let author: TestStaff;
  let approver: TestStaff;
  let policyId: string;
  const users: string[] = [];
  const run = randomUUID().slice(0, 8);
  const http = () => request(app.getHttpServer());
  const reason = 'M11.5 e2e synthetic fixture';
  const of = 'symptoms.headache';
  const today = new Date().toISOString().slice(0, 10);
  const day = (start: string, plus: number) => new Date(Date.parse(`${start}T00:00:00Z`) + plus * 86_400_000).toISOString().slice(0, 10);
  const noon = (plus = 0) => new Date(`${day(today, plus)}T12:00:00Z`);
  // seven periods every 28 days, the latest eight days ago
  const STARTS = Array.from({ length: 7 }, (_, index) => day(today, -8 - 28 * (6 - index)));

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    // her day and time are read in her own zone; here that is UTC, so that the hours below are hers
    await prisma.userPreferences.upsert({ where: { userId: created.userId }, create: { userId: created.userId, timeZone: 'UTC', language: 'en' }, update: { timeZone: 'UTC' } });
    const auth = { Authorization: `Bearer ${(await login(app, created)).accessToken}` };
    const post = async (path: string, body: object) => (await http().post(path).set(auth).send(body).expect(201)).body as { id: string };
    const consent = (await post('/consent/grant', { policyId, accepted: true })).id;
    for (const start of STARTS) await post('/health/cycles', { periodStart: start, periodEnd: day(start, 4) });
    for (const start of STARTS.slice(1)) await post('/health/symptoms', { name: 'Headache', startedOn: { value: day(start, -1), precision: 'DAY' } });
    return { id: created.userId, auth, post, consent };
  };
  type Her = Awaited<ReturnType<typeof account>>;

  const relationship = async (name: string) => {
    const key = `e2e-b2-${name}-${run}`;
    const source = (await http().post('/staff/governance/evidence-sources').set(staffBearer(author.token)).send({
      type: 'CLINICAL_GUIDELINE', title: `Synthetic ${randomUUID()}`, publisher: 'Synthetic Publisher', publicationYear: 2024, reason,
      assessment: { reliability: 'HIGH', relevance: 'MODERATE', applicability: 'Synthetic', nextAssessmentDue: '2028-01-01' },
    }).expect(201)).body as { id: string };
    const rule = (await http().post('/staff/governance/rules').set(staffBearer(author.token)).send({
      key, kind: 'RELATIONSHIP', healthDomains: ['migraine'], analyticalPurpose: 'Synthetic', requiredInputs: ['cycles', of], method: 'Synthetic', rationale: 'Synthetic', limitations: 'Synthetic', reason, evidenceSourceIds: [source.id],
      parameters: { schema: 'cxi-relationship/1', features: [{ type: 'cycle-position', of }], analyses: [{ type: 'recurrence', of, window: { daysBefore: 2, daysAfter: 2 }, atLeast: { cycles: 2, of: 3 }, coverage: { minOutsideShare: 0.05, minOutsideToInside: 0.25 }, halves: { minCycles: 2 } }] },
    }).expect(201)).body as { id: string; versions: Array<{ id: string }> };
    const act = (who: TestStaff, action: string, body: object) => http().post(`/staff/governance/rules/${rule.id}/versions/${rule.versions[0].id}/${action}`).set(staffBearer(who.token)).send(body).expect(200);
    await act(author, 'submit', { reason });
    await act(approver, 'approve', { reason, nextReviewDueOn: '2028-01-01' });
    return { key, retire: () => act(approver, 'retire', { reason }) };
  };
  const written = async (her: Her, key: string) => {
    const outcome = await compute.compute(her.id, RELATIONSHIP_ANALYSIS_KEY, { findingType: 'relationship', subjectKey: key });
    if (outcome.status !== 'WRITTEN') throw new Error(outcome.status);
    return outcome.findingId;
  };
  const turnOn = (her: Her, findingId: string, timeOfDay = '00:00') => http().put('/health/logging-reminders').set(her.auth).send({ findingId, timeOfDay });
  const sent = (her: Her) => prisma.notification.findMany({ where: { userId: her.id, type: 'checkin.tracking' } });
  const mine = (her: Her) => prisma.loggingReminder.findMany({ where: { userId: her.id } });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    reminders = app.get(LoggingRemindersService);
    compute = computingNow(app);
    // the only passes here are the ones each test makes
    await app.get(AnalysisRecalculationProcessor).worker.pause();
    await app.get(LoggingRemindersProcessor).worker.pause();
    const purpose = CONSENT_PURPOSES.CROSS_CONDITION_INTELLIGENCE;
    policyId = (await prisma.consentPolicy.create({
      data: { type: purpose.consentType, purposeKey: purpose.key, version: `e2e-${randomUUID()}`, title: `E2E ${purpose.title}`, summary: 'E2E policy.', policyText: 'E2E policy text.', status: ConsentPolicyStatus.ACTIVE, effectiveAt: new Date(Date.now() - 1_000) },
    })).id;
    author = await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'b2-author');
    approver = await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'b2-approver');
  }, 180_000);

  afterAll(async () => {
    void app.get(AnalysisRecalculationProcessor).worker.resume();
    void app.get(LoggingRemindersProcessor).worker.resume();
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await removeTestStaff(prisma);
    await prisma.consentPolicy.deleteMany({ where: { id: policyId } });
    await app.close();
  });

  it('says what is still needed, and sends nothing until she turns a reminder on', async () => {
    const rule = await relationship('optin');
    const her = await account();
    const id = await written(her, rule.key);
    const finding = await prisma.finding.findUniqueOrThrow({ where: { id } });
    expect((finding.result as { analyses: Array<{ reason: string; needed: unknown }> }).analyses[0]).toMatchObject({ reason: 'LOGGING_NOT_SHOWN_OUTSIDE_WINDOW', needed: { kind: 'LOG_AWAY_FROM_WINDOW', daysPerCycle: 2, fromCycleDay: 4, toCycleDay: 26 } });
    await reminders.sendDue(noon());
    expect([await mine(her), await sent(her)]).toEqual([[], []]);

    const on = (await turnOn(her, id).expect(200)).body;
    expect(on.cycleDays).toEqual([9, 21]);
    expect((await turnOn(her, id, '08:30').expect(200)).body.id).toBe(on.id);
    expect((await http().get('/health/logging-reminders').set(her.auth).expect(200)).body).toEqual([{ id: on.id, timeOfDay: '08:30' }]);

    await reminders.sendDue(noon());
    await reminders.sendDue(noon());
    const notifications = await sent(her);
    expect(notifications.map((item) => item.subjectRef)).toEqual([on.id]);
    // nothing on it says what it is about
    const shown = JSON.stringify([notifications, (await http().get('/notifications').set(her.auth).expect(200)).body]);
    expect(shown).not.toMatch(new RegExp(`headache|symptom|period|cycle|${rule.key}|${id}`, 'i'));
    const audits = JSON.stringify(await prisma.auditEvent.findMany({ where: { subjectId: her.id, resourceType: 'LOGGING_REMINDER' } }));
    expect(audits).not.toContain(rule.key);
    await rule.retire();
  }, 180_000);

  it('keeps to her day, her time and her channel choices, and stops when she turns it off', async () => {
    const rule = await relationship('choices');
    const her = await account();
    const id = await written(her, rule.key);
    const on = (await turnOn(her, id, '18:00').expect(200)).body;
    await reminders.sendDue(noon());
    // tomorrow is cycle day 10, not one of the days
    await reminders.sendDue(new Date(`${day(today, 1)}T19:00:00Z`));
    expect(await sent(her)).toEqual([]);
    for (const channel of Object.values(NotificationChannel)) {
      await prisma.notificationPreference.create({ data: { userId: her.id, category: NotificationCategory.REMINDERS, channel, enabled: false } });
    }
    await reminders.sendDue(new Date(`${today}T19:00:00Z`));
    expect(await sent(her)).toEqual([]);
    await prisma.notificationPreference.deleteMany({ where: { userId: her.id } });
    await http().delete(`/health/logging-reminders/${on.id}`).set(her.auth).expect(200);
    await reminders.sendDue(new Date(`${today}T19:00:00Z`));
    expect(await sent(her)).toEqual([]);
    // turned on again, the same moment does send: the refusals above were each for their own reason
    await turnOn(her, id, '18:00').expect(200);
    await reminders.sendDue(new Date(`${today}T19:00:00Z`));
    expect(await sent(her)).toHaveLength(1);
    await rule.retire();
  }, 180_000);

  it('is hers alone, and only for a finding that needs particular days', async () => {
    const rule = await relationship('owner');
    const her = await account();
    const other = await account();
    const id = await written(her, rule.key);
    await turnOn(other, id).expect(404);
    await http().put('/health/logging-reminders').send({ findingId: id, timeOfDay: '09:00' }).expect(401);
    for (const body of [{ findingId: id, timeOfDay: '9:00' }, { findingId: id, timeOfDay: '24:00' }, { findingId: id }, { findingId: id, timeOfDay: '09:00', userId: other.id }]) {
      await http().put('/health/logging-reminders').set(her.auth).send(body).expect(400);
    }
    const summary = await compute.compute(her.id, 'pcos-monthly', { findingType: 'pcos-monthly-summary' });
    expect((await turnOn(her, summary.status === 'WRITTEN' ? summary.findingId : '').expect(409)).body.error).toBe('NOTHING_TO_REMIND');
    const on = (await turnOn(her, id).expect(200)).body;
    await http().delete(`/health/logging-reminders/${on.id}`).set(other.auth).expect(404);
    expect((await http().get('/health/logging-reminders').set(other.auth).expect(200)).body).toEqual([]);
    expect(await mine(her)).toHaveLength(1);
    await rule.retire();
  }, 180_000);

  it('sends nothing without consent, and ends itself when the relationship is retired or enough is logged', async () => {
    const withdrawn = await relationship('consent');
    const her = await account();
    await turnOn(her, await written(her, withdrawn.key)).expect(200);
    await http().post(`/consent/${her.consent}/withdraw`).set(her.auth).expect(201);
    await reminders.sendDue(noon());
    expect([await sent(her), (await mine(her)).length]).toEqual([[], 1]);

    const retired = await relationship('retired');
    const second = await account();
    await turnOn(second, await written(second, retired.key)).expect(200);
    await retired.retire();
    await reminders.sendDue(noon());
    expect([await sent(second), await mine(second)]).toEqual([[], []]);

    const enough = await relationship('enough');
    const third = await account();
    await turnOn(third, await written(third, enough.key)).expect(200);
    for (const start of STARTS.slice(0, 6)) for (const offset of [8, 20]) await third.post('/health/measurements', { type: 'WEIGHT', value: 60, unit: 'kg', measuredOn: { value: day(start, offset), precision: 'DAY' } });
    await written(third, enough.key);
    await reminders.sendDue(noon());
    expect([await sent(third), await mine(third)]).toEqual([[], []]);
    await withdrawn.retire();
    await enough.retire();
  }, 240_000);
});
