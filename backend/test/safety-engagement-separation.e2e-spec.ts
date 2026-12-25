import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * M8.4 stage B (PRO-011, D3, D5): however she has set her reminders, check-ins, notifications and personalisation, a safety warning that applies to what
 * she just recorded is still in the same answer. Every rule here is SYNTHETIC test data (not guidance, not clinically meaningful) and is retired when
 * each test ends. Nothing here changes how the safety check works.
 */
describe('safety is independent of every engagement control (e2e, M8.4)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const rules: string[] = [];
  const http = () => request(app.getHttpServer());
  const account = async (timeZone = 'UTC') => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    await prisma.userPreferences.upsert({ where: { userId: created.userId }, create: { userId: created.userId, timeZone, language: 'en' }, update: { timeZone } });
    return { userId: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };

  const rule = async (parameters: Record<string, unknown>, status: 'APPROVED' | 'DRAFT' = 'APPROVED') => {
    const tag = randomUUID().replace(/-/g, '').slice(0, 12);
    const key = `m34-synthetic-${tag}`;
    await prisma.$executeRawUnsafe(`INSERT INTO "StaffAccount" ("id","email","displayName","status","updatedAt") VALUES ('m34-author','m34-author@safety.test','Synthetic','ACTIVE',NOW()),('m34-reviewer','m34-reviewer@safety.test','Synthetic','ACTIVE',NOW()) ON CONFLICT DO NOTHING`);
    await prisma.$executeRawUnsafe(`INSERT INTO "EvidenceSource" ("id","type","title","publisher","publicationYear","createdById","updatedAt","reliability","relevance","applicability","assessedById","assessedAt","nextAssessmentDue")
      VALUES ('m34-src','CLINICAL_GUIDELINE','Synthetic source','Synthetic publisher',2024,'m34-reviewer',NOW(),'HIGH','MODERATE','Synthetic applicability','m34-reviewer',NOW(),CURRENT_DATE + 365) ON CONFLICT DO NOTHING`);
    await prisma.$executeRawUnsafe(`INSERT INTO "RuleDefinition" ("id","key","kind","createdById") VALUES ('def-${tag}','${key}','SAFETY_RULE','m34-author')`);
    const json = JSON.stringify({ format: 'safety-rule/1', guidanceContentKey: 'synthetic-guidance', ...parameters }).replace(/'/g, "''");
    await prisma.$executeRawUnsafe(`INSERT INTO "RuleVersion" ("id","ruleDefinitionId","number","healthDomains","analyticalPurpose","requiredInputs","method","rationale","limitations","parameters","authorId","updatedAt")
      VALUES ('ver-${tag}','def-${tag}',1,ARRAY['synthetic-domain']::text[],'Synthetic purpose',ARRAY['synthetic.input']::text[],'Synthetic method','Synthetic rationale','Synthetic limitations','${json}'::jsonb,'m34-author',NOW())`);
    await prisma.$executeRawUnsafe(`INSERT INTO "RuleVersionEvidence" ("ruleVersionId","evidenceSourceId") VALUES ('ver-${tag}','m34-src')`);
    if (status === 'APPROVED') {
      await prisma.$executeRawUnsafe(`UPDATE "RuleVersion" SET "status"='IN_REVIEW' WHERE "id"='ver-${tag}'`);
      await prisma.$executeRawUnsafe(`UPDATE "RuleVersion" SET "status"='APPROVED',"reviewerId"='m34-reviewer',"approvedAt"=NOW(),"effectiveFrom"=NOW(),"lastReviewedOn"=CURRENT_DATE,"nextReviewDueOn"=CURRENT_DATE + 180 WHERE "id"='ver-${tag}'`);
      rules.push(`ver-${tag}`);
    }
    return key;
  };
  const retireAll = async () => {
    for (const id of rules.splice(0)) await prisma.$executeRawUnsafe(`UPDATE "RuleVersion" SET "status"='RETIRED',"retiredAt"=NOW(),"retiredReason"='Synthetic retirement' WHERE "id"='${id}'`);
  };

  const today = () => new Date().toISOString().slice(0, 10);
  type Her = Awaited<ReturnType<typeof account>>;

  /** Every control FEMME has for what it says on its own initiative, turned as far against her as it will go. */
  const turnEverythingOff = async (her: Her) => {
    const put = (path: string, body: object) => http().put(path).set(her.auth).send(body).expect(200);
    for (const category of ['REMINDERS', 'HEALTH_INSIGHTS']) await put(`/notifications/categories/${category}`, { paused: true });
    await put('/notifications/settings', { quietHours: { enabled: true, start: '00:00', end: '23:59' }, dailyLimit: 1 });
    await put('/check-in-schedules/preferences', { inactivityPrompts: false, labFollowUpEnabled: false, labFollowUpDays: 5 });
    await http().post('/check-in-schedules/pause-all').set(her.auth).send({}).expect(200);
    await put('/health/medication-reminders/preferences', { pausedAll: true, detailedEmail: false, emailInQuietHours: false });
    await put('/personalisation/preferences/proactive.master', { value: 'OFF' });
    await put('/personalisation/preferences/proactive.discreet', { value: 'ON' });
    await put('/notifications/categories/REMINDERS', { paused: true, snoozedUntil: new Date(Date.now() + 30 * 86_400_000).toISOString() });
  };
  const deliveries = (userId: string) => prisma.notification.count({ where: { userId } });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 120_000);
  afterEach(retireAll);
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  const KINDS: Array<{ name: string; rule: Record<string, unknown>; save: (her: Her) => request.Test; expected: string }> = [
    { name: 'a symptom', rule: { level: 'SAME_DAY', subject: 'symptom', terms: ['HEADACHE'] }, expected: 'SAME_DAY',
      save: (her) => http().post('/health/symptoms').set(her.auth).send({ name: 'Headache', termCode: 'HEADACHE', severity: 'SEVERE', startedAt: new Date(Date.now() - 3_600_000).toISOString() }) },
    { name: 'a blood glucose', rule: { level: 'CONTACT_CLINICIAN', subject: 'measurement', type: 'BLOOD_GLUCOSE', thresholds: [{ unitCode: 'mg/dL', atLeast: 1 }] }, expected: 'CONTACT_CLINICIAN',
      save: (her) => http().post('/health/measurements').set(her.auth).send({ type: 'BLOOD_GLUCOSE', value: 100, unit: 'mg/dL', measuredAt: new Date().toISOString() }) },
    { name: 'a heavy period', rule: { level: 'CONTACT_CLINICIAN', subject: 'bleeding', intensityAtLeast: 'HEAVY' }, expected: 'CONTACT_CLINICIAN',
      save: (her) => http().post('/health/cycles').set(her.auth).send({ periodStart: today(), bleedingIntensity: 'HEAVY' }) },
    { name: 'a low mood check-in', rule: { level: 'SAME_DAY', subject: 'checkin', checkInKind: 'MOOD', ratingAtMost: 2 }, expected: 'SAME_DAY',
      save: (her) => http().post('/health/check-ins').set(her.auth).send({ kind: 'MOOD', rating: 1, occurredAt: new Date(Date.now() - 60_000).toISOString() }) },
  ];

  for (const zone of ['UTC', 'Asia/Kolkata', 'America/Los_Angeles', 'Pacific/Auckland']) {
    for (const kind of KINDS) {
      it(`${kind.name} that matches an approved rule still brings its warning, in her zone ${zone}, with every engagement control turned against her`, async () => {
        const her = await account(zone);
        await rule({ ...kind.rule, guidanceContentKey: 'synthetic-guidance' });
        const before = (await kind.save(her).expect(201)).body.safety;
        await turnEverythingOff(her);
        const after = (await kind.save(her).expect(201)).body.safety;
        expect(before).toMatchObject({ state: 'MATCHED', level: kind.expected });
        expect(after).toEqual({ ...before, matches: after.matches });
        expect(after.matches.map((match: { ruleKey: string }) => match.ruleKey)).toEqual(before.matches.map((match: { ruleKey: string }) => match.ruleKey));
        expect(await prisma.safetyNotice.count({ where: { userId: her.userId } })).toBe(2);
      });
    }
  }

  it('writes no notification and no delivery for a warning, and counts toward no daily limit', async () => {
    const her = await account();
    await rule({ level: 'EMERGENCY_NOW', subject: 'symptom', terms: ['HEADACHE'], guidanceContentKey: 'synthetic-guidance' });
    const first = (await KINDS[0]!.save(her).expect(201)).body.safety;
    expect(first.state).toBe('MATCHED');
    expect(await deliveries(her.userId)).toBe(0);
    expect(await prisma.notificationDelivery.count({ where: { notification: { userId: her.userId } } })).toBe(0);
    await http().put('/notifications/settings').set(her.auth).send({ dailyLimit: 1 }).expect(200);
    for (let i = 0; i < 3; i += 1) expect((await KINDS[0]!.save(her).expect(201)).body.safety.state).toBe('MATCHED');
    expect(await deliveries(her.userId)).toBe(0);
  });

  it('does not turn a warning into a notification when she has everything switched on either', async () => {
    const her = await account();
    await rule({ level: 'SAME_DAY', subject: 'symptom', terms: ['HEADACHE'], guidanceContentKey: 'synthetic-guidance' });
    await http().put('/personalisation/preferences/proactive.master').set(her.auth).send({ value: 'ON' }).expect(200);
    expect((await KINDS[0]!.save(her).expect(201)).body.safety.state).toBe('MATCHED');
    expect(await deliveries(her.userId)).toBe(0);
  });

  it('is unchanged for the next record too: turning controls back on makes no difference to the warning', async () => {
    const her = await account();
    await rule({ level: 'SAME_DAY', subject: 'symptom', terms: ['HEADACHE'], guidanceContentKey: 'synthetic-guidance' });
    await turnEverythingOff(her);
    const off = (await KINDS[0]!.save(her).expect(201)).body.safety;
    await http().put('/notifications/categories/REMINDERS').set(her.auth).send({ paused: false, snoozedUntil: null }).expect(200);
    await http().put('/notifications/categories/HEALTH_INSIGHTS').set(her.auth).send({ paused: false }).expect(200);
    await http().put('/personalisation/preferences/proactive.master').set(her.auth).send({ value: 'ON' }).expect(200);
    const on = (await KINDS[0]!.save(her).expect(201)).body.safety;
    expect({ state: on.state, level: on.level }).toEqual({ state: off.state, level: off.level });
  });
});
