import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentPolicyStatus, ConsentType } from '../src/generated/prisma/client.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { codeLabTest } from '../src/modules/laboratory-results/lab-test-coding.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createTextPdf } from './helpers/lab-report-pdf.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough } from './helpers/scratch-database.js';

/** M5.5 stage A: the laboratory vocabulary's reading of each confirmed result, and her own choice. Synthetic data. */
describe('laboratory tests: coding (e2e, M5.5 stage A)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let policyId: string;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const her = { userId: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
    await http().post('/consent/grant').set(her.auth).send({ policyId, accepted: true }).expect(201);
    return her;
  };
  type Her = Awaited<ReturnType<typeof account>>;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    policyId = (
      await prisma.consentPolicy.create({
        data: { type: ConsentType.DOCUMENT_PROCESSING, purposeKey: 'DOCUMENT_REVIEW', version: `e2e-${randomUUID()}`, title: 'Synthetic', summary: 'Test only.', policyText: 'Test only.', status: ConsentPolicyStatus.ACTIVE, effectiveAt: new Date(Date.now() - 1000) },
      })
    ).id;
  }, 120_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.consentPolicy.deleteMany({ where: { id: policyId } });
    await app.close();
  });

  /** A result with a printed name, made directly (the document route is tested in the first case). */
  const result = (her: Her, testName: string, coded = true) =>
    prisma.laboratoryResult.create({ data: { userId: her.userId, testName, value: '1.5', ...WORKFLOW_PROVENANCE.patientStructuredEntry, ...(coded ? codeLabTest(testName) : {}) } });
  const read = async (her: Her, id: string) => (await http().get(`/health/laboratory-results/${id}`).set(her.auth).expect(200)).body;
  const choose = (her: Her, id: string, code: string | null, expectedRevision?: number) => http().put(`/health/laboratory-results/${id}/test`).set(her.auth).send({ code, ...(expectedRevision ? { expectedRevision } : {}) });

  it('reads the names of values she confirms from a document, exactly, and keeps the printed name', async () => {
    const her = await account();
    const id = (await http().post('/health/documents').set(her.auth).field('type', 'LAB_REPORT').attach('file', createTextPdf(['LABORATORY REPORT', 'Reference Range', 'Hemoglobin 13.5 g/dL 12.0 - 16.0', 'Ferritin 18 ng/mL 15 - 150', randomUUID()]), { filename: 'a.pdf', contentType: 'application/pdf' }).expect(201)).body.id as string;
    await http().post(`/health/documents/${id}/process`).set(her.auth).expect(202);
    for (let i = 0; i < 600 && (await prisma.medicalDocument.findUniqueOrThrow({ where: { id } })).status !== 'AWAITING_REVIEW'; i += 1) await new Promise((resolve) => setTimeout(resolve, 100));
    const { observations } = (await http().get(`/health/documents/${id}/observations`).set(her.auth).expect(200)).body as { observations: Array<{ id: string }> };
    for (const observation of observations) await http().post(`/health/documents/${id}/observations/${observation.id}/review`).set(her.auth).send({ action: 'CONFIRMED' }).expect((r) => expect(r.status).toBeLessThan(300));
    const rows = await prisma.laboratoryResult.findMany({ where: { userId: her.userId, testName: { in: ['Ferritin', 'Hemoglobin'] } }, orderBy: { testName: 'asc' } });
    expect(rows.map((row) => [row.testName, row.testCode, row.testLoinc, row.testMapping])).toEqual([
      ['Ferritin', 'FERRITIN', '2276-4', 'EXACT'],
      ['Hemoglobin', 'HAEMOGLOBIN', '718-7', 'EXACT'],
    ]);
    const shown = await read(her, rows[1].id);
    expect(shown).toMatchObject({ testName: 'Hemoglobin', testCode: 'HAEMOGLOBIN', testDisplay: 'Haemoglobin', testVocabulary: 'laboratory-test', testVersion: 1, testMapping: 'EXACT', testCandidates: [] });
  });

  it('leaves a name that says too little unmapped, says why, and offers the tests it could be', async () => {
    const her = await account();
    const row = await result(her, 'T3');
    expect(await read(her, row.id)).toMatchObject({
      testCode: null,
      testMapping: 'UNMAPPED',
      testMappingReason: 'FREE_OR_TOTAL_NOT_STATED',
      testCandidates: [{ code: 'T3_FREE', display: 'Free T3 (free triiodothyronine)' }, { code: 'T3_TOTAL', display: 'Total T3 (total triiodothyronine)' }],
    });
  });

  it('records her own choice as hers, with a revision, and keeps it when the name changes', async () => {
    const her = await account();
    const row = await result(her, 'T3');
    const chosen = (await choose(her, row.id, 'T3_TOTAL', 1).expect(200)).body;
    expect(chosen).toMatchObject({ testName: 'T3', testCode: 'T3_TOTAL', testLoinc: '3053-6', testMapping: 'CHOSEN', revision: 2 });
    await choose(her, row.id, 'T3_FREE', 1).expect(409);
    // a repeat is harmless
    expect((await choose(her, row.id, 'T3_TOTAL').expect(200)).body.revision).toBe(2);
    const renamed = (await http().patch(`/health/laboratory-results/${row.id}`).set(her.auth).send({ testName: 'Free T4', expectedRevision: 2 }).expect(200)).body;
    expect(renamed).toMatchObject({ testName: 'Free T4', testCode: 'T3_TOTAL', testMapping: 'CHOSEN' });
    const declined = (await choose(her, row.id, null).expect(200)).body;
    expect(declined).toMatchObject({ testCode: null, testLoinc: null, testMapping: 'DECLINED' });
    const events = await prisma.auditEvent.findMany({ where: { resourceId: row.id, resourceType: 'LAB_RESULT', action: 'UPDATE' }, orderBy: { occurredAt: 'asc' } });
    expect(events.map((event) => (event.metadata as { operation: string }).operation)).toEqual(['laboratory_result_test_chosen', 'laboratory_result_updated', 'laboratory_result_test_chosen']);
    // the edit lists her change of name, not the columns the server derived
    expect((events[1].metadata as { changedFields: string[] }).changedFields).toEqual(['testName']);
  });

  it('refuses a test that is not in the vocabulary, a malformed one, and another account', async () => {
    const her = await account();
    const other = await account();
    const row = await result(her, 'Ferritin');
    await choose(her, row.id, 'NOT_A_TEST').expect(400);
    await choose(her, row.id, 'ferritin').expect(400);
    await http().put(`/health/laboratory-results/${row.id}/test`).set(her.auth).send({}).expect(400);
    await choose(other, row.id, 'IRON').expect((r) => expect([403, 404]).toContain(r.status));
    await http().put(`/health/laboratory-results/${row.id}/test`).send({ code: 'IRON' }).expect(401);
    expect((await prisma.laboratoryResult.findUniqueOrThrow({ where: { id: row.id } })).testCode).toBe('FERRITIN');
  });

  it('reads a name again when she changes it, and reads an old result when it is next touched', async () => {
    const her = await account();
    const row = await result(her, 'Ferritin');
    expect((await http().patch(`/health/laboratory-results/${row.id}`).set(her.auth).send({ testName: 'Serum Iron' }).expect(200)).body).toMatchObject({ testCode: 'IRON', testMapping: 'EXACT' });
    // the edit records the name she changed, never the columns the server derived from it
    const [edit] = await prisma.auditEvent.findMany({ where: { resourceId: row.id, resourceType: 'LAB_RESULT', action: 'UPDATE' } });
    expect((edit.metadata as { changedFields: string[] }).changedFields).toEqual(['testName']);
    const [revision] = await prisma.recordRevision.findMany({ where: { recordId: row.id }, orderBy: { revision: 'asc' } });
    // the revision itself records every column that changed, as for every record (the database's own diff)
    expect(revision.changedFields).toContain('testName');
    expect((await http().patch(`/health/laboratory-results/${row.id}`).set(her.auth).send({ testName: 'Something else' }).expect(200)).body).toMatchObject({ testCode: null, testMapping: 'UNMAPPED', testMappingReason: 'NO_MATCH' });
    const legacy = await result(her, 'TSH', false);
    expect(legacy.testMapping).toBe('LEGACY_UNCHECKED');
    expect((await http().patch(`/health/laboratory-results/${legacy.id}`).set(her.auth).send({ laboratoryName: 'Synthetic lab' }).expect(200)).body).toMatchObject({ testCode: 'TSH', testMapping: 'EXACT' });
  });

  it('serves the vocabulary with LOINC codes, for her to choose from', async () => {
    const her = await account();
    const vocabulary = (await http().get('/health/vocabularies/laboratory-test').set(her.auth).expect(200)).body;
    expect(vocabulary).toMatchObject({ key: 'laboratory-test', version: 1, reviewStatus: 'NOT_CLINICALLY_REVIEWED' });
    const tsh = vocabulary.terms.find((term: { code: string }) => term.code === 'TSH');
    expect(tsh).toMatchObject({ loinc: '3016-3', panel: 'THYROID' });
  });

  it('the database refuses a mapping that is half there, whoever writes it', async () => {
    const her = await account();
    const base = { userId: her.userId, testName: 'X', value: '1', ...WORKFLOW_PROVENANCE.patientStructuredEntry };
    await expect(prisma.laboratoryResult.create({ data: { ...base, testMapping: 'EXACT', testCode: 'TSH' } as never })).rejects.toThrow(/LaboratoryResult_test_coding/);
    await expect(prisma.laboratoryResult.create({ data: { ...base, testMapping: 'UNMAPPED', testCode: 'TSH' } as never })).rejects.toThrow(/LaboratoryResult_test_coding/);
  });

  it('the migration reads existing results exactly as the code does, and rolls back only while she has chosen none', async () => {
    const db = await createScratchDatabase('femme_m55a_migration');
    try {
      expect(migrateDeploy(db.url).ok).toBe(true);
      await rollbackThrough(db, '20261211010000_lab_test_coding');
      await db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@synthetic.test','x','ACTIVE',NOW())`);
      const names = ['TSH', 'S. TSH', 'Serum Ferritin', 'Hemoglobin', 'Free T4', 'FT3', 'T3', 'Glucose', 'Fasting Blood Sugar', 'HbA1c', 'TSH level', 'SGPT (ALT)', '25-OH Vitamin D', 'Anti-Müllerian Hormone', 'x'.repeat(201), 'Thyroid-Stimulating Hormone', 'LDL Cholesterol', '  TSH  '];
      for (const [index, name] of names.entries()) {
        await db.exec(`INSERT INTO "LaboratoryResult" ("id","userId","testName","source","verification","inputChannel","updatedAt") VALUES ('r${index}','u1','${name}','USER_ENTERED','UNVERIFIED','FORM',NOW())`);
      }
      expect(migrateDeploy(db.url).ok).toBe(true);
      const rows = await db.query<{ id: string; testCode: string | null; testMapping: string; testMappingReason: string | null; testLoinc: string | null }>(`SELECT "id","testCode","testMapping"::text,"testMappingReason","testLoinc" FROM "LaboratoryResult" ORDER BY length("id"),"id"`);
      for (const [index, name] of names.entries()) {
        const row = rows[index];
        const ascii = /^[ -~]*$/.test(name);
        if (!ascii) {
          expect(row.testMapping, name).toBe('LEGACY_UNCHECKED');
          continue;
        }
        const expected = codeLabTest(name);
        expect([row.testCode, row.testMapping, row.testMappingReason, row.testLoinc], name).toEqual([expected.testCode, expected.testMapping, expected.testMappingReason, expected.testLoinc]);
      }
      await db.exec(`BEGIN; SELECT set_config('femme.revision_context', '{"actorKind":"PATIENT","actorId":"u1","workflow":"PATIENT_API","reasonCode":"USER_CORRECTION"}', true); UPDATE "LaboratoryResult" SET "testMapping"='DECLINED',"testCode"=NULL,"testVocabulary"=NULL,"testLoinc"=NULL,"testDisplay"=NULL,"testVersion"=NULL WHERE "id"='r6'; COMMIT;`);
      await expect(rollbackThrough(db, '20261211010000_lab_test_coding')).rejects.toThrow(/chosen laboratory tests/);
    } finally {
      await db.drop();
    }
  }, 240_000);
});
