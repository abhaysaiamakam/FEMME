import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { DATA_RIGHTS_REGISTRY } from '../src/modules/data-rights/data-rights.registry.js';
import { EXPORT_PAGE } from '../src/modules/data-rights/export/export.constants.js';
import { EXPORT_TABLES } from '../src/modules/data-rights/export/export-tables.js';
import { LocalPrivateStorageService } from '../src/modules/private-storage/local-private-storage.service.js';
import { getPrivateStorageRoot, getPrivateStorageStagingDirectory } from '../src/modules/private-storage/private-storage.constants.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { seedEveryTable } from './helpers/every-table.js';
import { enrolMfa } from './helpers/mfa-flow.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';

/**
 * M2.7 stage B (DAT-003 to DAT-006, IDN-105, D5, D6, D24): her export. A row in every table, another person's rows
 * beside them, and the archive opened with the system's own unzip. Synthetic data.
 */
describe('data export (e2e, M2.7 stage B)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const policies: string[] = [];
  const folders: string[] = [];
  const http = () => request(app.getHttpServer());

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { ...created, token: (await login(app, created)).accessToken };
  };
  type Her = Awaited<ReturnType<typeof account>>;
  const auth = (her: Her) => ({ Authorization: `Bearer ${her.token}` });
  const ask = (her: Her, body: Record<string, unknown> = {}) => http().post('/data-rights/exports').set(auth(her)).send({ scope: 'ALL', password: her.password, ...body });
  const download = (her: Her, id: string, password: string | null = her.password) =>
    http()
      .post(`/data-rights/exports/${id}/download`)
      .set(auth(her))
      .send(password === null ? {} : { password })
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      });
  /** The job runs on the real queue. */
  const finished = async (her: Her, id: string) => {
    for (let i = 0; i < 300; i += 1) {
      const body = (await http().get(`/data-rights/exports/${id}`).set(auth(her)).expect(200)).body;
      if (!['REQUESTED', 'RUNNING'].includes(body.status)) return body;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('the export did not finish');
  };
  /** Downloads and unpacks with the operating system's unzip; returns every file. */
  const unpacked = async (her: Her, id: string) => {
    const response = await download(her, id).expect(200);
    const folder = mkdtempSync(join(tmpdir(), 'femme-export-test-'));
    folders.push(folder);
    const archive = join(folder, 'export.zip');
    writeFileSync(archive, response.body as Buffer);
    const out = join(folder, 'out');
    execFileSync('unzip', ['-q', archive, '-d', out]);
    const files = new Map<string, Buffer>();
    const walk = (directory: string, prefix: string) => {
      for (const name of readdirSync(directory)) {
        const path = join(directory, name);
        if (statSync(path).isDirectory()) walk(path, `${prefix}${name}/`);
        else files.set(`${prefix}${name}`, readFileSync(path));
      }
    };
    walk(out, '');
    return { files, archive: response.body as Buffer, headers: response.headers };
  };
  const json = (files: Map<string, Buffer>, path: string) => JSON.parse(files.get(path)!.toString('utf8')) as any;
  const sha = (value: Buffer) => createHash('sha256').update(value).digest('hex');
  const storedExports = () => {
    try {
      return readdirSync(join(getPrivateStorageRoot(), 'exports'));
    } catch {
      return [];
    }
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 120_000);

  afterAll(async () => {
    for (const folder of folders) rmSync(folder, { recursive: true, force: true });
    // removing an account does not yet remove its export files (stage D), so the test removes its own
    for (const row of await prisma.exportRequest.findMany({ where: { userId: { in: users }, artefactKey: { not: null } } })) {
      await app.get(LocalPrivateStorageService).deleteExport(row.artefactKey!);
    }
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.consentPolicy.deleteMany({ where: { id: { in: policies } } });
    await removeTestStaff(prisma);
    await app.close();
  });

  it('every table that belongs in the export has a way of being read, and no other', () => {
    const included = Object.entries(DATA_RIGHTS_REGISTRY).filter(([, entry]) => entry.export === 'INCLUDED').map(([table]) => table);
    expect(Object.keys(EXPORT_TABLES).sort()).toEqual(included.sort());
  });

  describe('everything', () => {
    let her: Her;
    let other: Her;
    let hers: Awaited<ReturnType<typeof seedEveryTable>>;
    let theirs: Awaited<ReturnType<typeof seedEveryTable>>;
    let ready: any;
    let result: Awaited<ReturnType<typeof unpacked>>;
    const tag = `HERS${randomUUID().slice(0, 8)}`;
    const otherTag = `THEIRS${randomUUID().slice(0, 8)}`;

    beforeAll(async () => {
      her = await account();
      other = await account();
      hers = await seedEveryTable(app, prisma, her.userId, other.userId, tag);
      theirs = await seedEveryTable(app, prisma, other.userId, her.userId, otherTag, { relations: false });
      policies.push(hers.policyId, theirs.policyId);
      const created = (await ask(her).expect(202)).body;
      expect(created).toMatchObject({ scope: 'ALL', status: 'REQUESTED' });
      ready = await finished(her, created.id);
      expect(ready).toMatchObject({ status: 'READY', failureCode: null });
      result = await unpacked(her, ready.id);
    }, 120_000);

    it('holds a row of hers from every table, as JSON and as CSV', () => {
      for (const table of Object.keys(EXPORT_TABLES)) {
        const rows = json(result.files, `data/${table}.json`) as unknown[];
        expect(rows.length, table).toBeGreaterThan(0);
        const csv = result.files.get(`data/${table}.csv`)!.toString('utf8').split('\r\n');
        expect(csv.length, `${table} csv`).toBeGreaterThanOrEqual(3);
      }
    });

    it('lists every file with its size and hash, and says what the files mean', () => {
      const manifest = json(result.files, 'manifest.json');
      expect(manifest).toMatchObject({ schemaVersion: 1, scope: 'ALL', filters: null });
      expect(manifest.files.map((file: { path: string }) => file.path).sort()).toEqual([...result.files.keys()].filter((path) => path !== 'manifest.json').sort());
      for (const file of manifest.files as Array<{ path: string; sha256: string; bytes: number; records?: number }>) {
        const content = result.files.get(file.path)!;
        expect([sha(content), content.length], file.path).toEqual([file.sha256, file.bytes]);
        if (file.path.startsWith('data/') && file.path.endsWith('.json')) expect(json(result.files, file.path)).toHaveLength(file.records!);
      }
      expect(result.files.get('SCHEMA.md')!.toString()).toContain('data/JournalEntry');
      expect(sha(result.archive)).toBe(ready.sha256);
      expect(result.archive.length).toBe(ready.sizeBytes);
      expect(result.headers['content-type']).toBe('application/zip');
      expect(result.headers['cache-control']).toContain('no-store');
    });

    it('includes her original document byte for byte', () => {
      expect(result.files.get(`documents/${hers.documentId}.pdf`)!.equals(hers.documentBytes)).toBe(true);
      expect([...result.files.keys()].filter((path) => path.startsWith('documents/'))).toHaveLength(1);
    });

    it('includes the photographs she kept in a pregnancy, byte for byte as stored (M12.2)', async () => {
      const photo = await prisma.pregnancyPhoto.findUniqueOrThrow({ where: { id: hers.photoId } });
      const stored = await app.get(LocalPrivateStorageService).openReadStream(photo.storageKey);
      const chunks: Buffer[] = [];
      for await (const chunk of stored) chunks.push(chunk as Buffer);
      expect(result.files.get(`photos/${hers.photoId}.jpg`)!.equals(Buffer.concat(chunks))).toBe(true);
      expect([...result.files.keys()].filter((path) => path.startsWith('photos/'))).toHaveLength(1);
    });

    it('holds nothing of another person, and no secret', async () => {
      const everything = Buffer.concat([...result.files.values()]).toString('utf8');
      const user = await prisma.user.findUniqueOrThrow({ where: { id: her.userId } });
      for (const absent of [otherTag, other.userId, other.email, theirs.documentId, theirs.keptId, user.passwordHash, her.password, hers.storageKey, 'OTHERPERSONWORDS', 'THEIRRECORDID', 'SECRETAGENT', '203.0.113.9', 'METADATAWORD', '@export.test']) {
        expect(everything.includes(absent), absent).toBe(false);
      }
      for (const [path, content] of result.files) {
        if (!path.startsWith('data/') || !path.endsWith('.json')) continue;
        for (const row of JSON.parse(content.toString()) as Array<Record<string, unknown>>) {
          for (const column of ['passwordHash', 'storageKey', 'reviewedById', 'decidedById', 'recipientId', 'ownerId', 'legacyBackfill', 'actorId', 'undoneById', 'ipAddress', 'userAgent', 'metadata_of_audit']) {
            expect(Object.keys(row), `${path} ${column}`).not.toContain(column);
          }
          if ('userId' in row) expect(row.userId, path).toBe(her.userId);
        }
      }
    });

    it('shows access she gave and received, and her access history without other people', () => {
      const shares = json(result.files, 'data/SharePermission.json') as any[];
      expect(shares.map((row) => row.direction).sort((a, b) => a.localeCompare(b))).toEqual(['GIVEN', 'RECEIVED']);
      expect(shares.find((row) => row.direction === 'GIVEN').purposeDescription).toBe(`given ${tag}`);
      expect(shares.find((row) => row.direction === 'RECEIVED')).not.toHaveProperty('purposeDescription');
      const history = (json(result.files, 'data/AuditEvent.json') as any[]).filter((row) => row.resourceType === 'SYNTHETIC');
      const byText = (a: unknown, b: unknown) => JSON.stringify(a).localeCompare(JSON.stringify(b));
      expect(history.map((row) => [row.by, row.resourceId]).sort(byText)).toEqual([['ANOTHER_USER', `read-by-other-${tag}`], ['YOU', `mine-${tag}`], ['YOU', null]].sort(byText));
      for (const row of history) expect(Object.keys(row).sort()).toEqual(['action', 'by', 'id', 'occurredAt', 'resourceId', 'resourceType']);
    });

    it('keeps values exact, never turns a month or a year into a day, and keeps earlier versions the same way', () => {
      const condition = json(result.files, 'data/MedicalCondition.json')[0];
      expect(condition).toMatchObject({ diagnosedOn: '2020-05', diagnosedPrecision: 'MONTH' });
      expect(json(result.files, 'data/HealthEvent.json')[0]).toMatchObject({ occurredOn: '2024', occurredPrecision: 'YEAR' });
      const revisions = json(result.files, 'data/RecordRevision.json') as any[];
      expect(revisions.find((row) => row.recordTable === 'MedicalCondition').snapshot).toMatchObject({ diagnosedOn: '2020-05', diagnosedPrecision: 'MONTH' });
      expect(result.files.get('data/Measurement.json')!.toString()).toMatch(/"value": ?60\.1234[,}]/);
      expect(json(result.files, 'data/CycleRecord.json')[0].periodStart).toBe('2026-03-01');
      expect(json(result.files, 'data/FindingRulePin.json')[0]).toMatchObject({ ruleKey: hers.ruleKey, ruleVersion: 1 });
    });

    it('keeps a set-aside record, marked, with the decision', () => {
      const symptoms = json(result.files, 'data/SymptomEntry.json') as any[];
      expect(symptoms.find((row) => row.id === hers.asideId).duplicateOfId).toBe(hers.keptId);
      expect(json(result.files, 'data/DuplicateDecision.json')[0]).toMatchObject({ choice: 'SAME_THING', keptId: hers.keptId });
    });

    it('neutralises spreadsheet formulas in CSV only', () => {
      expect(json(result.files, 'data/MedicalCondition.json')[0].name).toBe(`+SUM(1) ${tag}`);
      expect(result.files.get('data/MedicalCondition.csv')!.toString()).toContain(`"'+SUM(1) ${tag}"`);
      const revisions = result.files.get('data/RecordRevision.csv')!.toString();
      expect(revisions).not.toMatch(/(^|,)[=+@]/m);
    });

    it('is hers alone: another account, or none, cannot see, download or remove it', async () => {
      await http().get(`/data-rights/exports/${ready.id}`).set(auth(other)).expect(404);
      await download(other, ready.id).expect(404);
      await http().delete(`/data-rights/exports/${ready.id}`).set(auth(other)).expect(404);
      expect((await http().get('/data-rights/exports').set(auth(other)).expect(200)).body.data).toEqual([]);
      await http().get('/data-rights/exports').expect(401);
      await http().post('/data-rights/exports').send({ scope: 'ALL' }).expect(401);
    });

    it('is audited by ids, with her as subject, and the job carries one id', async () => {
      const events = await prisma.auditEvent.findMany({ where: { resourceType: 'DATA_EXPORT', resourceId: ready.id }, orderBy: { occurredAt: 'asc' } });
      expect(events.map((event) => (event.metadata as { operation: string }).operation)).toEqual(['export_requested', 'export_ready', 'export_downloaded']);
      expect(events.every((event) => event.subjectId === her.userId)).toBe(true);
      expect(JSON.stringify(events)).not.toContain(tag);
      const message = await prisma.outboxEvent.findFirstOrThrow({ where: { type: 'export.requested', dedupeKey: ready.id } });
      expect(message.payload).toEqual({ exportId: ready.id });
    });

    it('asks for her password again before a download, and refuses a wrong one', async () => {
      for (const password of [null, 'wrong-password-123']) {
        const refused = await download(her, ready.id, password).expect(401);
        expect(JSON.parse((refused.body as Buffer).toString()).error).toBe('PASSWORD_INVALID');
      }
    });

    it('can be removed, with its file; it then cannot be downloaded', async () => {
      const before = storedExports().length;
      const removed = (await http().delete(`/data-rights/exports/${ready.id}`).set(auth(her)).expect(200)).body;
      expect(removed.status).toBe('CANCELLED');
      expect(storedExports()).toHaveLength(before - 1);
      await download(her, ready.id).expect(409);
      await http().delete(`/data-rights/exports/${ready.id}`).set(auth(her)).expect(200);
    });
  });

  it('refuses to start without her password, and with a wrong one; nothing is created', async () => {
    const her = await account();
    for (const password of [undefined, 'wrong-password-123']) {
      const refused = await ask(her, { password }).expect(401);
      expect(refused.body.error).toBe('PASSWORD_INVALID');
    }
    expect(await prisma.exportRequest.count({ where: { userId: her.userId } })).toBe(0);
    const denials = await prisma.auditEvent.findMany({ where: { subjectId: her.userId, resourceType: 'DATA_EXPORT', action: 'ACCESS_DENIED' } });
    expect(denials).toHaveLength(2);
    expect(JSON.stringify(denials)).not.toContain('wrong-password');
  });

  it('with a second factor, needs a recent check instead of the password', async () => {
    const her = await account();
    await enrolMfa(app, prisma, her, her.token);
    await prisma.authSession.updateMany({ where: { userId: her.userId }, data: { mfaVerifiedAt: new Date(Date.now() - 60 * 60_000) } });
    const refused = await ask(her).expect(403);
    expect(refused.body.error).toBe('MFA_STEP_UP_REQUIRED');
    await download(her, 'anything').expect(403);
    await prisma.authSession.updateMany({ where: { userId: her.userId }, data: { mfaVerifiedAt: new Date() } });
    const created = (await ask(her, { password: undefined }).expect(202)).body;
    expect((await finished(her, created.id)).status).toBe('READY');
  });

  it('allows one export at a time; a retried request is the same export', async () => {
    const her = await account();
    // held back from the worker, so that it stays requested
    const waiting = await prisma.exportRequest.create({ data: { userId: her.userId, requestedById: her.userId, scope: 'ALL' } });
    const second = await ask(her).expect(409);
    expect(second.body.error).toBe('EXPORT_ALREADY_IN_PROGRESS');
    await http().delete(`/data-rights/exports/${waiting.id}`).set(auth(her)).expect(200);

    const key = randomUUID();
    const first = (await ask(her).set('Idempotency-Key', key).expect(202)).body;
    const again = (await ask(her).set('Idempotency-Key', key).expect(202)).body;
    expect(again.id).toBe(first.id);
    expect(await prisma.exportRequest.count({ where: { userId: her.userId } })).toBe(2);
    await ask(her, { scope: 'MEDICATIONS' }).set('Idempotency-Key', key).expect(422);
    await finished(her, first.id);
  });

  it('expires after a day: no download, and the file is removed', async () => {
    const her = await account();
    const created = (await ask(her).expect(202)).body;
    const ready = await finished(her, created.id);
    const lifetime = new Date(ready.expiresAt).getTime() - Date.now();
    expect(lifetime).toBeGreaterThan(23.9 * 3_600_000);
    expect(lifetime).toBeLessThanOrEqual(24 * 3_600_000);
    const files = storedExports().length;
    await prisma.exportRequest.update({ where: { id: ready.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await http().get(`/data-rights/exports/${ready.id}`).set(auth(her)).expect(200)).body.status).toBe('EXPIRED');
    await download(her, ready.id).expect(410);
    expect(storedExports()).toHaveLength(files - 1);
    expect(await prisma.exportRequest.findUniqueOrThrow({ where: { id: ready.id } })).toMatchObject({ status: 'EXPIRED', artefactKey: null });
  });

  it.each([
    ['DOCUMENT_UNAVAILABLE', (path: string) => rmSync(path)],
    ['DOCUMENT_CHECKSUM_MISMATCH', (path: string) => writeFileSync(path, 'changed on disk')],
  ])('fails cleanly with %s, leaving no file behind', async (code, damage) => {
    const her = await account();
    const other = await account();
    const seeded = await seedEveryTable(app, prisma, her.userId, other.userId, `F${randomUUID().slice(0, 6)}`);
    policies.push(seeded.policyId);
    damage(join(getPrivateStorageRoot(), seeded.storageKey));
    const files = storedExports().length;
    const created = (await ask(her).expect(202)).body;
    expect(await finished(her, created.id)).toMatchObject({ status: 'FAILED', failureCode: code, expiresAt: null });
    expect(storedExports()).toHaveLength(files);
    expect(readdirSync(getPrivateStorageStagingDirectory()).filter((name) => name.startsWith('export-'))).toEqual([]);
    await download(her, created.id).expect(409);
  }, 60_000);

  it('a timeline export holds what the filtered timeline shows', async () => {
    const her = await account();
    const other = await account();
    const seeded = await seedEveryTable(app, prisma, her.userId, other.userId, `T${randomUUID().slice(0, 6)}`);
    policies.push(seeded.policyId);
    const shown = (await http().get('/health/timeline?domains=symptoms&limit=100').set(auth(her)).expect(200)).body.data.map((item: { id: string }) => item.id);
    const created = (await ask(her, { scope: 'TIMELINE', filters: { domains: ['symptoms'] } }).expect(202)).body;
    await finished(her, created.id);
    const { files } = await unpacked(her, created.id);
    expect([...files.keys()].sort()).toEqual(['SCHEMA.md', 'manifest.json', 'timeline.csv', 'timeline.json']);
    expect(json(files, 'timeline.json').map((item: { id: string }) => item.id)).toEqual(shown);
    expect(shown).toHaveLength(1); // the set-aside symptom is not on the timeline
    expect(json(files, 'manifest.json').filters).toMatchObject({ domains: ['symptoms'] });
  });

  it('a timeline export honours a date range and a type (DAT-005)', async () => {
    const her = await account();
    for (const periodStart of ['2026-01-05', '2026-02-05', '2026-03-05']) await http().post('/health/cycles').set(auth(her)).send({ periodStart }).expect(201);
    await http().post('/health/symptoms').set(auth(her)).send({ name: 'Synthetic headache', startedAt: '2026-02-10T08:00:00Z' }).expect(201);
    const filters = { from: '2026-02-01', to: '2026-02-28', types: ['CYCLE_RECORD'] };
    const shown = (await http().get('/health/timeline?from=2026-02-01&to=2026-02-28&types=CYCLE_RECORD&limit=100').set(auth(her)).expect(200)).body.data.map((item: { id: string }) => item.id);
    expect(shown).toHaveLength(1);
    const created = (await ask(her, { scope: 'TIMELINE', filters }).expect(202)).body;
    await finished(her, created.id);
    const { files } = await unpacked(her, created.id);
    expect(json(files, 'timeline.json').map((item: { id: string }) => item.id)).toEqual(shown);
  });

  it('a large timeline export holds every page, dated and undated, and writes few audit entries', async () => {
    const her = await account();
    const provenance = { source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' } as const;
    await prisma.symptomEntry.createMany({
      data: Array.from({ length: 1_230 }, (_value, i) => ({
        userId: her.userId, ...provenance, name: 'Synthetic',
        // many share a moment, so pages break inside ties; some have no known date
        ...(i % 100 === 0 ? { startedPrecision: 'UNKNOWN' as const } : { startedOn: new Date(Date.UTC(2020, 0, 1 + (i % 7))), startedPrecision: 'DAY' as const }),
      })),
    });
    const created = (await ask(her, { scope: 'TIMELINE', filters: { domains: ['symptoms'] } }).expect(202)).body;
    expect((await finished(her, created.id)).status).toBe('READY');
    const { files } = await unpacked(her, created.id);
    const items = json(files, 'timeline.json') as Array<{ id: string }>;
    expect(items).toHaveLength(1_230);
    expect(new Set(items.map((item) => item.id)).size).toBe(1_230);
    expect(files.get('timeline.csv')!.toString().split('\r\n')).toHaveLength(1_232);
    expect(await prisma.auditEvent.count({ where: { subjectId: her.userId, resourceType: 'HEALTH_TIMELINE' } })).toBeLessThanOrEqual(3);
  }, 60_000);

  it('holds every row of a table larger than one page of reading', async () => {
    const her = await account();
    await prisma.symptomEntry.createMany({
      data: Array.from({ length: EXPORT_PAGE * 2 + 7 }, () => ({ userId: her.userId, source: 'USER_ENTERED' as const, verification: 'UNVERIFIED' as const, inputChannel: 'FORM' as const, name: 'Synthetic', startedPrecision: 'UNKNOWN' as const })),
    });
    const created = (await ask(her).expect(202)).body;
    expect((await finished(her, created.id)).status).toBe('READY');
    const { files } = await unpacked(her, created.id);
    const rows = json(files, 'data/SymptomEntry.json') as Array<{ id: string }>;
    expect(new Set(rows.map((row) => row.id)).size).toBe(EXPORT_PAGE * 2 + 7);
    expect(files.get('data/SymptomEntry.csv')!.toString().split('\r\n')).toHaveLength(EXPORT_PAGE * 2 + 9);
  }, 60_000);

  it('cancelled while it is being built, leaves no file', async () => {
    const her = await account();
    const storage = app.get(LocalPrivateStorageService);
    const store = storage.storeExport.bind(storage);
    const files = storedExports().length;
    let created: string | undefined;
    const spy = vi.spyOn(storage, 'storeExport').mockImplementation(async (path) => {
      // she cancels just as the archive is finished
      await prisma.exportRequest.updateMany({ where: { userId: her.userId, status: 'RUNNING' }, data: { status: 'CANCELLED' } });
      const stored = await store(path);
      created = stored.storageKey;
      return stored;
    });
    const body = (await ask(her).expect(202)).body;
    expect((await finished(her, body.id)).status).toBe('CANCELLED');
    // the status is set before the file is stored: wait for the build itself to store it and take it away again
    for (let i = 0; i < 100 && !(created && storedExports().length === files); i += 1) await new Promise((resolve) => setTimeout(resolve, 100));
    expect(created).toBeDefined();
    expect(storedExports()).toHaveLength(files);
    expect(await prisma.exportRequest.findUniqueOrThrow({ where: { id: body.id } })).toMatchObject({ artefactKey: null, sizeBytes: null });
    spy.mockRestore();
  });

  it('a medication export holds medicines, schedules, doses, reactions and their history only', async () => {
    const her = await account();
    const other = await account();
    const seeded = await seedEveryTable(app, prisma, her.userId, other.userId, `M${randomUUID().slice(0, 6)}`);
    policies.push(seeded.policyId);
    const created = (await ask(her, { scope: 'MEDICATIONS' }).expect(202)).body;
    await finished(her, created.id);
    const { files } = await unpacked(her, created.id);
    expect([...files.keys()].filter((path) => path.endsWith('.json') && path.startsWith('data/')).sort()).toEqual(
      ['Medication', 'MedicationDoseLog', 'MedicationReaction', 'MedicationSchedule', 'RecordRevision'].map((name) => `data/${name}.json`),
    );
    expect(json(files, 'data/Medication.json')).toHaveLength(1);
    expect(json(files, 'data/RecordRevision.json')).toEqual([]);
  });

  it('refuses filters on another scope, paging in filters, and unknown fields', async () => {
    const her = await account();
    await ask(her, { filters: { domains: ['symptoms'] } }).expect(400);
    await ask(her, { scope: 'TIMELINE', filters: { limit: 5 } }).expect(400);
    await ask(her, { scope: 'TIMELINE', filters: { cursor: 'x' } }).expect(400);
    await ask(her, { scope: 'TIMELINE', filters: { symptomCode: 'HEADACHE', symptomId: 'x' } }).expect(400);
    await ask(her, { scope: 'TIMELINE', filters: { userId: 'x' } }).expect(400);
    await ask(her, { scope: 'EVERYONE' }).expect(400);
    await ask(her, { userId: 'x' }).expect(400);
    expect(await prisma.exportRequest.count({ where: { userId: her.userId } })).toBe(0);
  });
});
