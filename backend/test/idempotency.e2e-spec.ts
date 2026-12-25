import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { INestApplication } from '@nestjs/common';
import request, { type Test } from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * OPS-002 (M2.6, ADR-054): idempotency keys on the 17 patient health-record
 * creates. A retry with the same key and request never makes a second
 * record; it returns the current resource, re-read through the normal route.
 */
const PDF = Buffer.from('%PDF-1.7\nFEMME idempotency fixture\n%%EOF');
const month = (value: string) => ({ value, precision: 'MONTH' });

type Person = { userId: string; email: string; password: string; token: string };
type Context = { medicationId?: string };
interface Case {
  name: string;
  /** Prisma delegate of the created rows (every one has `userId`). */
  table: string;
  rowsPerCreate?: number;
  path: (ctx: Context) => string;
  body: Record<string, unknown>;
  needsMedication?: boolean;
  upload?: boolean;
}

const CASES: Case[] = [
  { name: 'cycle record', table: 'cycleRecord', path: () => '/health/cycles', body: { periodStart: '2026-01-01', periodEnd: '2026-01-05', bleedingIntensity: 'MEDIUM' } },
  { name: 'health event', table: 'healthEvent', path: () => '/health/events', body: { type: 'SYMPTOM', title: 'Idempotent event', occurredAt: '2026-01-10T10:00:00.000Z' } },
  { name: 'medical condition', table: 'medicalCondition', path: () => '/health/conditions', body: { name: 'Idempotent condition' } },
  { name: 'symptom', table: 'symptomEntry', path: () => '/health/symptoms', body: { name: 'Headache', startedAt: '2026-01-10T10:00:00.000Z' } },
  {
    name: 'reproductive observation',
    table: 'reproductiveObservation',
    path: () => '/health/reproductive-observations',
    body: { type: 'BASAL_BODY_TEMPERATURE', observedOn: '2026-01-10', numericValue: 36.5, temperatureUnit: 'CELSIUS', measurementMethod: 'ORAL' },
  },
  { name: 'measurement', table: 'measurement', path: () => '/health/measurements', body: { type: 'WEIGHT', value: 64.25, unit: 'kg', measuredAt: '2026-01-10T10:00:00.000Z' } },
  {
    name: 'blood-pressure pair',
    table: 'measurement',
    rowsPerCreate: 2,
    path: () => '/health/measurements/blood-pressure',
    body: { systolic: 120, diastolic: 80, unit: 'mmHg', measuredAt: '2026-01-10T08:00:00.000Z' },
  },
  { name: 'medication', table: 'medication', path: () => '/health/medications', body: { name: 'Idempotent medication' } },
  {
    name: 'medication schedule',
    table: 'medicationSchedule',
    needsMedication: true,
    path: (ctx) => `/health/medications/${ctx.medicationId}/schedules`,
    body: { frequencyType: 'DAILY', timesOfDay: ['08:00'], startsAt: '2026-01-01T00:00:00.000Z', timezone: 'Asia/Kolkata' },
  },
  { name: 'medication dose', table: 'medicationDoseLog', needsMedication: true, path: (ctx) => `/health/medications/${ctx.medicationId}/doses`, body: { status: 'TAKEN', takenAt: '2026-01-10T08:05:00.000Z' } },
  {
    name: 'medication reaction',
    table: 'medicationReaction',
    needsMedication: true,
    path: (ctx) => `/health/medications/${ctx.medicationId}/reactions`,
    body: { name: 'Nausea', severity: 'MODERATE', startedAt: '2026-01-10T10:00:00.000Z' },
  },
  { name: 'document upload', table: 'medicalDocument', upload: true, path: () => '/health/documents', body: { type: 'LAB_REPORT' } },
  { name: 'pregnancy', table: 'pregnancy', path: () => '/health/profile/me/pregnancies', body: { status: 'ENDED', endedOn: { value: null, precision: 'UNKNOWN' } } },
  { name: 'contraception period', table: 'contraceptionPeriod', path: () => '/health/profile/me/contraception', body: { method: 'CONDOM', startedOn: month('2024-01'), isCurrent: true } },
  { name: 'allergy', table: 'allergy', path: () => '/health/profile/me/allergies', body: { substance: 'Penicillin', category: 'DRUG', assertion: 'SUSPECTED' } },
  { name: 'family-history entry', table: 'familyHistoryEntry', path: () => '/health/profile/me/family-history', body: { relative: 'MOTHER', conditionText: 'Hypothyroidism' } },
  { name: 'goal', table: 'healthGoal', path: () => '/health/profile/me/goals', body: { goalKey: 'UNDERSTAND_MY_CYCLE' } },
];

describe('Idempotency keys (OPS-002, e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let storageRoot: string;
  let previousStorageRoot: string | undefined;
  const users: string[] = [];

  const http = () => request(app.getHttpServer());
  const newKey = () => `test-${randomUUID()}`;

  async function person(): Promise<Person> {
    const account = await createVerifiedAccount(app, prisma);
    users.push(account.userId);
    return { ...account, token: (await login(app, account)).accessToken } as Person;
  }

  async function context(owner: Person, c: Case): Promise<Context> {
    if (!c.needsMedication) return {};
    const medication = await http().post('/health/medications').set('Authorization', `Bearer ${owner.token}`).send({ name: 'Context medication' }).expect(201);
    return { medicationId: medication.body.id as string };
  }

  function send(owner: Person, c: Case, ctx: Context, key: string | undefined, body = c.body, file = PDF): Test {
    let call = http().post(c.path(ctx)).set('Authorization', `Bearer ${owner.token}`);
    if (key !== undefined) call = call.set('Idempotency-Key', key);
    if (c.upload) {
      for (const [name, value] of Object.entries(body)) call = call.field(name, String(value));
      return call.attach('file', file, 'report.pdf');
    }
    return call.send(body);
  }

  const rows = (c: Case, userId: string) =>
    (prisma as unknown as Record<string, { count: (args: unknown) => Promise<number> }>)[c.table].count({ where: { userId } });
  const claims = (userId: string) => prisma.idempotencyRecord.findMany({ where: { userId } });

  beforeAll(async () => {
    previousStorageRoot = process.env.FEMME_PRIVATE_STORAGE_ROOT;
    storageRoot = await mkdtemp(path.join(tmpdir(), 'femme-idempotency-e2e-'));
    process.env.FEMME_PRIVATE_STORAGE_ROOT = storageRoot;
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 60_000);

  afterEach(async () => {
    await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "m26_fail" ON "AuditEvent"`);
    await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "m26_fail" ON "IdempotencyRecord"`);
    await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "m26_fail"()`);
  });

  afterAll(async () => {
    try {
      if (prisma) await prisma.user.deleteMany({ where: { id: { in: users } } });
    } finally {
      await app?.close();
      await rm(storageRoot, { recursive: true, force: true });
      if (previousStorageRoot === undefined) delete process.env.FEMME_PRIVATE_STORAGE_ROOT;
      else process.env.FEMME_PRIVATE_STORAGE_ROOT = previousStorageRoot;
    }
  });

  async function failInsertsOn(table: string) {
    await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION "m26_fail"() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'injected failure'; END $$ LANGUAGE plpgsql`);
    await prisma.$executeRawUnsafe(`CREATE TRIGGER "m26_fail" BEFORE INSERT ON "${table}" FOR EACH ROW EXECUTE FUNCTION "m26_fail"()`);
  }

  describe('every in-scope create replays instead of creating again', () => {
    for (const c of CASES) {
      it(c.name, async () => {
        const owner = await person();
        const ctx = await context(owner, c);
        const key = newKey();

        const first = await send(owner, c, ctx, key).expect(201);
        expect(first.headers['idempotent-replayed']).toBeUndefined();
        const replay = await send(owner, c, ctx, key).expect(201);

        expect(replay.headers['idempotent-replayed']).toBe('true');
        expect(replay.body).toEqual(first.body);
        expect(await rows(c, owner.userId)).toBe(c.rowsPerCreate ?? 1);
        expect(await claims(owner.userId)).toHaveLength(1);

        // Without a key the route behaves as before: a second create.
        await send(owner, c, ctx, undefined).expect((res) => expect([201, 409]).toContain(res.status));
      });
    }
  });

  const condition = CASES.find((c) => c.name === 'medical condition') as Case;
  const upload = CASES.find((c) => c.upload) as Case;

  it('refuses the same key with a different request (422) and creates nothing', async () => {
    const owner = await person();
    const key = newKey();
    await send(owner, condition, {}, key).expect(201);

    const reused = await send(owner, condition, {}, key, { name: 'Something else' }).expect(422);

    expect(reused.body).toMatchObject({ error: 'IDEMPOTENCY_KEY_REUSED' });
    expect(JSON.stringify(reused.body)).not.toContain('Idempotent condition');
    expect(await rows(condition, owner.userId)).toBe(1);
  });

  it('treats a different file under the same key as a different request', async () => {
    const owner = await person();
    const key = newKey();
    await send(owner, upload, {}, key).expect(201);

    await send(owner, upload, {}, key, upload.body, Buffer.from('%PDF-1.7\nanother document\n%%EOF')).expect(422);
    expect(await rows(upload, owner.userId)).toBe(1);
  });

  it('canonicalises the request: key order does not matter', async () => {
    const owner = await person();
    const key = newKey();
    const body = { type: 'WEIGHT', value: 64.25, unit: 'kg', measuredAt: '2026-01-10T10:00:00.000Z' };
    const measurement = CASES.find((c) => c.name === 'measurement') as Case;
    await send(owner, measurement, {}, key, body).expect(201);

    const reordered = Object.fromEntries(Object.entries(body).reverse());
    await send(owner, measurement, {}, key, reordered).expect(201).expect('Idempotent-Replayed', 'true');
    expect(await rows(measurement, owner.userId)).toBe(1);
  });

  it('refuses a malformed key with 400 and creates nothing', async () => {
    const owner = await person();
    for (const bad of ['short', 'x'.repeat(129), 'has spaces in the key!!']) {
      const response = await send(owner, condition, {}, bad).expect(400);
      expect(response.body).toMatchObject({ error: 'IDEMPOTENCY_KEY_INVALID' });
    }
    expect(await rows(condition, owner.userId)).toBe(0);
  });

  it('concurrent duplicates create one record: the second waits, then replays', async () => {
    const owner = await person();
    const key = newKey();

    const responses = await Promise.all([0, 1, 2].map(() => send(owner, condition, {}, key)));

    expect(responses.map((r) => r.status)).toEqual([201, 201, 201]);
    expect(responses.filter((r) => r.headers['idempotent-replayed'] === 'true')).toHaveLength(2);
    expect(new Set(responses.map((r) => r.body.id)).size).toBe(1);
    expect(await rows(condition, owner.userId)).toBe(1);
    expect(await claims(owner.userId)).toHaveLength(1);
  });

  it('concurrent requests with one key and different bodies: one creates, the other gets 422', async () => {
    const owner = await person();
    const key = newKey();

    const responses = await Promise.all([
      send(owner, condition, {}, key, { name: 'First body' }),
      send(owner, condition, {}, key, { name: 'Second body' }),
    ]);

    expect(responses.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 422]);
    expect(await rows(condition, owner.userId)).toBe(1);
  });

  it('a replay after an edit returns the current version and changes nothing', async () => {
    const owner = await person();
    const key = newKey();
    const created = (await send(owner, condition, {}, key).expect(201)).body;
    await http().patch(`/health/conditions/${created.id}`).set('Authorization', `Bearer ${owner.token}`).send({ name: 'Edited name' }).expect(200);
    const revisions = await prisma.recordRevision.count({ where: { recordId: created.id } });

    const replay = await send(owner, condition, {}, key).expect(201);

    expect(replay.body).toMatchObject({ id: created.id, name: 'Edited name', revision: 2 });
    expect(await rows(condition, owner.userId)).toBe(1);
    expect(await prisma.recordRevision.count({ where: { recordId: created.id } })).toBe(revisions);
  });

  it('a replay after deletion gets 409 and never recreates the record', async () => {
    const owner = await person();
    const key = newKey();
    const created = (await send(owner, condition, {}, key).expect(201)).body;
    await http().delete(`/health/conditions/${created.id}`).set('Authorization', `Bearer ${owner.token}`).expect((r) => expect(r.status).toBeLessThan(300));

    const replay = await send(owner, condition, {}, key).expect(409);

    expect(replay.body).toMatchObject({ error: 'IDEMPOTENCY_RESOURCE_GONE' });
    expect(JSON.stringify(replay.body)).not.toContain('Idempotent condition');
    expect(await rows(condition, owner.userId)).toBe(0);
  });

  it('keys are scoped per user and per route', async () => {
    const owner = await person();
    const other = await person();
    const key = newKey();
    const mine = (await send(owner, condition, {}, key).expect(201)).body;

    const theirs = await send(other, condition, {}, key).expect(201);
    expect(theirs.headers['idempotent-replayed']).toBeUndefined();
    expect(theirs.body.id).not.toBe(mine.id);

    const event = CASES.find((c) => c.name === 'health event') as Case;
    const otherRoute = await send(owner, event, {}, key).expect(201);
    expect(otherRoute.headers['idempotent-replayed']).toBeUndefined();
  });

  it('an expired key starts fresh, replacing the expired claim', async () => {
    const owner = await person();
    const key = newKey();
    const first = (await send(owner, condition, {}, key).expect(201)).body;
    await prisma.idempotencyRecord.updateMany({ where: { userId: owner.userId }, data: { expiresAt: new Date(Date.now() - 1000) } });

    const again = await send(owner, condition, {}, key).expect(201);

    expect(again.headers['idempotent-replayed']).toBeUndefined();
    expect(again.body.id).not.toBe(first.id);
    const stored = await claims(owner.userId);
    expect(stored).toHaveLength(1);
    expect(stored[0].resourceId).toBe(again.body.id);
  });

  it('concurrent reuses of an expired key create exactly one new record (TD-68)', async () => {
    const owner = await person();
    const key = newKey();
    const old = (await send(owner, condition, {}, key).expect(201)).body.id;
    await prisma.idempotencyRecord.updateMany({ where: { userId: owner.userId }, data: { expiresAt: new Date(Date.now() - 1000) } });

    const responses = await Promise.all([0, 1, 2].map(() => send(owner, condition, {}, key)));

    expect(responses.map((r) => r.status)).toEqual([201, 201, 201]);
    expect(responses.filter((r) => r.headers['idempotent-replayed'] === 'true')).toHaveLength(2);
    const ids = new Set(responses.map((r) => r.body.id));
    expect(ids.size).toBe(1);
    expect(ids.has(old)).toBe(false);
    expect(await rows(condition, owner.userId)).toBe(2);
    const stored = await claims(owner.userId);
    expect(stored).toHaveLength(1);
    expect(stored[0].resourceId).toBe([...ids][0]);
  });

  it('a failed create stores no claim, so a retry runs again', async () => {
    const owner = await person();
    const key = newKey();
    await failInsertsOn('AuditEvent');
    await send(owner, condition, {}, key).expect(500);
    expect(await claims(owner.userId)).toHaveLength(0);
    await prisma.$executeRawUnsafe(`DROP TRIGGER "m26_fail" ON "AuditEvent"`);

    const retry = await send(owner, condition, {}, key).expect(201);
    expect(retry.headers['idempotent-replayed']).toBeUndefined();
    expect(await rows(condition, owner.userId)).toBe(1);
  });

  it('the claim commits with the record: a failed claim leaves no record behind', async () => {
    const owner = await person();
    await failInsertsOn('IdempotencyRecord');

    await send(owner, condition, {}, newKey()).expect(500);

    expect(await rows(condition, owner.userId)).toBe(0);
    expect(await prisma.auditEvent.count({ where: { actorId: owner.userId, resourceType: 'MEDICAL_CONDITION' } })).toBe(0);
  });

  it('a create that fails at commit leaves no claim behind (one transaction)', async () => {
    const owner = await person();
    const key = newKey();
    // Raised at COMMIT, after every write of the create (the claim included).
    await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION "m26_fail"() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'injected commit failure'; END $$ LANGUAGE plpgsql`);
    await prisma.$executeRawUnsafe(`CREATE CONSTRAINT TRIGGER "m26_fail" AFTER INSERT ON "AuditEvent" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "m26_fail"()`);

    await send(owner, condition, {}, key).expect(500);

    expect(await rows(condition, owner.userId)).toBe(0);
    expect(await claims(owner.userId)).toHaveLength(0);
  });

  it('stores hashes and the record ID only, and is deleted with the account', async () => {
    const owner = await person();
    const key = newKey();
    const created = (await send(owner, condition, {}, key).expect(201)).body;

    const [claim] = await claims(owner.userId);
    expect(claim).toMatchObject({
      routeTemplate: 'POST /health/conditions',
      resourceType: 'MedicalCondition',
      resourceId: created.id,
      keyHash: createHash('sha256').update(key).digest('hex'),
    });
    expect(JSON.stringify(claim)).not.toContain(key);
    expect(JSON.stringify(claim)).not.toContain('Idempotent condition');
    expect(claim.expiresAt.getTime() - claim.createdAt.getTime()).toBe(24 * 60 * 60 * 1000);

    await prisma.user.delete({ where: { id: owner.userId } });
    expect(await claims(owner.userId)).toHaveLength(0);
  });
});
