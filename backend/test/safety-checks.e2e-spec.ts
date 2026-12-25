import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { RuleRegistryService } from '../src/modules/governance/rules/rule-registry.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough } from './helpers/scratch-database.js';

/**
 * M3.4 stage B: the safety check on the write routes. Every rule here is SYNTHETIC test data: not guidance and not
 * clinically meaningful. Each is retired when the file ends; staff and source rows are fixed and reused.
 */
describe('safety check on writes (e2e, M3.4)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const rules: string[] = [];
  const http = () => request(app.getHttpServer());

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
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

  const symptom = (her: { auth: Record<string, string> }, over: Record<string, unknown> = {}) =>
    http().post('/health/symptoms').set(her.auth).send({ name: 'Headache', termCode: 'HEADACHE', severity: 'SEVERE', startedAt: new Date(Date.now() - 3_600_000).toISOString(), ...over });
  const notices = (userId: string) => prisma.safetyNotice.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } });
  const today = () => new Date().toISOString().slice(0, 10);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 120_000);

  afterEach(async () => {
    vi.restoreAllMocks();
    await retireAll();
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('with no approved rule nothing is ever called assessed, and nothing is stored', async () => {
    const her = await account();
    await rule({ level: 'SAME_DAY', subject: 'symptom', terms: ['HEADACHE'] }, 'DRAFT');
    const saved = (await symptom(her).expect(201)).body;
    expect(saved.safety).toEqual({ state: 'NOT_ASSESSED', level: null, matches: [], notAssessed: ['NO_RULE_FOR_THIS'] });
    expect(await notices(her.userId)).toEqual([]);
  });

  it('answers a create, a quick log and a change, and keeps only the matches', async () => {
    const her = await account();
    const key = await rule({ level: 'SAME_DAY', subject: 'symptom', terms: ['HEADACHE'], minSeverity: 'SEVERE' });
    const saved = (await symptom(her).expect(201)).body;
    expect(saved.safety).toMatchObject({ state: 'MATCHED', level: 'SAME_DAY', matches: [{ ruleKey: key, version: 1, guidanceContentKey: 'synthetic-guidance' }] });
    expect(await notices(her.userId)).toEqual([expect.objectContaining({ recordKind: 'SYMPTOM', recordId: saved.id, ruleKey: key, ruleVersion: 1, level: 'SAME_DAY' })]);

    const changed = (await http().patch(`/health/symptoms/${saved.id}`).set(her.auth).send({ severity: 'MILD', expectedRevision: saved.revision }).expect(200)).body;
    expect(changed.safety).toMatchObject({ state: 'NO_RULE_MATCHED', matches: [] });
    const quick = (await http().post('/health/symptoms/quick').set(her.auth).send({ name: 'Headache', termCode: 'HEADACHE', severity: 'SEVERE', startedAt: new Date().toISOString() }).expect(201)).body;
    expect(quick.safety.state).toBe('MATCHED');
    const free = (await symptom(her, { name: 'something unusual', termCode: null }).expect(201)).body;
    expect(free.safety).toMatchObject({ state: 'NOT_ASSESSED', notAssessed: ['FREE_TEXT_ONLY'] });
    expect(await notices(her.userId)).toHaveLength(2);
    // reading a record back says nothing about safety: it is an answer to a write
    expect((await http().get(`/health/symptoms/${saved.id}`).set(her.auth).expect(200)).body).not.toHaveProperty('safety');
  });

  it('keeps a new match made by a change, beside one already kept', async () => {
    const her = await account();
    await rule({ level: 'CONTACT_CLINICIAN', subject: 'symptom', terms: ['HEADACHE'] });
    await rule({ level: 'EMERGENCY_NOW', subject: 'symptom', terms: ['HEADACHE'], minPainScore: 8 });
    const saved = (await symptom(her, { painScore: 2 }).expect(201)).body;
    expect(await notices(her.userId)).toHaveLength(1);
    const changed = (await http().patch(`/health/symptoms/${saved.id}`).set(her.auth).send({ painScore: 9, expectedRevision: saved.revision }).expect(200)).body;
    expect(changed.safety.level).toBe('EMERGENCY_NOW');
    expect(await notices(her.userId)).toHaveLength(2);
  });

  it('answers a replayed write the same way, with one notice', async () => {
    const her = await account();
    await rule({ level: 'EMERGENCY_NOW', subject: 'symptom', terms: ['HEADACHE'] });
    const headers = { ...her.auth, 'Idempotency-Key': randomUUID() };
    const body = { name: 'Headache', termCode: 'HEADACHE', startedAt: new Date(Date.now() - 3_600_000).toISOString() };
    const first = (await http().post('/health/symptoms').set(headers).send(body).expect(201)).body;
    const again = (await http().post('/health/symptoms').set(headers).send(body).expect(201)).body;
    expect([again.id, again.safety]).toEqual([first.id, first.safety]);
    expect(await notices(her.userId)).toHaveLength(1);
  });

  it('checks both blood pressure numbers, glucose, a period and a bleeding day', async () => {
    const her = await account();
    await rule({ level: 'SAME_DAY', subject: 'measurement', type: 'BLOOD_PRESSURE_DIASTOLIC', thresholds: [{ unitCode: 'mm[Hg]', atLeast: 91 }] });
    await rule({ level: 'CONTACT_CLINICIAN', subject: 'measurement', type: 'BLOOD_GLUCOSE', thresholds: [{ unitCode: 'mg/dL', atLeast: 1 }] });
    await rule({ level: 'CONTACT_CLINICIAN', subject: 'bleeding', intensityAtLeast: 'HEAVY' });
    const pressure = (await http().post('/health/measurements/blood-pressure').set(her.auth).send({ systolic: 120, diastolic: 95, unit: 'mmHg', measuredAt: new Date().toISOString() }).expect(201)).body;
    expect(pressure.safety).toMatchObject({ state: 'MATCHED', level: 'SAME_DAY' });
    expect((await notices(her.userId)).map((item) => item.recordId)).toEqual([pressure.diastolic.id]);
    const lower = (await http().patch(`/health/measurements/blood-pressure/${pressure.pairingId}`).set(her.auth).send({ diastolic: 70, expectedRevision: pressure.revision ?? pressure.systolic.revision }));
    expect(lower.status, JSON.stringify(lower.body)).toBe(200);
    expect(lower.body.safety.matches).toEqual([]);

    const glucose = (await http().post('/health/measurements').set(her.auth).send({ type: 'BLOOD_GLUCOSE', value: 100, unit: 'mg/dL', measuredAt: new Date().toISOString() }).expect(201)).body;
    expect(glucose.safety).toMatchObject({ state: 'MATCHED', level: 'CONTACT_CLINICIAN' });
    const weight = (await http().post('/health/measurements').set(her.auth).send({ type: 'WEIGHT', value: 60, unit: 'kg', measuredAt: new Date().toISOString() }).expect(201)).body;
    expect(weight.safety.state).toBe('NOT_ASSESSED');

    const cycle = (await http().post('/health/cycles').set(her.auth).send({ periodStart: today(), bleedingIntensity: 'HEAVY' }).expect(201)).body;
    expect(cycle.safety.state).toBe('MATCHED');
    const day = (await http().post('/health/bleeding-days').set(her.auth).send({ day: today(), intensity: 'LIGHT' }).expect(201)).body;
    expect(day.safety.state).toBe('NO_RULE_MATCHED');
    const heavier = (await http().patch(`/health/bleeding-days/${day.id}`).set(her.auth).send({ intensity: 'HEAVY', expectedRevision: day.revision }).expect(200)).body;
    expect(heavier.safety.state).toBe('MATCHED');
    expect(new Set((await notices(her.userId)).map((item) => item.recordKind))).toEqual(new Set(['MEASUREMENT', 'CYCLE', 'BLEEDING']));
  });

  it('applies a pregnancy rule only to her who has one recorded', async () => {
    const her = await account();
    const other = await account();
    await rule({ level: 'EMERGENCY_NOW', subject: 'symptom', terms: ['HEADACHE'], whilePregnancyRecorded: true });
    await prisma.pregnancy.create({ data: { userId: her.userId, status: 'ONGOING', source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' } });
    expect((await symptom(her).expect(201)).body.safety.state).toBe('MATCHED');
    expect((await symptom(other).expect(201)).body.safety).toMatchObject({ state: 'NOT_ASSESSED' });
  });

  it('saves her record even when the check cannot run, and says so (D5)', async () => {
    const her = await account();
    await rule({ level: 'SAME_DAY', subject: 'symptom', terms: ['HEADACHE'] });
    vi.spyOn(app.get(RuleRegistryService), 'approvedSafetyRules').mockRejectedValue(new Error('unavailable'));
    const saved = (await symptom(her).expect(201)).body;
    expect(saved.safety).toEqual({ state: 'NOT_ASSESSED', level: null, matches: [], notAssessed: ['CHECK_FAILED'] });
    expect(await prisma.symptomEntry.count({ where: { id: saved.id } })).toBe(1);
  });

  it('a retired rule warns no more, and a notice goes with its record', async () => {
    const her = await account();
    await rule({ level: 'SAME_DAY', subject: 'symptom', terms: ['HEADACHE'] });
    const saved = (await symptom(her).expect(201)).body;
    const kept = (await symptom(her).expect(201)).body;
    await http().delete(`/health/symptoms/${saved.id}`).set(her.auth).expect(200);
    expect((await notices(her.userId)).map((item) => item.recordId)).toEqual([kept.id]);
    await retireAll();
    expect((await symptom(her).expect(201)).body.safety.state).toBe('NOT_ASSESSED');
    await prisma.user.delete({ where: { id: her.userId } });
    expect(await notices(her.userId)).toEqual([]);
  });

  it('the migration keeps its rules and rolls back only while there is no notice', async () => {
    const db = await createScratchDatabase('femme_m34b_migration');
    try {
      expect(migrateDeploy(db.url).ok).toBe(true);
      await db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@synthetic.test','x','ACTIVE',NOW())`);
      const insert = (kind: string, level: string) =>
        db.exec(`INSERT INTO "SafetyNotice" ("id","userId","recordKind","recordId","ruleKey","ruleVersion","level") VALUES ('n-${kind}-${level}','u1','${kind}','r1','synthetic',1,'${level}')`);
      await expect(insert('MOOD', 'SAME_DAY')).rejects.toThrow(/SafetyNotice_kind/);
      await expect(insert('SYMPTOM', 'LOW')).rejects.toThrow(/SafetyNotice_level/);
      await insert('SYMPTOM', 'SAME_DAY');
      await expect(rollbackThrough(db, '20261213000000_safety_notices')).rejects.toThrow(/notices exist/);
      await db.exec('ROLLBACK');
      await db.exec('DELETE FROM "SafetyNotice"');
      await rollbackThrough(db, '20261213000000_safety_notices');
      const again = migrateDeploy(db.url);
      expect(again.ok, again.output).toBe(true);
    } finally {
      await db.drop();
    }
  }, 240_000);
});
