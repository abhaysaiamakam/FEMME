import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * M2.9 stage C: a whole offline queue, as a phone would send it, sent again from the start after answers are lost
 * (PLT-017, PLT-018, PLT-019). Synthetic data.
 */
describe('a mixed offline queue (e2e, M2.9)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 120_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('applies once however often it is sent, and reports the one real conflict each time', async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const auth = { Authorization: `Bearer ${(await login(app, created)).accessToken}` };

    // entries she already had when she went offline; one is edited on the web while she is away
    const edited = (await http().post('/health/symptoms').set(auth).send({ name: 'Headache', startedAt: '2026-02-01T10:00:00Z' }).expect(201)).body;
    const removed = (await http().post('/health/journal').set(auth).send({ content: 'Old note', occurredAt: '2026-02-01T10:00:00Z' }).expect(201)).body;
    await http().patch(`/health/symptoms/${edited.id}`).set(auth).send({ name: 'Changed on the web' }).expect(200);

    const queuedAt = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const headers = () => ({ 'Offline-Operation': randomUUID(), 'Offline-Queued-At': queuedAt });
    const cycle = headers();
    const water = headers();
    const pressure = headers();
    const stale = headers();
    const drop = headers();
    const fix = headers();
    let cycleId = '';

    const send = async () => {
      const results: Array<[string, number, string | undefined]> = [];
      const run = async (name: string, call: request.Test) => {
        const response = await call;
        results.push([name, response.status, response.body.error]);
        return response;
      };
      const period = await run('new period', http().post('/health/cycles').set(auth).set(cycle).send({ periodStart: '2026-02-02' }));
      cycleId ||= period.body.id as string;
      // the phone changes what it just created, based on its first revision
      await run('edit the new period', http().patch(`/health/cycles/${cycleId}`).set(auth).set(fix).send({ cycleNotes: 'started in the morning', expectedRevision: 1 }));
      await run('water', http().post('/health/hydration/quick').set(auth).set(water).send({ amount: 250, unit: 'mL', occurredAt: '2026-02-02T08:00:00Z' }));
      await run('blood pressure', http().post('/health/measurements/blood-pressure').set(auth).set(pressure).send({ systolic: 120, diastolic: 80, unit: 'mmHg', measuredAt: '2026-02-02T09:00:00Z' }));
      await run('stale edit', http().patch(`/health/symptoms/${edited.id}`).set(auth).set(stale).send({ name: 'Changed on the phone', expectedRevision: 1 }));
      await run('delete the note', http().delete(`/health/journal/${removed.id}?expectedRevision=1`).set(auth).set(drop));
      return results;
    };
    const state = async () => ({
      periods: await prisma.cycleRecord.findMany({ where: { userId: created.userId }, select: { cycleNotes: true, revision: true } }),
      water: await prisma.hydrationEntry.count({ where: { userId: created.userId } }),
      pressure: await prisma.measurement.count({ where: { userId: created.userId } }),
      symptoms: await prisma.symptomEntry.findMany({ where: { userId: created.userId }, select: { name: true, revision: true } }),
      notes: await prisma.journalEntry.count({ where: { userId: created.userId } }),
      revisions: await prisma.recordRevision.count({ where: { userId: created.userId } }),
    });

    const expected: Array<[string, number, string | undefined]> = [
      ['new period', 201, undefined],
      ['edit the new period', 200, undefined],
      ['water', 201, undefined],
      ['blood pressure', 201, undefined],
      ['stale edit', 409, 'REVISION_CONFLICT'],
      ['delete the note', 200, undefined],
    ];
    expect(await send()).toEqual(expected);
    const once = await state();
    expect(once).toMatchObject({ periods: [{ cycleNotes: 'started in the morning', revision: 2 }], water: 1, pressure: 2, symptoms: [{ name: 'Changed on the web', revision: 2 }], notes: 0 });

    // every answer lost: the phone sends the whole queue again, twice
    for (let again = 0; again < 2; again += 1) {
      expect(await send()).toEqual(expected);
      expect(await state()).toEqual(once);
    }

    // she resolves the conflict herself: reads the record, and sends her choice as a new operation
    const current = (await http().get(`/health/symptoms/${edited.id}`).set(auth).expect(200)).body;
    await http().patch(`/health/symptoms/${edited.id}`).set(auth).set(headers()).send({ name: 'Changed on the phone', expectedRevision: current.revision }).expect(200);
    expect((await state()).symptoms).toEqual([{ name: 'Changed on the phone', revision: 3 }]);
  }, 60_000);
});
