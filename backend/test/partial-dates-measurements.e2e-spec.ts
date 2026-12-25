import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/** M2.8 stage D: partial dates on measurements, including blood-pressure pairs, ordering, paging and range filters. */
describe('Partial dates on measurements (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: { id: string; token: string };
  let other: { id: string; token: string };
  const userIds: string[] = [];

  const bearer = (token = owner.token) => ({ Authorization: `Bearer ${token}` });
  const http = () => request(app.getHttpServer());
  const day = (value: string) => ({ precision: 'DAY', value });
  const month = (value: string) => ({ precision: 'MONTH', value });
  const UNKNOWN = { precision: 'UNKNOWN', value: null };
  const STATED = { value: null, precision: 'UNKNOWN', basis: 'USER_REPORTED' };

  type Row = { id: string; measuredAt: string | null; measuredOn: { precision: string; value: string | null } };
  const create = (extra: object) => http().post('/health/measurements').set(bearer()).send({ type: 'WEIGHT', value: 60, unit: 'kg', ...extra });
  const patch = (id: string, extra: object, token?: string) => http().patch(`/health/measurements/${id}`).set(bearer(token)).send(extra);
  const list = async (query = '') => (await http().get(`/health/measurements?limit=100${query}`).set(bearer()).expect(200)).body.data as Row[];
  const make = async (extra: object) => (await create(extra).expect(201)).body.id as string;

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
    await prisma.measurement.deleteMany({ where: { userId: { in: [owner.id, other.id] } } });
  });

  afterAll(async () => {
    try {
      await prisma?.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      await app?.close();
    }
  });

  it.each([{ precision: 'YEAR', value: '2019' }, { precision: 'MONTH', value: '2021-07' }, { precision: 'DAY', value: '2024-02-29' }])(
    'keeps a time of %j exactly as precise as given', async (measuredOn) => {
      const created = (await create({ measuredOn }).expect(201)).body;
      expect(created).toMatchObject({ measuredOn, measuredAt: null });
    });

  it('keeps the legacy instant as before, records a stated unknown, and always needs a time', async () => {
    const exact = (await create({ measuredAt: '2026-01-10T08:30:00.000Z' }).expect(201)).body;
    expect(exact).toMatchObject({ measuredAt: '2026-01-10T08:30:00.000Z', measuredOn: { precision: 'DATETIME', timeZoneSource: 'NOT_CAPTURED' } });
    expect((await patch(exact.id, { measuredAt: '2026-01-10T08:30:00.000Z' }).expect(200)).body.revision).toBe(1);
    expect((await create({ measuredOn: UNKNOWN }).expect(201)).body).toMatchObject({ measuredAt: null, measuredOn: STATED });

    await prisma.measurement.deleteMany({ where: { userId: owner.id } });
    await create({}).expect(400);
    await create({ measuredOn: null }).expect(400);
    await create({ measuredAt: null }).expect(400);
    await create({ measuredOn: day('2026-01-01'), measuredAt: '2026-01-01T00:00:00.000Z' }).expect(400);
    await create({ measuredOn: day('2026-02-30') }).expect(400);
    expect(await list()).toEqual([]);

    const id = await make({ measuredOn: day('2026-01-01') });
    await patch(id, { measuredOn: null }).expect(400);
    await patch(id, { measuredAt: null }).expect(400);
    await patch(id, { measuredOn: month('2026-02') }, other.token).expect(404);
    expect((await patch(id, { measuredOn: month('2026-02') }).expect(200)).body).toMatchObject({ measuredOn: month('2026-02'), revision: 2 });
    const audit = await prisma.auditEvent.findFirst({ where: { resourceId: id, action: 'UPDATE' } });
    expect((audit!.metadata as { changedFields: string[] }).changedFields).toEqual(['measuredOn']);
  });

  it('orders newest first across mixed precisions, an unknown time by when it was saved', async () => {
    const year = await make({ measuredOn: { precision: 'YEAR', value: '2020' } });
    const instant = await make({ measuredAt: '2022-05-05T00:00:00.000Z' });
    const inMonth = await make({ measuredOn: month('2023-04') });
    const inDay = await make({ measuredOn: day('2021-12-31') });
    const unknown = await make({ measuredOn: UNKNOWN });
    expect((await list()).map((row) => row.id)).toEqual([unknown, inMonth, instant, inDay, year]);
  });

  it('pages over many mixed precisions and ties, returning every reading exactly once in the list order', async () => {
    // A seeded mix with many identical sort keys: the same instant, the same day and the same month start.
    let seed = 7;
    const next = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    const shapes = [
      { measuredAt: '2025-05-01T00:00:00.000Z' }, { measuredOn: day('2025-05-01') }, { measuredOn: month('2025-05') },
      { measuredOn: { precision: 'YEAR', value: '2025' } }, { measuredAt: '2025-05-01T00:00:00.001Z' }, { measuredOn: UNKNOWN },
      { measuredOn: day('2024-12-31') }, { measuredAt: '2025-06-15T12:00:00.000Z' },
    ];
    for (let i = 0; i < 40; i += 1) await make(shapes[next(shapes.length)]);
    const whole = (await list()).map((row) => row.id);
    expect(whole).toHaveLength(40);

    for (const limit of [1, 3, 7]) {
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const page: { body: { data: Row[]; nextCursor: string | null } } = await http()
          .get(`/health/measurements?limit=${limit}${cursor ? `&cursor=${cursor}` : ''}`).set(bearer()).expect(200);
        seen.push(...page.body.data.map((row) => row.id));
        cursor = page.body.nextCursor;
      } while (cursor);
      expect(seen, `limit ${limit}`).toEqual(whole);
    }
  });

  it('refuses a cursor that is unknown, another account\'s, or outside the filters', async () => {
    const mine = await make({ measuredOn: day('2026-01-01') });
    const theirs = (await http().post('/health/measurements').set(bearer(other.token)).send({ type: 'WEIGHT', value: 60, unit: 'kg', measuredOn: day('2026-01-01') }).expect(201)).body.id;
    for (const cursor of [theirs, 'nothing', `${mine}' OR '1'='1`]) {
      await http().get(`/health/measurements?cursor=${encodeURIComponent(cursor)}`).set(bearer()).expect(400);
    }
    await http().get(`/health/measurements?cursor=${mine}&type=HEIGHT`).set(bearer()).expect(400);
    await http().get(`/health/measurements?cursor=${mine}&from=2027-01-01T00:00:00.000Z`).set(bearer()).expect(400);
  });

  it('filters by range: an instant inside it, a period that may overlap it, never an unknown time', async () => {
    const early = await make({ measuredAt: '2026-04-09T23:59:59.999Z' });
    const onFrom = await make({ measuredAt: '2026-04-10T00:00:00.000Z' });
    const onTo = await make({ measuredAt: '2026-04-20T00:00:00.000Z' });
    const late = await make({ measuredAt: '2026-04-20T00:00:00.001Z' });
    const april = await make({ measuredOn: month('2026-04') });
    const june = await make({ measuredOn: month('2026-06') });
    const dayBefore = await make({ measuredOn: day('2026-04-09') });
    await make({ measuredOn: UNKNOWN });

    const found = (await list('&from=2026-04-10T00:00:00.000Z&to=2026-04-20T00:00:00.000Z')).map((row) => row.id);
    // the 9th can still be the 10th somewhere on Earth, so it may overlap
    expect(found.sort()).toEqual([onFrom, onTo, april, dayBefore].sort());
    expect(found).not.toContain(early);
    expect(found).not.toContain(late);
    expect(found).not.toContain(june);
    expect((await list('&from=2026-04-10T13:00:00.000Z')).map((row) => row.id)).not.toContain(dayBefore);
  });

  describe('blood pressure', () => {
    const record = (extra: object) => http().post('/health/measurements/blood-pressure').set(bearer()).send({ systolic: 120, diastolic: 80, unit: 'mmHg', ...extra });

    it('carries one date on both readings, through creation and correction', async () => {
      const created = (await record({ measuredOn: month('2025-03') }).expect(201)).body;
      expect(created).toMatchObject({ measuredAt: null, measuredOn: month('2025-03'), systolic: { measuredOn: month('2025-03') }, diastolic: { measuredOn: month('2025-03') } });

      const corrected = (await http().patch(`/health/measurements/blood-pressure/${created.pairingId}`).set(bearer()).send({ measuredOn: day('2025-03-14') }).expect(200)).body;
      expect(corrected).toMatchObject({ measuredOn: day('2025-03-14'), systolic: { measuredOn: day('2025-03-14') }, diastolic: { measuredOn: day('2025-03-14') } });
      const rows = await prisma.measurement.findMany({ where: { pairingId: created.pairingId } });
      expect(new Set(rows.map((row) => `${row.measuredPrecision}|${row.measuredOn?.toISOString()}|${row.measuredAt?.toISOString() ?? "none"}`)).size).toBe(1);

      const read = (await http().get(`/health/measurements/blood-pressure/${created.pairingId}`).set(bearer()).expect(200)).body;
      expect(read.measuredOn).toEqual(day('2025-03-14'));
    });

    it('keeps the legacy instant, allows a stated unknown, and needs a time', async () => {
      expect((await record({ measuredAt: '2026-01-01T08:00:00.000Z' }).expect(201)).body.measuredAt).toBe('2026-01-01T08:00:00.000Z');
      expect((await record({ measuredOn: UNKNOWN }).expect(201)).body.measuredOn).toEqual(STATED);
      const before = await prisma.measurement.count({ where: { userId: owner.id } });
      await record({}).expect(400);
      expect(await prisma.measurement.count({ where: { userId: owner.id } })).toBe(before);
    });
  });

  it('puts a period on the timeline as a period and an unknown time with the undated items', async () => {
    const period = await make({ measuredOn: month('2025-04') });
    const unknown = await make({ measuredOn: UNKNOWN });
    type Item = { provenance: { sourceId: string }; occurredAt: string | null; date: unknown };
    const dated = (await http().get('/health/timeline?limit=100&types=MEASUREMENT').set(bearer()).expect(200)).body.data as Item[];
    expect(dated.map((item) => item.provenance.sourceId)).toEqual([period]);
    expect(dated[0]).toMatchObject({ occurredAt: null, date: { value: '2025-04', precision: 'MONTH' } });
    const undated = (await http().get('/health/timeline/undated?limit=100&types=MEASUREMENT').set(bearer()).expect(200)).body.data as Item[];
    expect(undated.map((item) => item.provenance.sourceId)).toEqual([unknown]);
  });
});
