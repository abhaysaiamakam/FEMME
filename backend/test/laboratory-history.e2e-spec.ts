import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { codeLabTest } from '../src/modules/laboratory-results/lab-test-coding.js';
import { codeOptionalUnit } from '../src/modules/units/unit-coding.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/** M5.5 stage B: her laboratory history, one test over time, panels and condition links. Synthetic data. */
describe('laboratory history (e2e, M5.5 stage B)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { userId: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  type Her = Awaited<ReturnType<typeof account>>;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 120_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  const result = (her: Her, testName: string, value: string | null, unit: string | null, range: string | null, collected: string | null, over: Record<string, unknown> = {}) =>
    prisma.laboratoryResult.create({
      data: {
        userId: her.userId,
        testName,
        ...(value === null || /^-?\d/.test(value) ? { value } : { textValue: value }),
        unit,
        ...codeOptionalUnit(unit),
        referenceRange: range,
        ...(collected ? { collectedAt: new Date(`${collected}T08:00:00.000Z`), collectedPrecision: 'DATETIME', collectedTimeZoneSource: 'NOT_CAPTURED' } : {}),
        ...WORKFLOW_PROVENANCE.patientStructuredEntry,
        ...codeLabTest(testName),
        ...over,
      } as never,
    });
  const history = async (her: Her, query = '') => (await http().get(`/health/laboratory-results/history${query}`).set(her.auth).expect(200)).body;
  const series = async (her: Her, code: string) => (await http().get(`/health/laboratory-results/series/${code}`).set(her.auth).expect(200)).body;
  const setAside = (id: string, keep: string, userId: string) =>
    prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SELECT set_config('femme.revision_context', '{"actorKind":"PATIENT","actorId":"${userId}","workflow":"PATIENT_API","reasonCode":"USER_CORRECTION"}', true)`);
      await tx.laboratoryResult.update({ where: { id }, data: { duplicateOfId: keep } });
    });

  describe('history (DOC-050, IDN-011)', () => {
    it('filters by test, panel, words, dates, condition and document, newest first, in stable pages', async () => {
      const her = await account();
      const tsh1 = await result(her, 'TSH', '2.1', 'uIU/mL', '0.4 - 4.0', '2026-01-10');
      const tsh2 = await result(her, 'S. TSH', '3.4', 'uIU/mL', '0.4 - 4.0', '2026-03-10');
      const ferritin = await result(her, 'Ferritin', '18', 'ng/mL', '15 - 150', '2026-03-10');
      await result(her, 'Something unmapped', '1', null, null, '2026-02-01');
      expect((await history(her)).data.map((r: { id: string }) => r.id)).toHaveLength(4);
      expect((await history(her, '?testCode=TSH')).data.map((r: { id: string }) => r.id)).toEqual([tsh2.id, tsh1.id]);
      expect((await history(her, '?panel=IRON')).data.map((r: { id: string }) => r.id)).toEqual([ferritin.id]);
      expect((await history(her, '?q=ferrit')).data.map((r: { id: string }) => r.id)).toEqual([ferritin.id]);
      expect((await history(her, '?q=thyroid')).data).toHaveLength(2);
      expect((await history(her, '?from=2026-03-01&to=2026-03-10')).data.map((r: { id: string }) => r.id).sort()).toEqual([tsh2.id, ferritin.id].sort());
      expect((await history(her, '?to=2026-01-10')).data.map((r: { id: string }) => r.id)).toEqual([tsh1.id]);
      // pages are stable, ties broken by id, and nothing is repeated or lost
      const seen: string[] = [];
      let cursor = '';
      for (let i = 0; i < 5; i += 1) {
        const page = await history(her, `?limit=1${cursor ? `&cursor=${cursor}` : ''}`);
        seen.push(...page.data.map((r: { id: string }) => r.id));
        if (!page.nextCursor) break;
        cursor = page.nextCursor;
      }
      expect(seen).toHaveLength(4);
      expect(new Set(seen).size).toBe(4);
      expect((await history(her, '?q=%25')).data).toEqual([]);
    });

    it('takes hostile search text and cursors as plain text, never as query language', async () => {
      const her = await account();
      const other = await account();
      await result(other, "O'Brien TSH", '2', 'uIU/mL', null, '2026-01-01');
      const mine = await result(her, "TSH ' OR 1=1 --", '2', 'uIU/mL', null, '2026-01-01');
      for (const q of ["' OR 1=1 --", '\\', '_', '%_%', '"; DROP TABLE "LaboratoryResult"; --']) {
        const found = (await history(her, `?q=${encodeURIComponent(q)}`)).data.map((r: { id: string }) => r.id);
        expect(found.every((id: string) => id === mine.id), q).toBe(true);
      }
      expect((await history(her, `?q=${encodeURIComponent("' OR 1=1 --")}`)).data.map((r: { id: string }) => r.id)).toEqual([mine.id]);
      expect((await history(her, '?cursor=999999999999999_zzzz')).data.map((r: { id: string }) => r.id)).toEqual([mine.id]);
      expect((await history(her, '?cursor=0_a')).data).toEqual([]);
      expect(await prisma.laboratoryResult.count({ where: { userId: other.userId } })).toBe(1);
    });

    it.each(['?panel=BONES', '?testCode=tsh', '?from=2026-3-1', '?limit=101', '?cursor=x', '?q=' + 'a'.repeat(101)])('refuses %s', async (query) => {
      const her = await account();
      await http().get(`/health/laboratory-results/history${query}`).set(her.auth).expect(400);
    });

    it('leaves set-aside duplicates out, and is hers alone', async () => {
      const her = await account();
      const other = await account();
      const kept = await result(her, 'TSH', '2.1', 'uIU/mL', '0.4 - 4.0', '2026-01-10');
      const again = await result(her, 'TSH', '2.1', 'uIU/mL', '0.4 - 4.0', '2026-01-10');
      await setAside(again.id, kept.id, her.userId);
      expect((await history(her)).data.map((r: { id: string }) => r.id)).toEqual([kept.id]);
      expect((await series(her, 'TSH')).points.map((p: { id: string }) => p.id)).toEqual([kept.id]);
      expect((await http().get('/health/laboratory-results/panels').set(her.auth).expect(200)).body.panels[0].tests[0].latest.id).toBe(kept.id);
      expect((await history(other)).data).toEqual([]);
      expect((await series(other, 'TSH')).points).toEqual([]);
      await http().get('/health/laboratory-results/history').expect(401);
    });
  });

  describe('one test over time (DOC-051, DOC-052, DOC-054)', () => {
    it('lists each result in date order with its own printed range and where it falls, and labels nothing', async () => {
      const her = await account();
      await result(her, 'Free T4', '1.9', 'ng/dL', '0.8 - 1.8', '2026-02-01');
      await result(her, 'FT4', '1.2', 'ng/dL', '0.9 - 1.7', '2026-01-01');
      await result(her, 'T4 Free', '0.7', 'ng/dL', 'see note', '2026-03-01');
      const body = await series(her, 'T4_FREE');
      expect(body.test).toMatchObject({ code: 'T4_FREE', loinc: '3024-7', panel: 'THYROID' });
      expect(body.points.map((p: { value: string; referenceRange: string; positionInItsRange: string }) => [p.value, p.referenceRange, p.positionInItsRange])).toEqual([
        ['1.2', '0.9 - 1.7', 'WITHIN'],
        ['1.9', '0.8 - 1.8', 'ABOVE'],
        ['0.7', 'see note', 'NOT_READ'],
      ]);
      expect(JSON.stringify(body)).not.toMatch(/improv|worsen|normal|abnormal|healthy|concern|trend(?!\.)/i);
      expect(body.notice).toMatch(/Nothing here is a diagnosis or a trend/);
    });

    it('keeps free and total apart, and leaves an ambiguous name out until she chooses', async () => {
      const her = await account();
      const total = await result(her, 'Total T3', '120', 'ng/dL', '80 - 200', '2026-01-01');
      await result(her, 'Free T3', '3.1', 'pg/mL', '2.0 - 4.4', '2026-01-01');
      const plain = await result(her, 'T3', '110', 'ng/dL', '80 - 200', '2026-02-01');
      expect((await series(her, 'T3_TOTAL')).points.map((p: { id: string }) => p.id)).toEqual([total.id]);
      await http().put(`/health/laboratory-results/${plain.id}/test`).set(her.auth).send({ code: 'T3_TOTAL' }).expect(200);
      expect((await series(her, 'T3_TOTAL')).points.map((p: { id: string }) => p.id)).toEqual([total.id, plain.id]);
    });

    it('converts only within one kind of unit, never across kinds or with a factor for one substance', async () => {
      const her = await account();
      await result(her, 'HbA1c', '5.6', '%', '4.0 - 5.6', '2026-01-01');
      await result(her, 'HbA1c', '5.9', '%', '4.0 - 5.6', '2026-02-01');
      await result(her, 'HbA1c', '0.061', '1', null, '2026-03-01');
      await result(her, 'HbA1c', '42', 'mmol/mol', null, '2026-04-01');
      const a1c = await series(her, 'HBA1C');
      expect(a1c.referenceUnit).toMatchObject({ unit: '%' });
      expect(a1c.points.map((p: { valueInReferenceUnit: string | null; notComparedBecause: string | null }) => [p.valueInReferenceUnit, p.notComparedBecause])).toEqual([
        ['5.6', null],
        ['5.9', null],
        ['6.1', null],
        [null, 'UNIT_NOT_RECOGNISED'],
      ]);
      await result(her, 'Fasting Glucose', '95', 'mg/dL', '70 - 100', '2026-01-01');
      await result(her, 'Fasting Glucose', '92', 'mg/dL', '70 - 100', '2026-02-01');
      await result(her, 'Fasting Glucose', '5.6', 'mmol/L', '3.9 - 5.6', '2026-03-01');
      const glucose = await series(her, 'GLUCOSE_FASTING');
      expect(glucose.points.at(-1)).toMatchObject({ value: '5.6', unit: 'mmol/L', valueInReferenceUnit: null, notComparedBecause: 'NEEDS_A_TEST_SPECIFIC_FACTOR', positionInItsRange: 'WITHIN' });
    });

    it('lists results with no date apart, and a text result as printed', async () => {
      const her = await account();
      await result(her, 'TSH', '2.0', 'uIU/mL', '0.4 - 4.0', null);
      await result(her, 'TSH', '1.8', 'uIU/mL', '0.4 - 4.0', '2026-01-01');
      const body = await series(her, 'TSH');
      expect(body.points).toHaveLength(1);
      expect(body.undated).toHaveLength(1);
      await http().get('/health/laboratory-results/series/NOT_A_TEST').set(her.auth).expect(404);
    });

    it('leaves out a result not yet read, even one carrying a code from before the vocabulary existed', async () => {
      const her = await account();
      const read = await result(her, 'TSH', '1.8', 'uIU/mL', '0.4 - 4.0', '2026-01-01');
      await result(her, 'TSH', '9.9', 'uIU/mL', '0.4 - 4.0', '2026-02-01', { testMapping: 'LEGACY_UNCHECKED', testCode: 'TSH', testVocabulary: null, testDisplay: null, testVersion: null, testLoinc: null });
      expect((await series(her, 'TSH')).points.map((p: { id: string }) => p.id)).toEqual([read.id]);
      expect((await history(her, '?testCode=TSH')).data.map((r: { id: string }) => r.id)).toEqual([read.id]);
    });
  });

  describe('panels (DOC-053)', () => {
    it('group the latest result of each test she has, and nothing else', async () => {
      const her = await account();
      await result(her, 'TSH', '1.1', 'uIU/mL', '0.4 - 4.0', '2026-01-01');
      const latest = await result(her, 'TSH', '1.5', 'uIU/mL', '0.4 - 4.0', '2026-02-01');
      await result(her, 'Ferritin', '18', 'ng/mL', '15 - 150', '2026-01-01');
      await result(her, 'Unmapped thing', '1', null, null, '2026-01-01');
      const { panels } = (await http().get('/health/laboratory-results/panels').set(her.auth).expect(200)).body;
      expect(panels.map((p: { panel: string }) => p.panel)).toEqual(['THYROID', 'IRON']);
      expect(panels[0].tests).toEqual([expect.objectContaining({ code: 'TSH', latest: expect.objectContaining({ id: latest.id, value: '1.5', positionInItsRange: 'WITHIN' }) })]);
    });
  });

  describe('links to her conditions (DOC-055)', () => {
    it('links to one of her own conditions with a revision, unlinks, and filters the history by it', async () => {
      const her = await account();
      const other = await account();
      const conditionId = (await http().post('/health/conditions').set(her.auth).send({ name: 'Synthetic thyroid condition' }).expect(201)).body.id as string;
      const theirs = (await http().post('/health/conditions').set(other.auth).send({ name: 'Theirs' }).expect(201)).body.id as string;
      const row = await result(her, 'TSH', '2.1', 'uIU/mL', '0.4 - 4.0', '2026-01-10');
      const linked = (await http().put(`/health/laboratory-results/${row.id}/condition`).set(her.auth).send({ conditionId, expectedRevision: 1 }).expect(200)).body;
      expect(linked).toMatchObject({ conditionId, revision: 2 });
      expect((await http().put(`/health/laboratory-results/${row.id}/condition`).set(her.auth).send({ conditionId }).expect(200)).body.revision).toBe(2);
      expect((await history(her, `?conditionId=${conditionId}`)).data.map((r: { id: string }) => r.id)).toEqual([row.id]);
      await http().put(`/health/laboratory-results/${row.id}/condition`).set(her.auth).send({ conditionId: theirs }).expect(404);
      await http().put(`/health/laboratory-results/${row.id}/condition`).set(her.auth).send({ conditionId: randomUUID() }).expect(404);
      await http().put(`/health/laboratory-results/${row.id}/condition`).set(other.auth).send({ conditionId: theirs }).expect((r) => expect([403, 404]).toContain(r.status));
      expect((await http().put(`/health/laboratory-results/${row.id}/condition`).set(her.auth).send({ conditionId: null }).expect(200)).body).toMatchObject({ conditionId: null, revision: 3 });
      const ops = (await prisma.auditEvent.findMany({ where: { resourceId: row.id, action: 'UPDATE' }, orderBy: { occurredAt: 'asc' } })).map((e) => (e.metadata as { operation: string }).operation);
      expect(ops).toEqual(['laboratory_result_condition_linked', 'laboratory_result_condition_unlinked']);
    });
  });
});
