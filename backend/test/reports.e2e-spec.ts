import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplication } from '@nestjs/common';
import type { Queue } from 'bullmq';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { LocalPrivateStorageService } from '../src/modules/private-storage/local-private-storage.service.js';
import { REPORT_QUEUE, ReportsService } from '../src/modules/reports/reports.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { readPdf } from './helpers/pdf-text.js';

/**
 * M9.3 against the frozen plan (R1 to R15): assemble from guarded services, preview, remove, approve the exact content, render, keep unchanged.
 * Real accounts, database, queue and files; synthetic data only.
 */
describe('Doctor-ready reports (e2e, M9.3)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let reports: ReportsService;
  let queue: Queue;
  const http = () => request(app.getHttpServer());
  const db = () => prisma as any;
  const DAY = 86_400_000;
  const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString().slice(0, 10);
  interface Her { userId: string; auth: { Authorization: string } }

  const woman = async (): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    return { userId: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  /** A woman with a few records of different kinds. */
  const withRecords = async () => {
    const her = await woman();
    await http().post('/health/cycles').set(her.auth).send({ periodStart: ago(100), periodEnd: ago(96) }).expect(201);
    await http().post('/health/cycles').set(her.auth).send({ periodStart: ago(72), periodEnd: ago(68) }).expect(201);
    await http().post('/health/cycles').set(her.auth).send({ periodStart: ago(43), periodEnd: ago(39) }).expect(201);
    const symptom = (await http().post('/health/symptoms').set(her.auth).send({ name: 'Synthetic headache', startedOn: { value: ago(20), precision: 'DAY' } }).expect(201)).body;
    const medication = (await http().post('/health/medications').set(her.auth).send({ name: 'Synthetic medicine' }).expect(201)).body;
    return { her, symptom, medication };
  };
  const create = (her: Her, body: object = {}) => http().post('/reports').set(her.auth).send({ purpose: 'APPOINTMENT', ...body });
  const keysOf = (preview: any): string[] => preview.sections.flatMap((s: any) => s.blocks.flatMap((b: any) => (b.type === 'lines' ? b.lines.map((l: any) => l.key) : b.type === 'table' ? b.rows.map((r: any) => r.key) : [])));
  /** Approves and renders at once (the queue is paused so the test controls when). */
  const finish = async (her: Her, id: string) => {
    const draft = (await http().get(`/reports/${id}`).set(her.auth).expect(200)).body;
    await http().post(`/reports/${id}/approve`).set(her.auth).send({ modelHash: draft.modelHash }).expect(200);
    expect(await reports.render(id)).toBe('READY');
    return (await http().get('/reports').set(her.auth).expect(200)).body.reports[0];
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    reports = app.get(ReportsService);
    queue = app.get<Queue>(getQueueToken(REPORT_QUEUE));
    await queue.pause();
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockImplementation(async () => ({ authorized: true }) as never);
  }, 180_000);
  afterAll(async () => {
    for (const job of await queue.getJobs(['waiting', 'delayed'])) await job.remove().catch(() => undefined);
    await queue.resume();
    vi.restoreAllMocks();
    await app?.close();
  });

  it('needs a signed-in woman, and describes what can be chosen', async () => {
    await http().get('/reports').expect(401);
    await http().post('/reports').send({ purpose: 'APPOINTMENT' }).expect(401);
    const body = (await http().get('/reports/catalogue').set((await woman()).auth).expect(200)).body;
    expect(body.purposes.map((p: { purpose: string }) => p.purpose)).toEqual(['APPOINTMENT', 'MY_SUMMARY', 'CONDITION', 'FERTILITY', 'PREGNANCY']);
    expect(body.sections.filter((s: any) => s.optIn).map((s: any) => s.key).sort()).toEqual(['FERTILITY', 'FINDINGS', 'PREGNANCY', 'TIMELINE']);
    expect(body.notAvailable).toEqual(['PRIVATE_ANSWERS', 'MOOD_AND_WELLBEING_NOTES', 'JOURNAL']);
  });

  describe('the draft and its preview', () => {
    it('is made from her records with a source and a provenance on every line, her own words kept as hers, and nothing she must choose', async () => {
      const { her } = await withRecords();
      const draft = (await create(her, { reason: 'తలనొప్పి మళ్లీ వచ్చింది', questions: ['Should we change my medicine?', 'मासिक धर्म अनियमित क्यों?'], appointmentDate: ago(-3) }).expect(201)).body;
      expect(draft).toMatchObject({ status: 'DRAFT', version: 1, purpose: 'APPOINTMENT' });
      expect(draft.modelHash).toMatch(/^[0-9a-f]{64}$/);
      const sections = draft.preview.sections.map((s: any) => s.key);
      expect(sections).toEqual(expect.arrayContaining(['FIRST_PAGE', 'HER_WORDS', 'CYCLES', 'SYMPTOMS', 'MEDICATIONS']));
      for (const optIn of ['FINDINGS', 'PREGNANCY', 'FERTILITY', 'TIMELINE']) expect(sections).not.toContain(optIn);
      const words = draft.preview.sections.find((s: any) => s.key === 'HER_WORDS').blocks[0].lines;
      expect(words.map((l: any) => l.text)).toEqual(['తలనొప్పి మళ్లీ వచ్చింది', 'Should we change my medicine?', 'मासिक धर्म अनियमित क्यों?']);
      expect(words.every((l: any) => l.provenance === 'ENTERED_BY_HER')).toBe(true);
      for (const section of draft.preview.sections) for (const b of section.blocks) {
        for (const item of b.type === 'lines' ? b.lines : b.type === 'table' ? b.rows : []) {
          expect(item.source.table.length, section.key).toBeGreaterThan(0);
          expect(item.source.id.length, section.key).toBeGreaterThan(0);
          expect(['ENTERED_BY_HER', 'FROM_DOCUMENT', 'IMPORTED', 'CLINICIAN_CONFIRMED', 'SYSTEM_GENERATED']).toContain(item.provenance);
        }
      }
      expect(draft.preview.identity).toEqual({ name: null, dateOfBirth: null });
      expect(draft.preview.appointment).toEqual({ date: ago(-3) });
    });

    it('shows the first page with a source on every line and no interpretation', async () => {
      const { her } = await withRecords();
      await http().post('/health/conditions').set(her.auth).send({ name: 'Synthetic condition', status: 'ACTIVE' }).expect((r) => expect(r.status).toBeLessThan(500));
      const draft = (await create(her).expect(201)).body;
      const first = draft.preview.sections.find((s: any) => s.key === 'FIRST_PAGE').blocks[0].lines;
      expect(first.length).toBeGreaterThan(0);
      for (const line of first) expect(line.source).toBeTruthy();
      expect(JSON.stringify(first)).not.toMatch(/normal|abnormal|high|low|concern|risk|should|likely/i);
    });

    it('lists each record once across sections, and says where else it counts', async () => {
      const { her } = await withRecords();
      const draft = (await create(her, { sections: ['FIRST_PAGE', 'CYCLES', 'SYMPTOMS', 'MEDICATIONS', 'CONDITIONS', 'TIMELINE'] }).expect(201)).body;
      const seen = new Map<string, number>();
      for (const section of draft.preview.sections.filter((s: any) => s.key !== 'FIRST_PAGE')) for (const b of section.blocks) for (const item of b.type === 'table' ? b.rows : []) seen.set(`${item.source.table}:${item.source.id}`, (seen.get(`${item.source.table}:${item.source.id}`) ?? 0) + 1);
      expect([...seen.values()].every((n) => n === 1)).toBe(true);
      expect(seen.size).toBeGreaterThan(3);
    });

    it('says plainly when a section has nothing, and never "none"', async () => {
      const her = await woman();
      const draft = (await create(her, { sections: ['FIRST_PAGE', 'CYCLES', 'LABS', 'ALLERGIES'] }).expect(201)).body;
      for (const key of ['CYCLES', 'LABS', 'ALLERGIES']) {
        const section = draft.preview.sections.find((s: any) => s.key === key);
        expect(section.blocks[0]).toMatchObject({ type: 'note', code: 'NOTHING_RECORDED' });
      }
    });

    it('keeps out pregnancy records that ended otherwise than in a birth unless she chose them', async () => {
      const her = await woman();
      await db().pregnancy.create({ data: { userId: her.userId, status: 'ENDED', startedOn: new Date('2026-09-01'), startedPrecision: 'DAY', endedOn: new Date('2026-11-01'), endedPrecision: 'DAY', outcome: 'MISCARRIAGE', outcomeBasis: 'STATED', ...WORKFLOW_PROVENANCE.patientStructuredEntry } });
      const without = (await create(her, { purpose: 'PREGNANCY' }).expect(201)).body;
      const rows = (draft: any) => draft.preview.sections.find((s: any) => s.key === 'PREGNANCY').blocks.filter((b: any) => b.type === 'table').flatMap((b: any) => b.rows);
      expect(rows(without)).toEqual([]);
      const withLoss = (await create(her, { purpose: 'PREGNANCY', includeLoss: true }).expect(201)).body;
      expect(rows(withLoss)).toHaveLength(1);
      expect(withLoss.preview.sections.find((s: any) => s.key === 'PREGNANCY').blocks.some((b: any) => b.code === 'NOT_RECORDED_YET')).toBe(true);
    });

    it('refuses what is not known, too many questions, and a bad date', async () => {
      const her = await woman();
      await create(her, { purpose: 'GOSSIP' }).expect(400);
      await create(her, { sections: ['JOURNAL'] }).expect(400);
      await create(her, { questions: Array.from({ length: 11 }, (_, i) => `q${i}`) }).expect(400);
      await create(her, { from: 'last year' }).expect(400);
    });

    it('prints her words safely: a NUL is refused, other control and direction marks become spaces, length is capped, nothing analysed', async () => {
      const her = await woman();
      await create(her, { reason: 'back\u0000ache' }).expect(400);
      await create(her, { reason: 'x'.repeat(2001) }).expect(400);
      const fine = (await create(her, { reason: 'back\u0007ache\u202e again', questions: ['a'.repeat(300)] }).expect(201)).body;
      const lines = fine.preview.sections.find((s: any) => s.key === 'HER_WORDS').blocks[0].lines;
      expect(lines[0].text).toBe('back ache again');
      expect(lines[1].text).toHaveLength(300);
    });

    it('is hers alone: every route for another woman\'s draft is "not found"', async () => {
      const { her } = await withRecords();
      const other = await woman();
      const draft = (await create(her).expect(201)).body;
      await http().get(`/reports/${draft.id}`).set(other.auth).expect(404);
      await http().put(`/reports/${draft.id}`).set(other.auth).send({ expectedVersion: 1 }).expect(404);
      await http().get(`/reports/${draft.id}/preview.pdf`).set(other.auth).expect(404);
      await http().post(`/reports/${draft.id}/approve`).set(other.auth).send({ modelHash: draft.modelHash }).expect(404);
      await http().delete(`/reports/${draft.id}`).set(other.auth).expect(404);
      expect((await http().get('/reports').set(other.auth).expect(200)).body.drafts).toEqual([]);
    });
  });

  describe('cutting from the preview (CLN-040)', () => {
    it('removes an item and a section, and restoring brings back exactly the same content', async () => {
      const { her } = await withRecords();
      const draft = (await create(her).expect(201)).body;
      const symptomKey = keysOf(draft.preview).find((k) => k.startsWith('SymptomEntry:'))!;
      const removed = (await http().put(`/reports/${draft.id}`).set(her.auth).send({ expectedVersion: 1, remove: [symptomKey, 'section:MEDICATIONS'] }).expect(200)).body;
      expect(removed.version).toBe(2);
      expect(removed.modelHash).not.toBe(draft.modelHash);
      expect(keysOf(removed.preview)).not.toContain(symptomKey);
      expect(removed.preview.sections.map((s: any) => s.key)).not.toContain('MEDICATIONS');
      const restored = (await http().put(`/reports/${draft.id}`).set(her.auth).send({ expectedVersion: 2, restore: [symptomKey, 'section:MEDICATIONS'] }).expect(200)).body;
      expect(restored.modelHash).toBe(draft.modelHash);
    });

    it('changes her words, her range and her language, each making new content', async () => {
      const { her } = await withRecords();
      const draft = (await create(her).expect(201)).body;
      const v2 = (await http().put(`/reports/${draft.id}`).set(her.auth).send({ expectedVersion: 1, reason: 'a new reason', language: 'hi', includeIdentity: false }).expect(200)).body;
      expect(v2.preview.language).toBe('hi');
      expect(v2.preview.identity).toBeNull();
      expect(v2.preview.herWords.reason).toBe('a new reason');
      await http().put(`/reports/${draft.id}`).set(her.auth).send({ expectedVersion: 2, language: 'fr' }).expect(400);
    });

    it('refuses a change made on a stale version', async () => {
      const { her } = await withRecords();
      const draft = (await create(her).expect(201)).body;
      await http().put(`/reports/${draft.id}`).set(her.auth).send({ expectedVersion: 1, reason: 'x' }).expect(200);
      await http().put(`/reports/${draft.id}`).set(her.auth).send({ expectedVersion: 1, reason: 'y' }).expect(409);
    });

    it('gives a draft PDF marked as a draft, made from what she sees, and never kept', async () => {
      const { her } = await withRecords();
      const draft = (await create(her).expect(201)).body;
      const pdf = await http().get(`/reports/${draft.id}/preview.pdf`).set(her.auth).buffer(true).parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', (c: Buffer) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); }).expect(200);
      expect(pdf.headers['content-type']).toContain('application/pdf');
      expect(pdf.headers['cache-control']).toContain('no-store');
      const read = await readPdf(pdf.body as Buffer);
      expect(read.text).toContain('DRAFT: not approved');
      expect(await db().reportArtefact.count({ where: { userId: her.userId } })).toBe(0);
    });
  });

  describe('approving the exact content, and the copy that is kept', () => {
    it('refuses an approval of content that is not what she looked at, and a stale version', async () => {
      const { her } = await withRecords();
      const draft = (await create(her).expect(201)).body;
      const refused = await http().post(`/reports/${draft.id}/approve`).set(her.auth).send({ modelHash: 'a'.repeat(64) }).expect(409);
      expect(refused.body.error).toBe('REPORT_CHANGED');
      await http().post(`/reports/${draft.id}/approve`).set(her.auth).send({ modelHash: 'not-a-hash' }).expect(400);
      await http().post(`/reports/${draft.id}/approve`).set(her.auth).send({ modelHash: draft.modelHash, expectedVersion: 9 }).expect(409);
      expect((await db().reportDraft.findUnique({ where: { id: draft.id } })).status).toBe('DRAFT');
    });

    it('approves, renders and keeps a PDF whose text is what she approved, with every promised mark', async () => {
      const { her } = await withRecords();
      const draft = (await create(her, { reason: 'తలనొప్పి మళ్లీ వచ్చింది', questions: ['Should we change my medicine?'] }).expect(201)).body;
      const symptomKey = keysOf(draft.preview).find((k) => k.startsWith('SymptomEntry:'))!;
      const cut = (await http().put(`/reports/${draft.id}`).set(her.auth).send({ expectedVersion: 1, remove: [symptomKey] }).expect(200)).body;
      const approved = (await http().post(`/reports/${draft.id}/approve`).set(her.auth).send({ modelHash: cut.modelHash }).expect(200)).body;
      expect(approved.status).toBe('APPROVED');
      expect((await http().post(`/reports/${draft.id}/approve`).set(her.auth).send({ modelHash: cut.modelHash }).expect(200)).body.approvedHash).toBe(cut.modelHash);
      await http().put(`/reports/${draft.id}`).set(her.auth).send({ expectedVersion: approved.version, reason: 'changed after' }).expect(409);
      expect(await reports.render(draft.id)).toBe('READY');
      const artefact = (await http().get('/reports').set(her.auth).expect(200)).body.reports[0];
      expect(artefact).toMatchObject({ purpose: 'APPOINTMENT', language: 'en', modelHash: cut.modelHash });
      const pdf = await http().get(`/reports/artefacts/${artefact.id}/download`).set(her.auth).buffer(true).parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', (c: Buffer) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); }).expect(200);
      expect(pdf.headers['content-disposition']).toMatch(/attachment; filename="femme-summary-/);
      expect(pdf.headers['cache-control']).toContain('no-store');
      const body = pdf.body as Buffer;
      expect(body.subarray(0, 5).toString()).toBe('%PDF-');
      const { createHash } = await import('node:crypto');
      expect(createHash('sha256').update(body).digest('hex')).toBe(artefact.pdfSha256);
      const read = await readPdf(body);
      expect(read.pageCount).toBe(artefact.pageCount);
      expect(read.title).toBe('Health summary for a visit');
      expect(read.text).toContain('Prepared by the patient from her own FEMME records. Not a medical record. Not reviewed by a clinician.');
      expect(read.text).toContain(draft.id.slice(0, 10));
      expect(read.text).toContain(cut.modelHash.slice(0, 12));
      expect(read.text).toContain('Should we change my medicine?');
      // Indian-script words are drawn in the right shape; extracting them as text can reorder vowel signs, so the check is that the script is there
      expect(read.text).toMatch(/[\u0C00-\u0C7F]{4,}/);
      expect(read.text).toContain('Where each line comes from');
      expect(read.text).not.toContain('Synthetic headache');
      expect(read.text).toContain('Synthetic medicine');
      expect(read.text).not.toContain('DRAFT: not approved');
      expect(read.text).not.toMatch(/\bnormal\b(?! \.)(?!.*does not say)/i);
      // the content was removed from the database once it was rendered
      expect((await db().reportDraft.findUnique({ where: { id: draft.id } })).model).toBeNull();
    });

    it('keeps the approved copy exactly as it was when a record is corrected afterwards, and a new report shows the correction', async () => {
      const { her, symptom } = await withRecords();
      const first = await create(her).expect(201);
      const artefact = await finish(her, first.body.id);
      const download = async () => ((await http().get(`/reports/artefacts/${artefact.id}/download`).set(her.auth).buffer(true).parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', (c: Buffer) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); }).expect(200)).body as Buffer);
      const before = await download();
      await http().patch(`/health/symptoms/${symptom.id}`).set(her.auth).send({ name: 'Corrected name', expectedRevision: symptom.revision }).expect(200);
      expect((await download()).equals(before)).toBe(true);
      const second = (await create(her).expect(201)).body;
      expect(JSON.stringify(second.preview)).toContain('Corrected name');
      expect(JSON.stringify(first.body.preview)).not.toContain('Corrected name');
      expect(second.modelHash).not.toBe(first.body.modelHash);
    });

    it('refuses to render content that is not what was approved, and leaves nothing behind', async () => {
      const { her } = await withRecords();
      const draft = (await create(her).expect(201)).body;
      await http().post(`/reports/${draft.id}/approve`).set(her.auth).send({ modelHash: draft.modelHash }).expect(200);
      await db().$executeRawUnsafe(`UPDATE "ReportDraft" SET "model" = jsonb_set("model", '{herWords,reason}', '"tampered"') WHERE "id" = '${draft.id}'`);
      expect(await reports.render(draft.id)).toBe('FAILED');
      expect(await db().reportDraft.findUnique({ where: { id: draft.id } })).toMatchObject({ status: 'FAILED', failureCode: 'CONTENT_NOT_APPROVED' });
      expect(await db().reportArtefact.count({ where: { userId: her.userId } })).toBe(0);
    });

    it('leaves no report and no file when keeping it fails, and renders each approval once', async () => {
      const { her } = await withRecords();
      const draft = (await create(her).expect(201)).body;
      await http().post(`/reports/${draft.id}/approve`).set(her.auth).send({ modelHash: draft.modelHash }).expect(200);
      const spy = vi.spyOn(app.get(LocalPrivateStorageService), 'storeReport').mockRejectedValueOnce(new Error('disk full'));
      expect(await reports.render(draft.id)).toBe('FAILED');
      spy.mockRestore();
      expect(await db().reportArtefact.count({ where: { userId: her.userId } })).toBe(0);
      expect((await db().reportDraft.findUnique({ where: { id: draft.id } })).failureCode).toBe('RENDER_FAILED');
      expect(await reports.render(draft.id)).toBe('SKIPPED');
    });

    it('is in her own language when she chose it, with her words in their own script', async () => {
      const { her } = await withRecords();
      const draft = (await create(her, { language: 'hi', reason: 'ಮುಟ್ಟು ತಡವಾಗಿದೆ' }).expect(201)).body;
      const artefact = await finish(her, draft.id);
      const read = await readPdf((await http().get(`/reports/artefacts/${artefact.id}/download`).set(her.auth).buffer(true).parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', (c: Buffer) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); }).expect(200)).body as Buffer);
      expect(read.text).toMatch(/[\u0900-\u097F]{8,}/);
      expect(read.text).toMatch(/[\u0C80-\u0CFF]{3,}/);
      expect(read.text).not.toContain('Health summary for a visit');
      expect(read.text).toContain('Synthetic medicine');
    });

    it('gives only its owner the file, checks it against its checksum, and tells her when it is damaged', async () => {
      const { her } = await withRecords();
      const other = await woman();
      const artefact = await finish(her, (await create(her).expect(201)).body.id);
      await http().get(`/reports/artefacts/${artefact.id}/download`).set(other.auth).expect(404);
      await http().get(`/reports/artefacts/${artefact.id}/download`).expect(401);
      const row = await db().reportArtefact.findUnique({ where: { id: artefact.id } });
      const { LocalPrivateStorageService: Storage } = await import('../src/modules/private-storage/local-private-storage.service.js');
      const spy = vi.spyOn(app.get(Storage), 'openReportStream').mockResolvedValueOnce((await import('node:stream')).Readable.from([Buffer.from('%PDF-damaged')]));
      const refused = await http().get(`/reports/artefacts/${artefact.id}/download`).set(her.auth).expect(409);
      expect(refused.body.error).toBe('REPORT_DAMAGED');
      spy.mockRestore();
      expect(row.userId).toBe(her.userId);
    });

    it('can never be changed once made, in the database itself', async () => {
      const { her } = await withRecords();
      const artefact = await finish(her, (await create(her).expect(201)).body.id);
      for (const set of [`"pdfSha256" = '${'b'.repeat(64)}'`, `"modelHash" = '${'c'.repeat(64)}'`, `"storageKey" = 'reports/other.pdf'`, `"sizeBytes" = 5`, `"pageCount" = 3`]) {
        await expect(db().$executeRawUnsafe(`UPDATE "ReportArtefact" SET ${set} WHERE "id" = '${artefact.id}'`), set).rejects.toThrow();
      }
      await expect(db().$executeRawUnsafe(`UPDATE "ReportDraft" SET "status" = 'APPROVED' WHERE "id" = (SELECT "id" FROM "ReportDraft" WHERE "userId" = '${her.userId}' AND "status" = 'READY' LIMIT 1) AND false`)).resolves.toBeDefined();
      await expect(db().$executeRawUnsafe(`INSERT INTO "ReportDraft" ("id","userId","purpose","status","selection","expiresAt","updatedAt") VALUES ('bad-${Date.now()}','${her.userId}','APPOINTMENT','APPROVED','{}'::jsonb, now() + interval '1 day', now())`)).rejects.toThrow();
    });
  });

  describe('time, deletion and limits', () => {
    it('lets a draft past its time lose its content, and refuses to approve it', async () => {
      const { her } = await withRecords();
      const draft = (await create(her).expect(201)).body;
      await db().reportDraft.update({ where: { id: draft.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
      const after = (await http().get(`/reports/${draft.id}`).set(her.auth).expect(200)).body;
      expect(after).toMatchObject({ status: 'EXPIRED', preview: null });
      await http().post(`/reports/${draft.id}/approve`).set(her.auth).send({ modelHash: draft.modelHash }).expect(409);
      const another = (await create(her).expect(201)).body;
      await db().reportDraft.update({ where: { id: another.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
      expect(await reports.expireDrafts()).toBeGreaterThanOrEqual(1);
      expect((await db().reportDraft.findUnique({ where: { id: another.id } })).model).toBeNull();
    });

    it('discards a draft, and deletes a finished report with its file queued for removal', async () => {
      const { her } = await withRecords();
      const draft = (await create(her).expect(201)).body;
      await http().delete(`/reports/${draft.id}`).set(her.auth).expect(204);
      await http().get(`/reports/${draft.id}`).set(her.auth).expect(404);
      const artefact = await finish(her, (await create(her).expect(201)).body.id);
      const row = await db().reportArtefact.findUnique({ where: { id: artefact.id } });
      await http().delete(`/reports/artefacts/${artefact.id}`).set(her.auth).expect(204);
      expect(await db().reportArtefact.count({ where: { id: artefact.id } })).toBe(0);
      expect(await db().outboxEvent.count({ where: { dedupeKey: `report-${artefact.id}` } })).toBe(1);
      expect(row.storageKey).toMatch(/^reports\/.+\.pdf$/);
    });

    it('holds at most twenty reports in progress', async () => {
      const her = await woman();
      for (let i = 0; i < 20; i += 1) await create(her, { sections: ['FIRST_PAGE'] }).expect(201);
      await create(her, { sections: ['FIRST_PAGE'] }).expect(409);
    });

    it('takes everything of hers with her account', async () => {
      const { her } = await withRecords();
      await finish(her, (await create(her).expect(201)).body.id);
      await create(her).expect(201);
      await db().user.delete({ where: { id: her.userId } });
      expect(await db().reportDraft.count({ where: { userId: her.userId } })).toBe(0);
      expect(await db().reportArtefact.count({ where: { userId: her.userId } })).toBe(0);
    });
  });
});
