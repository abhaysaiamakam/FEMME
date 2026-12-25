import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough } from './helpers/scratch-database.js';

/** Words that must never appear anywhere but in her own tag responses and her export. */
const SECRET_PROVIDER = 'Dr Synthetic-Zyxw Clinic';
const SECRET_LABEL = 'synthetic-private-label-qrst';

/** M5.2 stage B: her filing tags (DOC-006), hers alone (C2, A4), driving nothing (C3). Synthetic data. */
describe('document tags (e2e, M5.2 stage B)', () => {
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

  const document = async (her: Her) =>
    (await http().post('/health/documents').set(her.auth).field('type', 'OTHER').attach('file', Buffer.from(`%PDF-1.4 synthetic ${randomUUID()}`), { filename: 'a.pdf', contentType: 'application/pdf' }).expect(201)).body.id as string;
  const condition = async (her: Her, name = 'Synthetic condition') => (await http().post('/health/conditions').set(her.auth).send({ name }).expect(201)).body.id as string;
  const add = (her: Her, id: string, body: Record<string, unknown>) => http().post(`/health/documents/${id}/tags`).set(her.auth).send(body);
  const added = async (her: Her, id: string, body: Record<string, unknown>) => (await add(her, id, body).expect(200)).body.tags as Array<Record<string, any>>;
  const on = async (her: Her, id: string) => (await http().get(`/health/documents/${id}/tags`).set(her.auth).expect(200)).body.tags as Array<Record<string, any>>;
  const mine = async (her: Her) => (await http().get('/health/document-tags').set(her.auth).expect(200)).body as { tags: Array<Record<string, any>>; lifeStages: string[] };
  const listed = async (her: Her, tagId: string) => ((await http().get(`/health/documents?tagId=${tagId}`).set(her.auth).expect(200)).body.data as Array<{ id: string }>).map((row) => row.id).sort();
  const share = (owner: Her, recipient: Her) =>
    prisma.sharePermission.create({ data: { ownerId: owner.userId, recipientId: recipient.userId, scopes: ['MEDICAL_DOCUMENTS'], purposeKey: 'CLINICAL_CARE', purposeDescription: 'Synthetic', status: 'ACTIVE', grantedAt: new Date(), acceptedAt: new Date() } });

  describe('adding, finding and removing', () => {
    it('takes all four kinds, and filters her list by each', async () => {
      const her = await account();
      const [first, second] = [await document(her), await document(her)];
      const conditionId = await condition(her);
      await added(her, first, { kind: 'CONDITION', conditionId });
      await added(her, first, { kind: 'LIFE_STAGE', lifeStage: 'PREGNANCY' });
      await added(her, first, { kind: 'PROVIDER', label: SECRET_PROVIDER });
      const tags = await added(her, first, { kind: 'CUSTOM', label: SECRET_LABEL });

      expect(tags.map(({ id: _id, ...tag }) => tag)).toEqual([
        { kind: 'CONDITION', conditionId, name: 'Synthetic condition' },
        { kind: 'LIFE_STAGE', lifeStage: 'PREGNANCY' },
        { kind: 'PROVIDER', label: SECRET_PROVIDER },
        { kind: 'CUSTOM', label: SECRET_LABEL },
      ]);
      await added(her, second, { kind: 'PROVIDER', label: SECRET_PROVIDER });
      const all = await mine(her);
      expect(all.lifeStages).toHaveLength(7);
      expect(all.tags.map((tag) => [tag.kind, tag.documents])).toEqual([['CONDITION', 1], ['LIFE_STAGE', 1], ['PROVIDER', 2], ['CUSTOM', 1]]);
      for (const tag of all.tags) expect(await listed(her, tag.id)).toEqual(tag.kind === 'PROVIDER' ? [first, second].sort() : [first]);
      expect(await listed(her, 'nothing')).toEqual([]);
    });

    it('treats the same label in another case or spacing as the same tag, and a repeat as nothing new', async () => {
      const her = await account();
      const [first, second] = [await document(her), await document(her)];
      await added(her, first, { kind: 'CUSTOM', label: '  Blood   Work ' });
      expect(await added(her, first, { kind: 'CUSTOM', label: 'blood work' })).toHaveLength(1);
      await added(her, second, { kind: 'CUSTOM', label: 'BLOOD WORK' });
      expect((await mine(her)).tags).toEqual([expect.objectContaining({ label: 'Blood Work', documents: 2 })]);
      await added(her, first, { kind: 'PROVIDER', label: 'Blood Work' });
      expect((await mine(her)).tags).toHaveLength(2);
      expect(await prisma.auditEvent.count({ where: { resourceId: first, action: 'UPDATE' } })).toBe(2);
    });

    it('forgets a tag once no document carries it', async () => {
      const her = await account();
      const [first, second] = [await document(her), await document(her)];
      const [tag] = await added(her, first, { kind: 'PROVIDER', label: SECRET_PROVIDER });
      await added(her, second, { kind: 'PROVIDER', label: SECRET_PROVIDER });
      await http().delete(`/health/documents/${first}/tags/${tag.id}`).set(her.auth).expect(200);
      expect((await mine(her)).tags).toHaveLength(1);
      await http().delete(`/health/documents/${first}/tags/${tag.id}`).set(her.auth).expect(404);
      await http().delete(`/health/documents/${second}/tags/${tag.id}`).set(her.auth).expect(200);
      expect(await prisma.documentTag.count({ where: { userId: her.userId } })).toBe(0);
    });

    it.each([
      ['no value', { kind: 'CUSTOM' }],
      ['a blank label', { kind: 'CUSTOM', label: '   ' }],
      ['a label too long', { kind: 'CUSTOM', label: 'x'.repeat(81) }],
      ['an invisible character', { kind: 'CUSTOM', label: `a\u0000b` }],
      ['a direction override', { kind: 'PROVIDER', label: 'abc‮def' }],
      ['an unknown kind', { kind: 'SECRET', label: 'x' }],
      ['an unknown life stage', { kind: 'LIFE_STAGE', lifeStage: 'INFANCY' }],
      ['two values', { kind: 'CUSTOM', label: 'x', lifeStage: 'GENERAL' }],
      ['the wrong value for the kind', { kind: 'CONDITION', label: 'x' }],
      ['an owner of its own choosing', { kind: 'CUSTOM', label: 'x', userId: 'someone' }],
      ['a label that is not text', { kind: 'CUSTOM', label: 7 }],
    ])('rejects %s', async (_case, body) => {
      const her = await account();
      const id = await document(her);
      await add(her, id, body).expect(400);
      expect(await prisma.documentTag.count({ where: { userId: her.userId } })).toBe(0);
    });

    it('takes only her own condition, saying the same for another’s as for none', async () => {
      const [her, other] = [await account(), await account()];
      const id = await document(her);
      const theirs = await add(her, id, { kind: 'CONDITION', conditionId: await condition(other) }).expect(400);
      const none = await add(her, id, { kind: 'CONDITION', conditionId: 'missing' }).expect(400);
      expect(theirs.body.message).toEqual(none.body.message);
    });

    it('allows twenty on a document', async () => {
      const her = await account();
      const id = await document(her);
      for (let i = 0; i < 20; i += 1) await add(her, id, { kind: 'CUSTOM', label: `label ${i}` }).expect(200);
      await add(her, id, { kind: 'CUSTOM', label: 'one more' }).expect(409);
      await add(her, id, { kind: 'CUSTOM', label: 'label 3' }).expect(200);
      expect(await on(her, id)).toHaveLength(20);
    }, 60_000);

    it('adds nothing to an archived document, but can still take a tag off', async () => {
      const her = await account();
      const id = await document(her);
      const [tag] = await added(her, id, { kind: 'CUSTOM', label: 'before' });
      await http().patch(`/health/documents/${id}/archive`).set(her.auth).expect(200);
      await add(her, id, { kind: 'CUSTOM', label: 'after' }).expect(409);
      await http().delete(`/health/documents/${id}/tags/${tag.id}`).set(her.auth).expect(200);
    });
  });

  describe('renaming (DOC-006, update)', () => {
    const rename = (her: Her, tagId: string, body: Record<string, unknown>) => http().patch(`/health/document-tags/${tagId}`).set(her.auth).send(body);

    it('changes the words on every document that carries it, and records no text', async () => {
      const her = await account();
      const [first, second] = [await document(her), await document(her)];
      const [tag] = await added(her, first, { kind: 'PROVIDER', label: SECRET_PROVIDER });
      await added(her, second, { kind: 'PROVIDER', label: SECRET_PROVIDER });
      expect((await rename(her, tag.id, { label: '  New   Words ' }).expect(200)).body).toEqual({ id: tag.id, kind: 'PROVIDER', label: 'New Words' });
      expect([await on(her, first), await on(her, second)].map((tags) => tags[0].label)).toEqual(['New Words', 'New Words']);
      await rename(her, tag.id, { label: 'NEW WORDS' }).expect(200);
      await rename(her, tag.id, { label: 'NEW WORDS' }).expect(200);
      const events = await prisma.auditEvent.findMany({ where: { resourceType: 'DOCUMENT_TAG', resourceId: tag.id } });
      expect(events.map((event) => event.metadata)).toEqual(Array(2).fill({ operation: 'document_tag_renamed', tagKind: 'PROVIDER' }));
      expect(JSON.stringify(events)).not.toContain('Words');
      expect((await added(her, first, { kind: 'PROVIDER', label: 'new words' }))).toHaveLength(1);
    });

    it('refuses the name of another of her tags, a tag that is not text, and bad words', async () => {
      const her = await account();
      const id = await document(her);
      await added(her, id, { kind: 'CUSTOM', label: 'one' });
      await added(her, id, { kind: 'CUSTOM', label: 'two' });
      const tags = await added(her, id, { kind: 'LIFE_STAGE', lifeStage: 'GENERAL' });
      await rename(her, tags[1].id, { label: 'ONE' }).expect(409);
      await rename(her, tags[2].id, { label: 'x' }).expect(400);
      for (const body of [{}, { label: '   ' }, { label: 'x'.repeat(81) }, { label: 'a\u0000' }, { label: 'x', kind: 'PROVIDER' }]) await rename(her, tags[0].id, body).expect(400);
      expect((await on(her, id)).map((tag) => tag.label ?? tag.lifeStage)).toEqual(['one', 'two', 'GENERAL']);
    });

    it('is hers alone', async () => {
      const [her, other] = [await account(), await account()];
      const id = await document(her);
      const [tag] = await added(her, id, { kind: 'CUSTOM', label: SECRET_LABEL });
      await share(her, other);
      const theirs = await rename(other, tag.id, { label: 'taken' }).expect(404);
      const missing = await rename(other, 'missing', { label: 'taken' }).expect(404);
      expect(theirs.body.message).toBe(missing.body.message);
      expect(JSON.stringify(theirs.body)).not.toContain(SECRET_LABEL);
      await http().patch(`/health/document-tags/${tag.id}`).send({ label: 'x' }).expect(401);
      expect((await on(her, id))[0].label).toBe(SECRET_LABEL);
    });
  });

  describe('hers alone (C2, A4)', () => {
    const tagged = async () => {
      const [her, other] = [await account(), await account()];
      const id = await document(her);
      await added(her, id, { kind: 'PROVIDER', label: SECRET_PROVIDER });
      await added(her, id, { kind: 'CUSTOM', label: SECRET_LABEL });
      const [tag] = await on(her, id);
      await share(her, other);
      return { her, other, id, tagId: tag.id as string };
    };

    it('gives someone she shares the document with no tag, on any route of theirs', async () => {
      const { her, other, id, tagId } = await tagged();
      const answers = [
        await http().get(`/health/documents/${id}`).set(other.auth).expect(200),
        await http().get(`/health/documents/shared/${her.userId}`).set(other.auth).expect(200),
        await http().get(`/health/documents/${id}/tags`).set(other.auth).expect(404),
        await http().post(`/health/documents/${id}/tags`).set(other.auth).send({ kind: 'CUSTOM', label: 'planted' }).expect(404),
        await http().delete(`/health/documents/${id}/tags/${tagId}`).set(other.auth).expect(404),
        await http().get('/health/document-tags').set(other.auth).expect(200),
        await http().get(`/health/documents?tagId=${tagId}`).set(other.auth).expect(200),
      ];
      for (const answer of answers) {
        const text = JSON.stringify(answer.body);
        for (const secret of [SECRET_PROVIDER, SECRET_LABEL, tagId]) expect(text).not.toContain(secret);
      }
      expect(answers.at(-1)!.body.data).toEqual([]);
      expect(await on(her, id)).toHaveLength(2);
    });

    it('answers a tag filter on shared documents the same whatever the id', async () => {
      const { her, other, tagId } = await tagged();
      const real = await http().get(`/health/documents/shared/${her.userId}?tagId=${tagId}`).set(other.auth).expect(400);
      const invented = await http().get(`/health/documents/shared/${her.userId}?tagId=invented`).set(other.auth).expect(400);
      expect(real.body.message).toEqual(invented.body.message);
    });

    it('needs a signed-in account', async () => {
      const { id, tagId } = await tagged();
      await http().get('/health/document-tags').expect(401);
      await http().get(`/health/documents/${id}/tags`).expect(401);
      await http().post(`/health/documents/${id}/tags`).send({ kind: 'CUSTOM', label: 'x' }).expect(401);
      await http().delete(`/health/documents/${id}/tags/${tagId}`).expect(401);
    });

    it('puts no tag text into audit entries, logs or errors', async () => {
      const her = await account();
      const id = await document(her);
      const written: string[] = [];
      const capture = (chunk: unknown) => (written.push(String(chunk)), true);
      const out = vi.spyOn(process.stdout, 'write').mockImplementation(capture);
      const err = vi.spyOn(process.stderr, 'write').mockImplementation(capture);
      const refused = await add(her, id, { kind: 'CUSTOM', label: `${SECRET_LABEL}\u0000` });
      const wrong = await add(her, id, { kind: 'CONDITION', label: SECRET_LABEL });
      const tags = await added(her, id, { kind: 'CUSTOM', label: SECRET_LABEL });
      await http().delete(`/health/documents/${id}/tags/${tags[0].id}`).set(her.auth);
      out.mockRestore();
      err.mockRestore();

      expect([refused.status, wrong.status]).toEqual([400, 400]);
      for (const text of [written.join(''), JSON.stringify(refused.body), JSON.stringify(wrong.body)]) expect(text).not.toContain(SECRET_LABEL);
      const audit = await prisma.auditEvent.findMany({ where: { subjectId: her.userId } });
      expect(JSON.stringify(audit)).not.toContain(SECRET_LABEL);
      expect(audit.map((event) => event.metadata)).toEqual(expect.arrayContaining([{ operation: 'medical_document_tag_added', tagKind: 'CUSTOM' }, { operation: 'medical_document_tag_removed', tagKind: 'CUSTOM' }]));
    });
  });

  describe('filing only (C3)', () => {
    it('adds nothing to her health records or timeline', async () => {
      const her = await account();
      const id = await document(her);
      const read = async (path: string) => JSON.stringify((await http().get(path).set(her.auth).expect(200)).body);
      const paths = ['/health/timeline?limit=100', '/health/conditions', '/health/events', `/health/documents/${id}`, '/health/documents'];
      const before = await Promise.all(paths.map(read));
      await added(her, id, { kind: 'LIFE_STAGE', lifeStage: 'PREGNANCY' });
      await added(her, id, { kind: 'PROVIDER', label: SECRET_PROVIDER });
      expect(await Promise.all(paths.map(read))).toEqual(before);
      expect(await prisma.pregnancy.count({ where: { userId: her.userId } })).toBe(0);
    });
  });

  describe('what goes with what', () => {
    it('deleting a document takes its tags, and any left on nothing', async () => {
      const her = await account();
      const [first, second] = [await document(her), await document(her)];
      await added(her, first, { kind: 'PROVIDER', label: SECRET_PROVIDER });
      await added(her, first, { kind: 'CUSTOM', label: 'shared by both' });
      await added(her, second, { kind: 'CUSTOM', label: 'shared by both' });
      await http().delete(`/health/documents/${first}`).set(her.auth).expect(200);
      expect((await mine(her)).tags.map((tag) => [tag.label, tag.documents])).toEqual([['shared by both', 1]]);
    });

    it('deleting a condition takes the tags that name it, and nothing else', async () => {
      const her = await account();
      const id = await document(her);
      const conditionId = await condition(her);
      await added(her, id, { kind: 'CONDITION', conditionId });
      await added(her, id, { kind: 'CUSTOM', label: 'stays' });
      await http().delete(`/health/conditions/${conditionId}`).set(her.auth).expect(200);
      expect((await on(her, id)).map((tag) => tag.kind)).toEqual(['CUSTOM']);
      expect(await prisma.documentTag.count({ where: { userId: her.userId } })).toBe(1);
      expect(await prisma.medicalDocument.count({ where: { id } })).toBe(1);
    });

    it('keeps one tag when two documents get the same new one at once', async () => {
      const her = await account();
      for (let i = 0; i < 8; i += 1) {
        const [first, second] = [await document(her), await document(her)];
        const [a, b] = await Promise.all([add(her, first, { kind: 'CUSTOM', label: `at once ${i}` }), add(her, second, { kind: 'CUSTOM', label: `AT ONCE ${i}` })]);
        expect([a.status, b.status]).toEqual([200, 200]);
        expect(a.body.tags[0].id).toBe(b.body.tags[0].id);
      }
    }, 60_000);

    it('keeps a tag being added while its last other document is deleted', async () => {
      const her = await account();
      for (let i = 0; i < 12; i += 1) {
        const [leaving, staying] = [await document(her), await document(her)];
        await added(her, leaving, { kind: 'CUSTOM', label: `moving ${i}` });
        const [deleted, put] = await Promise.all([http().delete(`/health/documents/${leaving}`).set(her.auth), add(her, staying, { kind: 'CUSTOM', label: `moving ${i}` })]);
        expect([deleted.status, put.status]).toEqual([200, 200]);
        expect(await on(her, staying)).toHaveLength(1);
      }
    }, 120_000);
  });

  describe('deletions at the same moment (found in stage D: these deadlocked)', () => {
    const tagged = async (her: Her) => {
      const id = await document(her);
      const conditionId = await condition(her);
      const [tag] = await added(her, id, { kind: 'CONDITION', conditionId });
      return { id, conditionId, tagId: tag.id as string };
    };

    it.each([
      ['taking the tag off', (her: Her, it: Awaited<ReturnType<typeof tagged>>) => http().delete(`/health/documents/${it.id}/tags/${it.tagId}`).set(her.auth)],
      ['deleting the document', (her: Her, it: Awaited<ReturnType<typeof tagged>>) => http().delete(`/health/documents/${it.id}`).set(her.auth)],
    ])('%s while the condition it names is deleted', async (_case, other) => {
      const her = await account();
      for (let i = 0; i < 12; i += 1) {
        const made = await tagged(her);
        const [a, b] = await Promise.all([other(her, made), http().delete(`/health/conditions/${made.conditionId}`).set(her.auth)]);
        // the removal may find the tag already gone with its condition
        expect([200, 404]).toContain(a.status);
        expect(b.status).toBe(200);
      }
      expect(await prisma.documentTag.count({ where: { userId: her.userId } })).toBe(0);
    }, 120_000);
  });

  describe('migration', () => {
    it('holds the value rules, and rolls back only while there are no tags', async () => {
      const db = await createScratchDatabase('femme_m52b_migration');
      try {
        expect(migrateDeploy(db.url).ok).toBe(true);
        await db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@synthetic.test','x','ACTIVE',NOW())`);
        const tag = (id: string, columns: string, values: string) => db.exec(`INSERT INTO "DocumentTag" ("id","userId",${columns}) VALUES ('${id}','u1',${values})`);
        for (const [columns, values] of [
          [`"kind","valueKey"`, `'CUSTOM','x'`],
          [`"kind","lifeStage","valueKey"`, `'LIFE_STAGE','INFANCY','INFANCY'`],
          [`"kind","lifeStage","valueKey"`, `'LIFE_STAGE','GENERAL','other'`],
          [`"kind","label","lifeStage","valueKey"`, `'CUSTOM','x','GENERAL','x'`],
          [`"kind","label","valueKey"`, `'PROVIDER','${'x'.repeat(81)}','x'`],
          [`"kind","valueKey"`, `'CONDITION','x'`],
        ]) {
          await expect(tag('bad', columns, values)).rejects.toThrow(/DocumentTag_value/);
        }
        await tag('t1', `"kind","label","valueKey"`, `'CUSTOM','x','x'`);
        await expect(rollbackThrough(db, '20261209010000_document_tags')).rejects.toThrow(/document tags exist/);
        await db.exec('ROLLBACK');
        await db.exec(`DELETE FROM "DocumentTag"`);
        await rollbackThrough(db, '20261209010000_document_tags');
        expect(await db.query(`SELECT 1 FROM information_schema.tables WHERE table_name LIKE 'DocumentTag%'`)).toHaveLength(0);
        const again = migrateDeploy(db.url);
        expect(again.ok, again.output).toBe(true);
      } finally {
        await db.drop();
      }
    }, 240_000);
  });
});
