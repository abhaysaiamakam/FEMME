import { randomUUID } from 'node:crypto';

import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplication } from '@nestjs/common';
import type { Queue } from 'bullmq';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AccessControlService } from '../src/modules/access-control/access-control.service.js';
import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import { CONSENT_PURPOSES } from '../src/modules/consent/consent-purposes.js';
import { AnalysisRecalculationProcessor } from '../src/modules/findings/analysis-recalculation.processor.js';
import { AnalysisRegistry } from '../src/modules/findings/analysis-registry.js';
import { EVIDENCE_DECLARATIONS } from '../src/modules/findings/evidence/declarations.js';
import { countsOf } from '../src/modules/findings/evidence/types.js';
import { ANALYSIS_RECALCULATION_QUEUE, DISCOVERY_ANALYSIS_KEY, RELATIONSHIP_ANALYSIS_KEY } from '../src/modules/findings/findings.constants.js';
import { RecalculationService } from '../src/modules/findings/recalculation.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { FERTILITY_ANALYSIS_KEY } from '../src/modules/reproductive-analysis/fertility-estimate.analysis.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { computingNow } from './helpers/computing-now.js';
import { createTestApp } from './helpers/create-test-app.js';
import { expectDbError } from './helpers/db-error.js';
import { createScratchDatabase, migrateDeploy, readRollbackScript, rollbackThrough, type ScratchDatabase } from './helpers/scratch-database.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/** M11.4 stage E: E5 to E9 of Amendment 1, and N1, T1, T2, R1, P1, P3 and X1 of the plan over real findings. */
describe('Evidence protection, reproducibility and adversarial requests (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let compute: ReturnType<typeof computingNow>;
  let staff: TestStaff;
  const users: string[] = [];
  const policies: string[] = [];
  const http = () => request(app.getHttpServer());
  const NINE = ['finding', 'supportingRecords', 'method', 'relevantDates', 'dataQuality', 'missingInformation', 'limitations', 'uncertainty', 'provenance'];
  const patient = WORKFLOW_PROVENANCE.patientStructuredEntry;
  const PCOS = { findingType: 'pcos-monthly-summary' };

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { ...created, id: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  type Her = Awaited<ReturnType<typeof account>>;
  const day = (index: number) => new Date(Date.now() - index * 86_400_000).toISOString().slice(0, 10);
  const cycle = (her: Her, start: string) => prisma.cycleRecord.create({ data: { userId: her.id, periodStart: new Date(start), ...patient } });
  const written = async (her: Her, key = 'pcos-monthly', slot: { findingType: string } = PCOS) => {
    const outcome = await compute.compute(her.id, key, slot);
    if (outcome.status !== 'WRITTEN') throw new Error(`${key}: ${outcome.status}`);
    return outcome.findingId;
  };
  /** Everything the eight analyses read, and both permissions two of them need. */
  const everything = async (her: Her) => {
    for (const key of ['CYCLE_PREDICTION', 'CYCLE_INSIGHTS'] as const) {
      const purpose = CONSENT_PURPOSES[key];
      const policy = await prisma.consentPolicy.create({ data: { type: purpose.consentType, purposeKey: purpose.key, version: `e2e-${randomUUID()}`, title: 'Synthetic', summary: 'Test only.', policyText: 'Test only.', status: 'ACTIVE', effectiveAt: new Date(Date.now() - 1000) } });
      policies.push(policy.id);
      await http().post('/consent/grant').set(her.auth).send({ policyId: policy.id, accepted: true }).expect(201);
    }
    for (let index = 9; index >= 1; index -= 1) await cycle(her, day(index * 28 + (index % 3)));
    for (const [name, at] of [['Headache', 3], ['Acne', 5], ['Cramps', 29], ['Fatigue', 31], ['Hot flushes', 12], ['Pelvic pain', 58]] as const) {
      await http().post('/health/symptoms').set(her.auth).send({ name, startedOn: { value: day(at), precision: 'DAY' } }).expect(201);
    }
    await http().post('/health/measurements').set(her.auth).send({ type: 'WEIGHT', value: 60, unit: 'kg', measuredOn: { value: day(10), precision: 'DAY' } }).expect(201);
  };
  const production = () => app.get(AnalysisRegistry).all().filter((definition) => definition.key !== RELATIONSHIP_ANALYSIS_KEY && definition.key !== DISCOVERY_ANALYSIS_KEY && !definition.key.startsWith('synthetic'));

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    compute = computingNow(app);
    await app.get(AnalysisRecalculationProcessor).worker.pause();
    staff = await createStaff(app, prisma, [StaffRole.ADMIN], 'evd-admin');
  }, 180_000);

  afterAll(async () => {
    void app.get(AnalysisRecalculationProcessor).worker.resume();
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.consentPolicy.deleteMany({ where: { id: { in: policies } } });
    await removeTestStaff(prisma);
    await app.close();
  });

  it('has a method, limits, a minimum and contributors for every analysis there is (N1)', () => {
    const keys = [...app.get(AnalysisRegistry).all().map((definition) => definition.key), FERTILITY_ANALYSIS_KEY];
    for (const key of keys) {
      const declaration = EVIDENCE_DECLARATIONS[key];
      expect(declaration, key).toBeDefined();
      expect([declaration.howCalculated.length > 0, declaration.doesNotShow.length > 0, declaration.needs.minimum > 0, typeof declaration.contributors], key).toEqual([true, true, true, 'function']);
    }
  });

  it('answers all nine elements, re-adds, runs again the same and concludes nothing, for all eight analyses (N1, T1, T2, R1)', async () => {
    const her = await account();
    await everything(her);
    expect(production().map((definition) => definition.key)).toHaveLength(8);
    for (const definition of production()) {
      for (const findingType of definition.findingTypes) {
        const label = `${definition.key} ${findingType}`;
        const first = await written(her, definition.key, { findingType });
        const second = await written(her, definition.key, { findingType });
        const [a, b] = await Promise.all([first, second].map((id) => prisma.finding.findUniqueOrThrow({ where: { id } })));
        expect([b.inputHash, b.outcome, b.result], label).toEqual([a.inputHash, a.outcome, a.result]);
        const answer = (await http().get(`/health/findings/${second}/evidence`).set(her.auth).expect(200)).body;
        for (const element of NINE) expect(answer, `${label} ${element}`).toHaveProperty(element);
        expect(answer.supportingRecords.state, label).toBe('RECORDED');
        expect(answer.method.howCalculated.length, label).toBeGreaterThan(0);
        const declared = EVIDENCE_DECLARATIONS[definition.key].countsIn({ outcome: b.outcome, result: b.result, dataQuality: b.dataQuality } as never, findingType);
        expect(answer.supportingRecords.counts, label).toEqual(declared);
        expect(countsOf(answer.supportingRecords.records.map((record: { role: 'COUNTED'; count: string; unit: number }) => record)), label).toEqual(declared);
        const said = JSON.stringify([answer.finding.result, answer.method.howCalculated, answer.missingInformation, answer.limitations]);
        expect(said, label).not.toMatch(/\bcaus(es|ed|ing)\b|improv|worsen|getting worse|increasing|decreasing|you have been diagnosed/i);
      }
    }
  }, 180_000);

  it('pages a long finding without losing or repeating a record, with the same totals on each page', async () => {
    const her = await account();
    await prisma.symptomEntry.createMany({
      data: Array.from({ length: 1200 }, (_, index) => ({ userId: her.id, name: 'Acne', termVocabulary: 'symptom', termCode: 'ACNE', termDisplay: 'Acne', termVersion: 1, termMapping: 'MAPPED' as const, startedOn: new Date(day(index % 80)), startedPrecision: 'DAY' as const, ...patient })),
    });
    const id = await written(her);
    const seen: string[] = [];
    let after: string | null = null;
    let total = 0;
    let counts: unknown;
    let pages = 0;
    do {
      const body: { supportingRecords: { total: number; counts: unknown; nextAfter: string | null; records: Array<{ recordId: string }> } } = (await http().get(`/health/findings/${id}/evidence`).query(after ? { after } : {}).set(her.auth).expect(200)).body;
      total ||= body.supportingRecords.total;
      counts ??= body.supportingRecords.counts;
      expect([body.supportingRecords.total, body.supportingRecords.counts]).toEqual([total, counts]);
      seen.push(...body.supportingRecords.records.map((record) => record.recordId));
      after = body.supportingRecords.nextAfter;
      pages += 1;
    } while (after);
    expect([pages > 2, seen.length, new Set(seen).size]).toEqual([true, total, total]);
  }, 120_000);

  it('has evidence the database will not change, extend, misattribute or truncate (H1, E5, E6, E8)', async () => {
    const her = await account();
    const other = await account();
    await cycle(her, '2026-01-01');
    const old = await written(her);
    await cycle(her, '2026-02-01');
    const id = await written(her);
    const count = () => Promise.all([prisma.findingEvidence.count({ where: { userId: her.id } }), prisma.findingEvidenceSet.count({ where: { userId: her.id } })]);
    const before = await count();
    await expectDbError(prisma.$executeRawUnsafe(`UPDATE "FindingEvidenceSet" SET "declaredRows" = 99 WHERE "findingId" = '${id}'`), /never changes/);
    await expectDbError(prisma.$executeRawUnsafe(`DELETE FROM "FindingEvidenceSet" WHERE "findingId" = '${id}'`), /only with the finding/);
    const add = (finding: string, owner: string) => prisma.$executeRawUnsafe(`INSERT INTO "FindingEvidence" ("id","findingId","userId","recordTable","recordId","role","reason") VALUES ('${randomUUID()}','${finding}','${owner}','CycleRecord','x','LEFT_OUT','X')`);
    await expectDbError(add(old, her.id), /only while the finding is created/);
    await expectDbError(add(id, other.id), /its finding's owner/);
    await expectDbError(prisma.$executeRawUnsafe(`INSERT INTO "FindingEvidenceSet" ("id","findingId","userId","evaluationDate","declaredRows") VALUES ('${randomUUID()}','${id}','${other.id}','2026-03-10',0)`), /its finding's owner/);
    // by name, and reached by cascade from the table they hang on
    for (const sql of ['TRUNCATE "FindingEvidence"', 'TRUNCATE "FindingEvidenceSet"', 'TRUNCATE "Finding" CASCADE']) {
      await expectDbError(prisma.$executeRawUnsafe(sql), /only with the finding/);
    }
    expect(await count()).toEqual(before);
  }, 60_000);

  it('queues identifiers only about findings (E9)', async () => {
    const her = await account();
    await cycle(her, '2026-01-01');
    const id = await written(her);
    await cycle(her, '2026-02-01');
    const events = await prisma.$queryRaw<Array<{ type: string; payload: Record<string, unknown> }>>`SELECT "type", "payload" FROM "OutboxEvent" WHERE "payload"->>'findingId' = ${id} OR "payload"->>'userId' = ${her.id}`;
    expect(events.length).toBeGreaterThan(0);
    for (const event of events) expect(Object.keys(event.payload).filter((key) => !['findingId', 'userId', 'analysisKey', 'generation'].includes(key)), event.type).toEqual([]);
    const jobs = await app.get<Queue>(getQueueToken(ANALYSIS_RECALCULATION_QUEUE)).getJobs(['waiting', 'delayed', 'completed', 'failed'], 0, 500);
    for (const job of jobs) expect(Object.keys(job.data as object).filter((key) => !['findingId', 'userId', 'analysisKey', 'generation'].includes(key)), job.name).toEqual([]);
  }, 60_000);

  it('gives staff nothing, and writes no identifier, value or choice of hers to the logs (P1, P3)', async () => {
    const her = await account();
    const record = await cycle(her, '2026-01-01');
    await http().post('/health/symptoms').set(her.auth).send({ name: 'Headache', startedOn: { value: '2026-01-07', precision: 'DAY' } }).expect(201);
    const id = await written(her);
    const query = { metric: 'symptom-days', symptom: 'headache', from: '2026-01-03', to: '2026-01-29' };
    for (const path of [`/health/findings/${id}/evidence`, '/health/analytics/series', '/health/analytics/comparison']) {
      await http().get(path).set(staffBearer(staff.token)).expect(401);
    }
    const output: string[] = [];
    const spies = [process.stdout, process.stderr].map((stream) => vi.spyOn(stream, 'write').mockImplementation(((chunk: unknown) => (output.push(String(chunk)), true)) as never));
    try {
      await http().get('/health/analytics/series').query(query).set(her.auth).expect(200);
      await http().get('/health/analytics/series').query({ ...query, symptom: 'nonsense' }).set(her.auth).expect(400);
      await http().get(`/health/findings/${id}/evidence`).set(her.auth).expect(200);
      await http().delete(`/health/findings/${id}`).set(her.auth).send({ confirm: 'DELETE', password: her.password }).expect(200);
      await new Promise((resolve) => setTimeout(resolve, 200));
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
    const logged = output.join('');
    for (const secret of [record.id, her.password, 'HEADACHE', 'symptom=headache', '2026-01-03']) expect(logged).not.toContain(secret);
    const audits = JSON.stringify(await prisma.auditEvent.findMany({ where: { subjectId: her.id } }));
    for (const secret of [record.id, her.password, 'HEADACHE', '2026-01-03']) expect(audits).not.toContain(secret);
  }, 60_000);

  it('shows no evidence when the access decision refuses (P1)', async () => {
    const her = await account();
    await cycle(her, '2026-01-01');
    const id = await written(her);
    const decided = vi.spyOn(app.get(AccessControlService), 'authorize').mockResolvedValue({ authorized: false, reason: 'DATA_USE_NOT_PERMITTED' as never });
    await http().get(`/health/findings/${id}/evidence`).set(her.auth).expect(403);
    expect(decided.mock.calls.at(-1)![1]).toMatchObject({ actorId: her.id, ownerId: her.id, resourceType: 'FINDING', resourceId: id, action: 'READ', requiredScope: 'INTELLIGENCE_INSIGHTS', purpose: 'PERSONAL_HEALTH_MANAGEMENT' });
    decided.mockRestore();
  });

  it('answers hostile requests without a server error, another account\'s data or a partial finding (X1)', async () => {
    const her = await account();
    const other = await account();
    await cycle(her, '2026-01-01');
    const id = await written(her);
    const ids = ['x'.repeat(3000), "'%20OR%201=1--", '%00', 'a%00b', '..%2F..%2Fetc', '%F0%9F%92%A5', '{id}', 'constructor', '__proto__'];
    const calls: Array<() => request.Test> = [];
    for (const bad of ids) {
      calls.push(() => http().get(`/health/findings/${bad}/evidence`).set(her.auth), () => http().delete(`/health/findings/${bad}`).set(her.auth).send({ confirm: 'DELETE', password: her.password }));
    }
    for (const after of ['x'.repeat(3000), '\u0000', "' OR 1=1", '']) calls.push(() => http().get(`/health/findings/${id}/evidence`).query({ after }).set(her.auth));
    calls.push(() => http().get(`/health/findings/${id}/evidence?after=a&after=b`).set(her.auth));
    for (const body of [{ confirm: {} }, { confirm: ['DELETE'] }, { confirm: 'D'.repeat(100_000) }, { confirm: 'DELETE', password: 'p'.repeat(100_000) }, { confirm: 'DELETE', password: { $ne: null } }, { confirm: 'DELETE', password: her.password, userId: other.id }, {}]) {
      calls.push(() => http().delete(`/health/findings/${id}`).set(her.auth).send(body));
    }
    calls.push(() => http().delete(`/health/findings/${id}`).set(her.auth).set('Content-Type', 'application/json').send('{"confirm":'));
    calls.push(() => http().delete(`/health/findings/${id}`).set(her.auth).send({ confirm: 'DELETE', password: her.password, padding: 'x'.repeat(3_000_000) }));
    for (const query of ['metric=cycle-length&from[]=2026-01-01&to=2026-02-01', 'metric=cycle-length&metric=period-length&from=2026-01-01&to=2026-02-01', 'metric=cycle-length&from=2026-01-01%00&to=2026-02-01', 'metric=cycle-length&from=0000-00-00&to=9999-99-99', `metric=symptom-days&symptom=${'a'.repeat(5000)}&from=2026-01-01&to=2026-02-01`]) {
      calls.push(() => http().get(`/health/analytics/series?${query}`).set(her.auth));
    }
    for (const [index, call] of calls.entries()) {
      const response = await call();
      expect(response.status, `request ${index}`).toBeLessThan(500);
    }
    // a malformed identifier names nothing: deleting answers it exactly as reading does
    for (const bad of ids) {
      const read = (await http().get(`/health/findings/${bad}/evidence`).set(her.auth)).status;
      expect([400, 404], `read ${bad.slice(0, 20)}`).toContain(read);
      expect((await http().delete(`/health/findings/${bad}`).set(her.auth).send({ confirm: 'DELETE', password: her.password })).status, `delete ${bad.slice(0, 20)}`).toBe(read);
    }
    // none of that removed or changed anything
    expect((await prisma.finding.findMany({ where: { userId: her.id }, select: { id: true } })).map((row) => row.id)).toEqual([id]);
    // another account's identifier answers as one that does not exist
    await http().get(`/health/findings/${id}/evidence`).set(other.auth).expect(404);

    // the same stale finding recalculated many times at once
    await http().post('/health/symptoms').set(her.auth).send({ name: 'Acne', startedOn: { value: '2026-01-07', precision: 'DAY' } }).expect(201);
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => app.get(RecalculationService).recalculate(id)));
    expect(results.filter((result) => result.status === 'fulfilled').length).toBeGreaterThan(0);
    const rows = await prisma.finding.findMany({ where: { userId: her.id } });
    expect(rows.filter((row) => row.status === 'CURRENT')).toHaveLength(1);
    for (const row of rows) {
      const set = await prisma.findingEvidenceSet.findUniqueOrThrow({ where: { findingId: row.id } });
      expect(await prisma.findingEvidence.count({ where: { findingId: row.id } })).toBe(set.declaredRows);
    }
  }, 120_000);

  describe('rollback of this milestone (E7)', () => {
    let db: ScratchDatabase;
    const FIRST = '20261214080000_finding_evidence';
    const MIGRATIONS = [FIRST, '20261214090000_finding_deletion', '20261214100000_finding_evidence_truncate'];
    /** On a connection of its own: a refused script leaves its transaction aborted. */
    const run = async (migration: string) => {
      const client = new pg.Client({ connectionString: db.url });
      await client.connect();
      try {
        await client.query(await readRollbackScript(migration));
      } finally {
        await client.end();
      }
    };
    const tables = async () => (await db.query<{ t: string }>(`SELECT table_name AS t FROM information_schema.tables WHERE table_name LIKE 'Finding%' ORDER BY 1`)).map((row) => row.t);
    const rows = () => db.query(`SELECT (SELECT count(*) FROM "FindingEvidence")::int AS e, (SELECT count(*) FROM "FindingEvidenceSet")::int AS s, (SELECT count(*) FROM "FindingDeletionGeneration")::int AS g`);

    beforeAll(async () => {
      db = await createScratchDatabase('femme_m114_rollback');
      expect(migrateDeploy(db.url).ok).toBe(true);
      await db.exec(`
        BEGIN;
        INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@legacy.test','x','ACTIVE',NOW());
        INSERT INTO "Finding" ("id","userId","analysisKey","analysisVersion","findingType","subjectKey","contentClass","outcome","insufficientReasons","result","dataQuality","missingInformation","limitations","uncertainty","inputHash","declaredInputs","declaredPins","consentPurpose")
          VALUES ('f1','u1','synthetic',1,'t','','VALIDATED_CALCULATION','RESULT','{}','{}','{}','{}','{x}','{}',repeat('a',64),1,0,'CYCLE_PREDICTION');
        INSERT INTO "FindingInput" ("id","findingId","userId","recordTable","wholeTable","observedFingerprint") VALUES ('i1','f1','u1','CycleRecord',true,"femme_finding_table_fingerprint"('u1','CycleRecord'));
        INSERT INTO "FindingEvidenceSet" ("id","findingId","userId","evaluationDate","declaredRows") VALUES ('es1','f1','u1','2026-03-10',1);
        INSERT INTO "FindingEvidence" ("id","findingId","userId","recordTable","recordId","role","reason") VALUES ('ev1','f1','u1','CycleRecord','x','LEFT_OUT','X');
        INSERT INTO "FindingDeletionGeneration" ("id","userId","analysisKey","generation","updatedAt") VALUES ('g1','u1','synthetic',1,NOW());
        COMMIT;
      `);
    }, 240_000);

    afterAll(async () => {
      await db?.drop();
    });

    it('is refused by each while what it protects exists, and works once that is gone', async () => {
      const before = [await tables(), await rows()];
      for (const migration of MIGRATIONS) await expect(run(migration), migration).rejects.toThrow(/Rollback refused/);
      expect([await tables(), await rows()]).toEqual(before);
      // her account goes, and with it every row the three of them guard
      await db.exec(`DELETE FROM "User" WHERE "id" = 'u1'`);
      expect(await rows()).toEqual([{ e: 0, s: 0, g: 0 }]);
      await rollbackThrough(db, FIRST);
      expect(await tables()).not.toContain('FindingEvidence');
      expect(await tables()).not.toContain('FindingDeletionGeneration');
      expect(migrateDeploy(db.url).ok).toBe(true);
      expect(await tables()).toEqual(expect.arrayContaining(['FindingDeletionGeneration', 'FindingEvidence', 'FindingEvidenceSet']));
    }, 240_000);
  });
});
