import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { VOCABULARY_BY_KEY } from '../src/modules/vocabularies/vocabulary-registry.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * M2.3 stage C: the vocabulary reading of symptom and condition names and the fertility indicator. The text she wrote is
 * kept; the term, its display text, vocabulary version and mapping status are stored beside it; free text is accepted
 * and flagged; only an exact whole-text match or a term she chose maps.
 */
describe('Term coding on records (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: { id: string; token: string };
  let other: { id: string; token: string };
  const userIds: string[] = [];

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const NONE = { termVocabulary: null, termCode: null, termDisplay: null, termVersion: null };

  async function verifiedUser() {
    const account = await createVerifiedAccount(app, prisma);
    userIds.push(account.userId);
    const session = await login(app, account);
    return { id: account.userId, token: session.accessToken };
  }

  const symptom = (body: Record<string, unknown>) =>
    request(app.getHttpServer()).post('/health/symptoms').set(bearer(owner.token)).send({ startedAt: '2026-03-01T08:00:00.000Z', ...body });
  const condition = (body: Record<string, unknown>) =>
    request(app.getHttpServer()).post('/health/conditions').set(bearer(owner.token)).send(body);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    owner = await verifiedUser();
    other = await verifiedUser();
  }, 60_000);

  beforeEach(async () => {
    await prisma.symptomEntry.deleteMany({ where: { userId: owner.id } });
    await prisma.medicalCondition.deleteMany({ where: { userId: owner.id } });
    await prisma.reproductiveObservation.deleteMany({ where: { userId: owner.id } });
  });

  afterAll(async () => {
    try {
      await prisma?.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      await app?.close();
    }
  });

  describe('symptoms', () => {
    it.each([
      ['Cramps', 'CRAMPS', 'Cramps'],
      ['  period   CRAMPS ', 'CRAMPS', 'Cramps'],
      ['heavy period', 'HEAVY_BLEEDING', 'Heavy bleeding'],
      ['Hot flashes', 'HOT_FLUSHES', 'Hot flushes'],
    ])('maps "%s" exactly to %s and keeps the text as written', async (name, code, display) => {
      const response = await symptom({ name }).expect(201);
      expect(response.body).toMatchObject({ name: name.trim(), termVocabulary: 'symptom', termCode: code, termDisplay: display, termVersion: 2, termMapping: 'MAPPED' });
    });

    it('accepts free text and flags it UNMAPPED, never guessing from a partial match', async () => {
      for (const name of ['Severe cramps on day two', 'cramp-like twinges', 'head']) {
        expect((await symptom({ name }).expect(201)).body).toMatchObject({ name, ...NONE, termMapping: 'UNMAPPED' });
      }
    });

    it('keeps a term she chose whatever she wrote, and refuses one that is not a current symptom term', async () => {
      expect((await symptom({ name: 'my usual monthly pain', termCode: 'CRAMPS' }).expect(201)).body).toMatchObject({ name: 'my usual monthly pain', termCode: 'CRAMPS', termMapping: 'MAPPED' });
      await symptom({ name: 'x', termCode: 'PCOS' }).expect(400);
      await symptom({ name: 'x', termCode: 'cramps' }).expect(400);
      await symptom({ name: 'x', termCode: 'NOT_A_TERM' }).expect(400);
    });

    it('re-reads the name when it changes, keeps a legacy row as it was when the same name is sent again, and does not list derived columns as edited', async () => {
      const created = await symptom({ name: 'Cramps' }).expect(201);
      const patch = (body: Record<string, unknown>) =>
        request(app.getHttpServer()).patch(`/health/symptoms/${created.body.id}`).set(bearer(owner.token)).send(body);

      expect((await patch({ name: 'Nausea' }).expect(200)).body).toMatchObject({ name: 'Nausea', termCode: 'NAUSEA', termMapping: 'MAPPED', revision: 2 });
      expect((await patch({ name: 'queasy in the mornings' }).expect(200)).body).toMatchObject({ termCode: null, termMapping: 'UNMAPPED' });
      expect((await patch({ termCode: 'FATIGUE' }).expect(200)).body).toMatchObject({ name: 'queasy in the mornings', termCode: 'FATIGUE', termMapping: 'MAPPED' });
      expect((await patch({ termCode: null }).expect(200)).body).toMatchObject({ termCode: null, termMapping: 'UNMAPPED' });
      await patch({ termCode: 'PCOS' }).expect(400);

      const audits = await prisma.auditEvent.findMany({ where: { resourceId: created.body.id, action: 'UPDATE' }, orderBy: { occurredAt: 'asc' } });
      expect(audits.map((audit) => (audit.metadata as { changedFields: string[] }).changedFields)).toEqual([['name'], ['name'], ['termCode'], ['termCode']]);

      const legacy = await prisma.symptomEntry.create({ data: { userId: owner.id, name: 'old note', startedAt: new Date('2026-01-01T00:00:00.000Z'), ...WORKFLOW_PROVENANCE.patientStructuredEntry } });
      expect(legacy.termMapping).toBe('LEGACY_UNCHECKED');
      const same = await request(app.getHttpServer()).patch(`/health/symptoms/${legacy.id}`).set(bearer(owner.token)).send({ name: 'old note' }).expect(200);
      expect(same.body).toMatchObject({ revision: 1, termMapping: 'LEGACY_UNCHECKED' });
      expect(await prisma.recordRevision.count({ where: { recordId: legacy.id } })).toBe(0);
      expect((await request(app.getHttpServer()).patch(`/health/symptoms/${legacy.id}`).set(bearer(owner.token)).send({ name: 'old note, reworded' }).expect(200)).body).toMatchObject({ termMapping: 'UNMAPPED' });
    });

    it('falls back to the written name when a chosen term is dropped', async () => {
      const created = await symptom({ name: 'Cramps', termCode: 'NAUSEA' }).expect(201);
      expect(created.body).toMatchObject({ name: 'Cramps', termCode: 'NAUSEA' });
      const dropped = await request(app.getHttpServer()).patch(`/health/symptoms/${created.body.id}`).set(bearer(owner.token)).send({ termCode: null }).expect(200);
      expect(dropped.body).toMatchObject({ name: 'Cramps', termCode: 'CRAMPS', termMapping: 'MAPPED' });
    });

    it('records the vocabulary version a term was read under', async () => {
      const vocabulary = VOCABULARY_BY_KEY.get('symptom') as unknown as { version: number };
      const indicators = VOCABULARY_BY_KEY.get('fertility-indicator') as unknown as { version: number };
      vocabulary.version = 5;
      indicators.version = 6;
      try {
        expect((await symptom({ name: 'Cramps' }).expect(201)).body).toMatchObject({ termVersion: 5 });
        const observed = await request(app.getHttpServer())
          .post('/health/reproductive-observations')
          .set(bearer(owner.token))
          .send({ type: 'FERTILITY_INDICATOR', observedOn: '2026-03-01', valueCode: 'PRESENT', indicatorCode: 'OVULATION_PAIN' })
          .expect(201);
        expect(observed.body).toMatchObject({ indicatorVersion: 6 });
      } finally {
        vocabulary.version = 1;
        indicators.version = 1;
      }
    });

    it('keeps the term parts out of a revision of an unrelated edit and the original text in every revision', async () => {
      const created = await symptom({ name: 'Cramps' }).expect(201);
      await request(app.getHttpServer()).patch(`/health/symptoms/${created.body.id}`).set(bearer(owner.token)).send({ description: 'worse today' }).expect(200);
      const revisions = await prisma.recordRevision.findMany({ where: { recordId: created.body.id } });
      expect(revisions).toHaveLength(1);
      expect(revisions[0].changedFields).toEqual(['description']);
      expect(revisions[0].snapshot).toMatchObject({ name: 'Cramps', termCode: 'CRAMPS' });
    });
  });

  describe('conditions', () => {
    it('maps a condition module name or synonym, labels only, and flags everything else', async () => {
      expect((await condition({ name: 'PCOS' }).expect(201)).body).toMatchObject({ name: 'PCOS', termVocabulary: 'condition-module', termCode: 'PCOS', termMapping: 'MAPPED' });
      expect((await condition({ name: 'Thyroid' }).expect(201)).body).toMatchObject({ termCode: 'THYROID_CONDITION', termDisplay: 'Thyroid condition' });
      expect((await condition({ name: 'Iron-deficiency anaemia' }).expect(201)).body).toMatchObject({ name: 'Iron-deficiency anaemia', ...NONE, termMapping: 'UNMAPPED' });
      expect((await condition({ name: 'my migraines, mostly', termCode: 'MIGRAINE' }).expect(201)).body).toMatchObject({ termCode: 'MIGRAINE', termMapping: 'MAPPED' });
      await condition({ name: 'x', termCode: 'CRAMPS' }).expect(400);
    });

    it('re-reads on a name change and leaves her own free `code` untouched', async () => {
      const created = await condition({ name: 'Endometriosis', code: 'local-123' }).expect(201);
      expect(created.body).toMatchObject({ termCode: 'ENDOMETRIOSIS', code: 'local-123' });
      const patched = await request(app.getHttpServer()).patch(`/health/conditions/${created.body.id}`).set(bearer(owner.token)).send({ name: 'Adenomyosis' }).expect(200);
      expect(patched.body).toMatchObject({ termCode: 'ADENOMYOSIS', code: 'local-123', revision: 2 });
      const audit = await prisma.auditEvent.findFirst({ where: { resourceId: created.body.id, action: 'UPDATE' } });
      expect((audit!.metadata as { changedFields: string[] }).changedFields).toEqual(['name']);

      const legacy = await prisma.medicalCondition.create({ data: { userId: owner.id, name: 'Asthma', ...WORKFLOW_PROVENANCE.patientStructuredEntry } });
      const same = await request(app.getHttpServer()).patch(`/health/conditions/${legacy.id}`).set(bearer(owner.token)).send({ name: 'Asthma' }).expect(200);
      expect(same.body).toMatchObject({ revision: 1, termMapping: 'LEGACY_UNCHECKED' });
    });

    it('is owner-only as before: another user cannot read or change a coded entry', async () => {
      const created = await condition({ name: 'PCOS' }).expect(201);
      await request(app.getHttpServer()).patch(`/health/conditions/${created.body.id}`).set(bearer(other.token)).send({ termCode: 'MIGRAINE' }).expect(404);
      expect(await prisma.medicalCondition.findUniqueOrThrow({ where: { id: created.body.id } })).toMatchObject({ termCode: 'PCOS' });
    });
  });

  describe('fertility indicators', () => {
    const observe = (body: Record<string, unknown>) =>
      request(app.getHttpServer()).post('/health/reproductive-observations').set(bearer(owner.token)).send({ observedOn: '2026-03-01', ...body });

    it('records which indicator, with its version and display text, and keeps old and plain indicators valid', async () => {
      const coded = await observe({ type: 'FERTILITY_INDICATOR', valueCode: 'PRESENT', indicatorCode: 'OVULATION_PAIN' }).expect(201);
      expect(coded.body).toMatchObject({ indicatorCode: 'OVULATION_PAIN', indicatorVersion: 1, indicatorDisplay: 'Ovulation pain', valueCode: 'PRESENT' });

      const plain = await observe({ type: 'FERTILITY_INDICATOR', valueCode: 'ABSENT' }).expect(201);
      expect(plain.body).toMatchObject({ indicatorCode: null, indicatorVersion: null, indicatorDisplay: null });
    });

    it('refuses an unknown indicator and an indicator on any other observation type', async () => {
      await observe({ type: 'FERTILITY_INDICATOR', valueCode: 'PRESENT', indicatorCode: 'MADE_UP' }).expect(400);
      await observe({ type: 'FERTILITY_INDICATOR', valueCode: 'PRESENT', indicatorCode: 'ovulation_pain' }).expect(400);
      await observe({ type: 'CERVICAL_MUCUS', valueCode: 'CREAMY', indicatorCode: 'OVULATION_PAIN' }).expect(400);
      await observe({ type: 'OVULATION_TEST', valueCode: 'POSITIVE', indicatorCode: 'LIBIDO_CHANGE' }).expect(400);
    });

    it('can change or clear the indicator', async () => {
      const created = await observe({ type: 'FERTILITY_INDICATOR', valueCode: 'PRESENT', indicatorCode: 'OVULATION_PAIN' }).expect(201);
      const patch = (body: Record<string, unknown>) =>
        request(app.getHttpServer()).patch(`/health/reproductive-observations/${created.body.id}`).set(bearer(owner.token)).send(body);

      expect((await patch({ indicatorCode: 'LIBIDO_CHANGE' }).expect(200)).body).toMatchObject({ indicatorCode: 'LIBIDO_CHANGE', indicatorVersion: 1, indicatorDisplay: 'Change in libido', revision: 2 });
      expect((await patch({ indicatorCode: null }).expect(200)).body).toMatchObject({ indicatorCode: null, indicatorVersion: null });
      await patch({ indicatorCode: 'MADE_UP' }).expect(400);

      const audit = await prisma.auditEvent.findMany({ where: { resourceId: created.body.id, action: 'UPDATE' } });
      for (const event of audit) expect((event.metadata as { changedFields: string[] }).changedFields).toEqual(['indicatorCode']);

    });
  });

  describe('document categories', () => {
    it('are served by the vocabulary endpoint and equal the document type enum', async () => {
      const response = await request(app.getHttpServer()).get('/health/vocabularies/document-category').set(bearer(owner.token)).expect(200);
      const enumValues = (await prisma.$queryRaw<Array<{ v: string }>>`SELECT unnest(enum_range(NULL::"DocumentType"))::text AS v`).map((row) => row.v);
      expect(response.body.terms.map((term: { code: string }) => term.code).sort()).toEqual([...enumValues].sort());
    });
  });
});
