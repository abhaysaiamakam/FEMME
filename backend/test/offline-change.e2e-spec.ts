import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { OFFLINE_CHANGE_ROUTES, OFFLINE_WINDOW_MS } from '../src/modules/idempotency/offline-operation.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * M2.9 stage B (PLT-017, PLT-018; D6, D7): an update or delete replayed from an offline queue applies once, says which
 * revision it was based on, and never overwrites or removes what changed meanwhile. Synthetic data.
 */
interface Kind {
  name: string;
  /** Route template of one record, as listed. */
  template: string;
  create: string;
  body: Record<string, unknown>;
  change: Record<string, unknown>;
  other: Record<string, unknown>;
  /** The field that shows which change was applied. */
  field: string;
  idKey?: 'pairingId';
}
const AT = '2026-02-03T10:00:00.000Z';
const KINDS: Kind[] = [
  { name: 'period', template: 'cycles/:id', create: 'cycles', body: { periodStart: '2026-01-03' }, change: { cycleNotes: 'offline' }, other: { cycleNotes: 'elsewhere' }, field: 'cycleNotes' },
  { name: 'bleeding day', template: 'bleeding-days/:id', create: 'bleeding-days', body: { day: '2026-02-03', intensity: 'LIGHT' }, change: { intensity: 'HEAVY' }, other: { intensity: 'MEDIUM' }, field: 'intensity' },
  { name: 'symptom', template: 'symptoms/:id', create: 'symptoms', body: { name: 'Headache', startedAt: AT }, change: { name: 'offline' }, other: { name: 'elsewhere' }, field: 'name' },
  { name: 'sleep', template: 'sleep/:id', create: 'sleep', body: { startedAt: AT, quality: 'GOOD' }, change: { note: 'offline' }, other: { note: 'elsewhere' }, field: 'note' },
  { name: 'check-in', template: 'check-ins/:id', create: 'check-ins', body: { kind: 'MOOD', rating: 3, occurredAt: AT }, change: { note: 'offline' }, other: { note: 'elsewhere' }, field: 'note' },
  { name: 'activity', template: 'activities/:id', create: 'activities', body: { name: 'Walking', startedAt: AT }, change: { note: 'offline' }, other: { note: 'elsewhere' }, field: 'note' },
  { name: 'food', template: 'food/:id', create: 'food', body: { mealType: 'LUNCH', description: 'Synthetic', occurredAt: AT }, change: { description: 'offline' }, other: { description: 'elsewhere' }, field: 'description' },
  { name: 'hydration', template: 'hydration/:id', create: 'hydration', body: { amount: 250, unit: 'mL', occurredAt: AT }, change: { drink: 'offline' }, other: { drink: 'elsewhere' }, field: 'drink' },
  { name: 'journal', template: 'journal/:id', create: 'journal', body: { content: 'Synthetic', occurredAt: AT }, change: { content: 'offline' }, other: { content: 'elsewhere' }, field: 'content' },
  { name: 'measurement', template: 'measurements/:id', create: 'measurements', body: { type: 'WEIGHT', value: 64, unit: 'kg', measuredAt: AT }, change: { value: 65 }, other: { value: 66 }, field: 'value' },
  { name: 'blood pressure', template: 'measurements/blood-pressure/:pairingId', create: 'measurements/blood-pressure', body: { systolic: 120, diastolic: 80, unit: 'mmHg', measuredAt: AT }, change: { systolic: 121 }, other: { diastolic: 85 }, field: 'systolic', idKey: 'pairingId' },
  { name: 'medication dose', template: 'medications/:medicationId/doses/:doseLogId', create: 'medications/:medicationId/doses', body: { status: 'TAKEN', takenAt: AT }, change: { notes: 'offline' }, other: { notes: 'elsewhere' }, field: 'notes' },
  { name: 'reproductive observation', template: 'reproductive-observations/:id', create: 'reproductive-observations', body: { type: 'BASAL_BODY_TEMPERATURE', observedOn: '2026-02-03', numericValue: 36.5, temperatureUnit: 'CELSIUS', measurementMethod: 'ORAL' }, change: { notes: 'offline' }, other: { notes: 'elsewhere' }, field: 'notes' },
];

describe('offline updates and deletes (e2e, M2.9 stage B)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const auth = { Authorization: `Bearer ${(await login(app, created)).accessToken}` };
    const medication = await http().post('/health/medications').set(auth).send({ name: 'Synthetic medication' }).expect(201);
    return { userId: created.userId, auth, medicationId: medication.body.id as string };
  };
  type Her = Awaited<ReturnType<typeof account>>;
  const offline = (id: string = operation()) => ({ 'Offline-Operation': id, 'Offline-Queued-At': new Date(Date.now() - 3_600_000).toISOString() });
  const operation = () => randomUUID().replace(/-/g, '');

  /** A fresh record of the kind, with ways to reach it. */
  const record = async (her: Her, kind: Kind) => {
    const created = (await http().post(`/health/${kind.create.replace(':medicationId', her.medicationId)}`).set(her.auth).send(kind.body).expect(201)).body;
    const id = created[kind.idKey ?? 'id'] as string;
    const url = `/health/${kind.template.replace(':medicationId', her.medicationId).replace(/:(id|pairingId|doseLogId)$/, id)}`;
    const get = async () => (await http().get(url).set(her.auth).expect(200)).body;
    return {
      id, url, get,
      revision: async () => (await get()).revision as number,
      value: async () => String((await get())[kind.field]?.value ?? (await get())[kind.field]),
      patch: (body: object, headers: object = {}) => http().patch(url).set(her.auth).set(headers as Record<string, string>).send(body),
      remove: (base: number | string | undefined, headers: object = {}) => http().delete(base === undefined ? url : `${url}?expectedRevision=${base}`).set(her.auth).set(headers as Record<string, string>),
    };
  };
  const markers = (her: Her) => prisma.idempotencyRecord.findMany({ where: { userId: her.userId, offline: true }, orderBy: { createdAt: 'asc' } });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 120_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('covers every route that accepts an offline change', () => {
    expect(KINDS.flatMap((kind) => [`PATCH /health/${kind.template}`, `DELETE /health/${kind.template}`]).sort()).toEqual([...OFFLINE_CHANGE_ROUTES].sort());
  });

  describe.each(KINDS)('$name', (kind) => {
    it('applies an offline update once, and refuses one based on an old or no revision', async () => {
      const her = await account();
      const it_ = await record(her, kind);
      const base = await it_.revision();
      const id = operation();
      const body = { ...kind.change, expectedRevision: base };
      const first = await it_.patch(body, offline(id)).expect(200);
      expect(first.headers['idempotent-replayed']).toBeUndefined();
      const after = await it_.revision();
      expect(after).toBeGreaterThan(base);
      const again = await it_.patch(body, offline(id)).expect(200);
      expect(again.headers['idempotent-replayed']).toBe('true');
      expect(await it_.revision()).toBe(after);
      const [marker] = await markers(her);
      expect([marker.operation, marker.expiresAt.getTime() - marker.createdAt.getTime()]).toEqual(['UPDATE', OFFLINE_WINDOW_MS]);

      const applied = await it_.value();
      expect((await it_.patch({ ...kind.other, expectedRevision: base }, offline()).expect(409)).body.error).toBe('REVISION_CONFLICT');
      expect((await it_.patch(kind.other, offline()).expect(400)).body.error).toBe('OFFLINE_BASE_REVISION_REQUIRED');
      expect(await it_.value()).toBe(applied);
      expect(await it_.revision()).toBe(after);
      expect(await markers(her)).toHaveLength(1);
    });

    it('does not delete what changed meanwhile, and deletes once', async () => {
      const her = await account();
      const it_ = await record(her, kind);
      const base = await it_.revision();
      await it_.patch(kind.other).expect(200);
      expect((await it_.remove(base, offline()).expect(409)).body.error).toBe('REVISION_CONFLICT');
      for (const missing of [undefined, '0', 'x', '1.5']) expect((await it_.remove(missing, offline()).expect(400)).body.error, String(missing)).toBe('OFFLINE_BASE_REVISION_REQUIRED');
      const current = await it_.revision();
      const id = operation();
      const first = await it_.remove(current, offline(id)).expect(200);
      expect(first.body).toEqual({ [kind.idKey ?? 'id']: it_.id, deleted: true });
      const again = await it_.remove(current, offline(id)).expect(200);
      expect(again.headers['idempotent-replayed']).toBe('true');
      expect(again.body).toEqual(first.body);
      expect((await it_.remove(current + 1, offline(id)).expect(422)).body.error).toBe('IDEMPOTENCY_KEY_REUSED');
      // a different, later change finds nothing and creates nothing
      await it_.patch({ ...kind.change, expectedRevision: current }, offline()).expect(404);
      await it_.remove(current, offline()).expect(404);
      await http().get(it_.url).set(her.auth).expect(404);
    });
  });

  it('applies replays that arrive at the same moment once', async () => {
    const her = await account();
    for (let round = 0; round < 4; round += 1) {
      const it_ = await record(her, KINDS[2]);
      const base = await it_.revision();
      const id = operation();
      const updates = await Promise.all([1, 2, 3].map(() => it_.patch({ name: 'offline', expectedRevision: base }, offline(id))));
      expect(updates.map((r) => r.status)).toEqual([200, 200, 200]);
      expect(await it_.revision()).toBe(base + 1);
      const remove = operation();
      const deletes = await Promise.all([1, 2, 3].map(() => it_.remove(base + 1, offline(remove))));
      expect(deletes.map((r) => r.status)).toEqual([200, 200, 200]);
    }
  });

  it('lets only one of two different changes to the same revision win', async () => {
    const her = await account();
    for (let round = 0; round < 4; round += 1) {
      const it_ = await record(her, KINDS[2]);
      const base = await it_.revision();
      const results = await Promise.all([it_.patch({ name: 'one', expectedRevision: base }, offline()), it_.patch({ name: 'two', expectedRevision: base }, offline()), it_.remove(base, offline())]);
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
      for (const r of results.filter((r) => r.status !== 200)) expect([404, 409]).toContain(r.status);
    }
  });

  it('keeps one operation id to one change', async () => {
    const her = await account();
    const first = await record(her, KINDS[2]);
    const second = await record(her, KINDS[2]);
    const base = await first.revision();
    const id = operation();
    await first.patch({ name: 'offline', expectedRevision: base }, offline(id)).expect(200);
    for (const call of [
      first.patch({ name: 'different', expectedRevision: base }, offline(id)),
      second.patch({ name: 'offline', expectedRevision: base }, offline(id)),
      first.remove(base, offline(id)),
    ]) {
      expect((await call.expect(422)).body.error).toBe('IDEMPOTENCY_KEY_REUSED');
    }
    await second.get();
  });

  it('is hers alone: another account changes nothing and leaves no memory', async () => {
    const her = await account();
    const other = await account();
    const hers = await record(her, KINDS[2]);
    const base = await hers.revision();
    const attempts = [
      http().patch(hers.url).set(other.auth).set(offline()).send({ name: 'taken', expectedRevision: base }),
      http().delete(`${hers.url}?expectedRevision=${base}`).set(other.auth).set(offline()),
    ];
    for (const call of attempts) expect([403, 404]).toContain((await call).status);
    expect(await hers.revision()).toBe(base);
    expect(await markers(other)).toHaveLength(0);
  });

  it('says an applied update is gone when the record was deleted afterwards', async () => {
    const her = await account();
    const it_ = await record(her, KINDS[2]);
    const base = await it_.revision();
    const id = operation();
    await it_.patch({ name: 'offline', expectedRevision: base }, offline(id)).expect(200);
    await it_.remove(undefined).expect(200);
    expect((await it_.patch({ name: 'offline', expectedRevision: base }, offline(id)).expect(409)).body.error).toBe('IDEMPOTENCY_RESOURCE_GONE');
  });

  it('leaves ordinary changes as they were: no revision needed, nothing remembered', async () => {
    const her = await account();
    const it_ = await record(her, KINDS[2]);
    await it_.patch({ name: 'online' }).expect(200);
    await it_.remove(999).expect(200);
    expect(await markers(her)).toHaveLength(0);
  });
});
