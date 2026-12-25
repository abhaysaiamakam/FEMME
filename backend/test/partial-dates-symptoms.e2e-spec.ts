import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/** M2.8 stage C: partial dates on symptoms and medication reactions. A start is always stated, possibly as UNKNOWN. */
describe('Partial dates on symptoms and medication reactions (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: { id: string; token: string };
  let other: { id: string; token: string };
  let medicationId: string;
  const userIds: string[] = [];

  const bearer = (token = owner.token) => ({ Authorization: `Bearer ${token}` });
  const http = () => request(app.getHttpServer());
  const day = (value: string) => ({ precision: 'DAY', value });
  const UNKNOWN = { precision: 'UNKNOWN', value: null };
  const STATED = { value: null, precision: 'UNKNOWN', basis: 'USER_REPORTED' };

  type Item = { type: string; sourceId: string; dateBasis: string; dateMatch?: string; occurredAt: string | null; date: { precision: string; value: string | null } | null };
  const items = (body: { data: Array<Item & { provenance: { sourceId: string } }> }): Item[] => body.data.map((item) => ({ ...item, sourceId: item.provenance.sourceId }));
  const timeline = async (query = '') => items((await http().get(`/health/timeline?limit=100${query}`).set(bearer()).expect(200)).body);
  const undated = async () => items((await http().get('/health/timeline/undated?limit=100').set(bearer()).expect(200)).body);

  async function verifiedUser() {
    const account = await createVerifiedAccount(app, prisma);
    userIds.push(account.userId);
    return { id: account.userId, token: (await login(app, account)).accessToken };
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    owner = await verifiedUser();
    other = await verifiedUser();
  }, 60_000);

  beforeEach(async () => {
    await prisma.symptomEntry.deleteMany({ where: { userId: owner.id } });
    await prisma.medication.deleteMany({ where: { userId: owner.id } });
    medicationId = (await http().post('/health/medications').set(bearer()).send({ name: 'Course' }).expect(201)).body.id;
  });

  afterAll(async () => {
    try {
      await prisma?.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      await app?.close();
    }
  });

  const kinds = [
    {
      name: 'symptoms',
      path: () => '/health/symptoms',
      body: { name: 'Cramps' },
      types: { start: 'SYMPTOM', end: 'SYMPTOM_ENDED' },
    },
    {
      name: 'medication reactions',
      path: () => `/health/medications/${medicationId}/reactions`,
      body: { name: 'Rash' },
      types: { start: 'MEDICATION_REACTION', end: 'MEDICATION_REACTION_ENDED' },
    },
  ];

  describe.each(kinds)('$name', ({ path, body, types }) => {
    const create = (extra: object) => http().post(path()).set(bearer()).send({ ...body, ...extra });
    const patch = (id: string, extra: object, token?: string) => http().patch(`${path()}/${id}`).set(bearer(token)).send(extra);
    const list = async () => (await http().get(path()).set(bearer()).expect(200)).body as Array<{ id: string }>;
    const count = async () => (await list()).length;

    it.each([{ precision: 'YEAR', value: '2019' }, { precision: 'MONTH', value: '2021-07' }, { precision: 'DAY', value: '2024-02-29' }])(
      'keeps a start of %j exactly as precise as given', async (startedOn) => {
        const created = (await create({ startedOn }).expect(201)).body;
        expect(created).toMatchObject({ startedOn, startedAt: null, endedOn: null, endedAt: null });
      });

    it('keeps the legacy instant as before and shows it as a partial date', async () => {
      const created = (await create({ startedAt: '2026-01-10T08:30:00.000Z' }).expect(201)).body;
      expect(created.startedAt).toBe('2026-01-10T08:30:00.000Z');
      expect(created.startedOn).toEqual({ value: '2026-01-10T08:30:00.000Z', precision: 'DATETIME', timeZone: null, timeZoneSource: 'NOT_CAPTURED' });
      const same = (await patch(created.id, { startedAt: '2026-01-10T08:30:00.000Z' }).expect(200)).body;
      expect(same.revision).toBe(1);
    });

    it('always needs a start: none, both forms, or a removal is refused and nothing is written', async () => {
      await create({}).expect(400);
      await create({ startedOn: null }).expect(400);
      await create({ startedAt: null }).expect(400);
      await create({ startedOn: day('2026-01-01'), startedAt: '2026-01-01T00:00:00.000Z' }).expect(400);
      await create({ startedOn: { precision: 'DAY', value: '2026-02-30' } }).expect(400);
      expect(await count()).toBe(0);

      const created = (await create({ startedOn: day('2026-01-01') }).expect(201)).body;
      await patch(created.id, { startedOn: null }).expect(400);
      await patch(created.id, { startedAt: null }).expect(400);
      expect((await list()).map((item) => item.id)).toEqual([created.id]);
    });

    it('records a stated unknown start and end with who said it, and clears an end back to "not ended"', async () => {
      const created = (await create({ startedOn: UNKNOWN, endedOn: UNKNOWN }).expect(201)).body;
      expect(created).toMatchObject({ startedOn: STATED, endedOn: STATED, startedAt: null });
      const reopened = (await patch(created.id, { endedOn: null }).expect(200)).body;
      expect(reopened).toMatchObject({ endedOn: null, startedOn: STATED, revision: 2 });
    });

    it('refuses an end only when certainly before the start', async () => {
      await create({ startedOn: day('2026-03-10'), endedOn: day('2026-03-09') }).expect(400);
      await create({ startedAt: '2026-03-10T12:00:00.000Z', endedAt: '2026-03-10T11:59:00.000Z' }).expect(400);
      await create({ startedAt: '2026-03-10T12:00:00.000Z', endedAt: '2026-03-10T12:00:00.000Z' }).expect(201);
      await create({ startedOn: { precision: 'YEAR', value: '2026' }, endedOn: { precision: 'MONTH', value: '2026-02' } }).expect(201);
      await create({ startedOn: UNKNOWN, endedOn: day('2000-01-01') }).expect(201);
      const created = (await create({ startedOn: day('2026-03-10') }).expect(201)).body;
      await patch(created.id, { endedOn: day('2026-03-01') }).expect(400);
    });

    it('keeps the earlier value in the revision, lists what she sent, and stays owner-only', async () => {
      const created = (await create({ startedAt: '2026-01-10T08:30:00.000Z' }).expect(201)).body;
      await patch(created.id, { startedOn: day('2026-01-09') }, other.token).expect(404);
      await patch(created.id, { startedOn: day('2026-01-09') }).expect(200);
      const [revision] = await prisma.recordRevision.findMany({ where: { recordId: created.id } });
      expect(revision.snapshot).toMatchObject({ startedPrecision: 'DATETIME' });
      const audit = await prisma.auditEvent.findFirst({ where: { resourceId: created.id, action: 'UPDATE' } });
      expect((audit!.metadata as { changedFields: string[] }).changedFields).toEqual(['startedOn']);
    });

    it('orders newest start first across mixed precisions, an unknown start by when it was saved', async () => {
      const ids: Record<string, string> = {};
      for (const [label, extra] of [
        ['year', { startedOn: { precision: 'YEAR', value: '2020' } }],
        ['instant', { startedAt: '2022-05-05T00:00:00.000Z' }],
        ['month', { startedOn: { precision: 'MONTH', value: '2023-04' } }],
        ['day', { startedOn: day('2021-12-31') }],
        ['unknown', { startedOn: UNKNOWN }],
      ] as const) ids[label] = (await create(extra).expect(201)).body.id;
      expect((await list()).map((item) => item.id)).toEqual([ids.unknown, ids.month, ids.instant, ids.day, ids.year]);
    });

    it('puts a period on the timeline as a period and an unknown date with the undated items, never a made-up instant', async () => {
      const period = (await create({ startedOn: { precision: 'MONTH', value: '2025-04' }, endedOn: UNKNOWN }).expect(201)).body;
      const unknown = (await create({ startedOn: UNKNOWN }).expect(201)).body;

      const dated = (await timeline()).filter((item) => [period.id, unknown.id].includes(item.sourceId));
      expect(dated.map((item) => [item.type, item.sourceId])).toEqual([[types.start, period.id]]);
      expect(dated[0]).toMatchObject({ occurredAt: null, date: { value: '2025-04', precision: 'MONTH' } });
      expect((await undated()).filter((item) => [period.id, unknown.id].includes(item.sourceId)).map((item) => `${item.type}:${item.sourceId}`).sort())
        .toEqual([`${types.end}:${period.id}`, `${types.start}:${unknown.id}`].sort());

      const inside = (await timeline('&from=2025-04-10T00:00:00.000Z&to=2025-04-11T00:00:00.000Z')).filter((item) => item.sourceId === period.id);
      expect(inside.map((item) => item.dateMatch)).toEqual(['POSSIBLE']);
      expect((await timeline('&from=2025-06-01T00:00:00.000Z&to=2025-07-01T00:00:00.000Z')).filter((item) => item.sourceId === period.id)).toEqual([]);
    });

    it('pages the timeline over mixed precisions returning every item exactly once', async () => {
      const made: string[] = [];
      for (let i = 0; i < 9; i += 1) {
        const extra = i % 3 === 0 ? { startedOn: { precision: 'MONTH', value: '2025-05' } } : i % 3 === 1 ? { startedOn: day('2025-05-01') } : { startedAt: '2025-05-01T00:00:00.000Z' };
        made.push((await create(extra).expect(201)).body.id);
      }
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const response: { body: { data: Array<{ type: string; provenance: { sourceId: string } }>; pageInfo: { nextCursor: string | null } } } = await http()
          .get(`/health/timeline?limit=2&types=${types.start}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`).set(bearer()).expect(200);
        seen.push(...response.body.data.map((item) => item.provenance.sourceId));
        cursor = response.body.pageInfo.nextCursor;
      } while (cursor);
      expect([...seen].sort()).toEqual([...made].sort());
    });
  });
});
