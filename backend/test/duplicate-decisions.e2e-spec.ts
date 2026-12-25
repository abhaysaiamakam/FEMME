import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { DUPLICATE_TYPES, type DuplicateType } from '../src/modules/duplicates/duplicate-rules.js';
import { DuplicatesService } from '../src/modules/duplicates/duplicates.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * M2.4 stage B (plan §3.3, §3.4): "keep both" and undo. Decisions are a log, subject-specific and audited with ids only;
 * no record is ever changed by them. Synthetic data.
 */
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const instant = new Date('2026-03-10T08:00:00.000Z');
const SECRET = 'ZEBRAWORD';

/** One duplicated record of each type: the model and its data. */
const SAMPLES: Record<DuplicateType, [string, Record<string, unknown>]> = {
  PERIOD: ['cycleRecord', { periodStart: day('2026-03-01'), cycleNotes: SECRET }],
  SYMPTOM: ['symptomEntry', { name: SECRET, startedOn: day('2026-03-10'), startedPrecision: 'DAY' }],
  MEASUREMENT: ['measurement', { type: 'WEIGHT', value: '60', unit: 'kg', unitCode: 'kg', unitMapping: 'EXACT', measuredAt: instant, measuredPrecision: 'DATETIME', measuredTimeZoneSource: 'NOT_CAPTURED' }],
  LABORATORY_RESULT: ['laboratoryResult', { testName: SECRET, value: '2', unit: 'x', collectedOn: day('2026-03-10'), collectedPrecision: 'DAY' }],
  SLEEP: ['sleepEntry', { startedAt: new Date('2026-03-09T22:00:00Z'), startedPrecision: 'DATETIME', startedTimeZoneSource: 'NOT_CAPTURED', endedAt: instant, endedPrecision: 'DATETIME', endedTimeZoneSource: 'NOT_CAPTURED' }],
  ACTIVITY: ['activityEntry', { name: SECRET, termMapping: 'UNMAPPED', startedAt: instant, startedPrecision: 'DATETIME', startedTimeZoneSource: 'NOT_CAPTURED' }],
  CYCLE_OBSERVATION: ['reproductiveObservation', { type: 'SPOTTING', observedOn: day('2026-03-10'), valueCode: 'PRESENT' }],
  MEDICATION: ['medication', { name: SECRET, startedOn: day('2026-01-01'), startedPrecision: 'DAY' }],
  CONDITION: ['medicalCondition', { name: SECRET, status: 'ACTIVE' }],
  ALLERGY: ['allergy', { substance: SECRET, category: 'FOOD', assertion: 'SUSPECTED' }],
  HEALTH_EVENT: ['healthEvent', { type: 'APPOINTMENT', title: SECRET, occurredOn: day('2026-03-10'), occurredPrecision: 'DAY' }],
};

describe('duplicate decisions (e2e, M2.4 stage B)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { userId: created.userId, token: (await login(app, created)).accessToken };
  };
  type Her = Awaited<ReturnType<typeof account>>;
  const auth = (her: Her) => ({ Authorization: `Bearer ${her.token}` });
  const model = (name: string) => (prisma as unknown as Record<string, { create(a: unknown): Promise<{ id: string }>; findMany(a: unknown): Promise<unknown[]> }>)[name];
  /** Two identical records of one type; returns their ids. */
  const twins = async (her: Her, type: DuplicateType, over: Record<string, unknown> = {}) => {
    const [name, data] = SAMPLES[type];
    const create = () => model(name).create({ data: { userId: her.userId, ...WORKFLOW_PROVENANCE.patientStructuredEntry, ...data, ...over } });
    return [(await create()).id, (await create()).id].sort();
  };
  const candidates = async (her: Her, type: DuplicateType, query = '') => (await http().get(`/health/duplicates?type=${type}${query}`).set(auth(her)).expect(200)).body;
  const keepBoth = (her: Her, type: DuplicateType, recordIds: string[]) => http().post('/health/duplicates/decisions').set(auth(her)).send({ type, recordIds, choice: 'KEEP_BOTH' });
  const undo = (her: Her, id: string) => http().post(`/health/duplicates/decisions/${id}/undo`).set(auth(her));
  const decisions = async (her: Her, type: DuplicateType, query = '') => (await http().get(`/health/duplicates/decisions?type=${type}${query}`).set(auth(her)).expect(200)).body;
  const audits = (her: Her) => prisma.auditEvent.findMany({ where: { actorId: her.userId, resourceType: 'DUPLICATE_DECISION' }, orderBy: { occurredAt: 'asc' } });
  const stored = (her: Her) => prisma.duplicateDecision.findMany({ where: { userId: her.userId }, orderBy: { decidedAt: 'asc' } });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 120_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it.each(DUPLICATE_TYPES)('%s: keep both closes the pair, undo opens it, and no record changes', async (type) => {
    const her = await account();
    const ids = await twins(her, type);
    const [name] = SAMPLES[type];
    const records = async () => JSON.stringify([await model(name).findMany({ where: { userId: her.userId }, orderBy: { id: 'asc' } }), await prisma.recordRevision.count({ where: { userId: her.userId } })]);
    const before = await records();
    expect((await candidates(her, type)).data).toHaveLength(1);

    const made = (await keepBoth(her, type, ids).expect(201)).body;
    expect(made).toEqual({ id: expect.any(String), type, recordIds: ids, choice: 'KEEP_BOTH', decidedAt: expect.any(String), undoneAt: null, appliesNow: true });
    expect((await candidates(her, type)).data).toEqual([]);
    expect((await stored(her))[0]).toMatchObject({ userId: her.userId, actorId: her.userId, firstId: ids[0], secondId: ids[1], undoneAt: null, undoneById: null });

    const undone = (await undo(her, made.id).expect(200)).body;
    expect(undone).toMatchObject({ id: made.id, undoneAt: expect.any(String), appliesNow: false });
    expect((await candidates(her, type)).data).toHaveLength(1);
    expect((await stored(her))[0]).toMatchObject({ id: made.id, undoneById: her.userId });
    expect(await records()).toBe(before);

    const events = await audits(her);
    expect(events.map((event) => (event.metadata as { operation: string }).operation)).toEqual(['duplicate_keep_both', 'duplicate_decision_undone']);
    for (const event of events) {
      expect(event.resourceId).toBe(made.id);
      expect(event.metadata).toEqual({ operation: expect.any(String), subjectId: her.userId, actorId: her.userId, recordType: type, recordIds: ids, choice: 'KEEP_BOTH' });
    }
    expect(JSON.stringify([events, await stored(her)])).not.toContain(SECRET);
  });

  it('is safe to repeat, in either order of the two ids, also at the same moment', async () => {
    const her = await account();
    const ids = await twins(her, 'PERIOD');
    const first = await Promise.all(Array.from({ length: 8 }, (_v, i) => keepBoth(her, 'PERIOD', i % 2 ? ids : [...ids].reverse())));
    expect(first.map((response) => response.status)).toEqual(Array(8).fill(201));
    expect(new Set(first.map((response) => response.body.id)).size).toBe(1);
    expect((await keepBoth(her, 'PERIOD', ids).expect(201)).body.id).toBe(first[0].body.id);
    expect(await stored(her)).toHaveLength(1);
    expect(await audits(her)).toHaveLength(1);

    const undone = await Promise.all(Array.from({ length: 6 }, () => undo(her, first[0].body.id)));
    expect(undone.map((response) => response.status)).toEqual(Array(6).fill(200));
    expect(new Set(undone.map((response) => response.body.undoneAt)).size).toBe(1);
    expect(await audits(her)).toHaveLength(2);

    // after an undo, a new decision is a new entry; the old one stays in the log
    const again = (await keepBoth(her, 'PERIOD', ids).expect(201)).body;
    expect(again.id).not.toBe(first[0].body.id);
    expect((await decisions(her, 'PERIOD')).data.map((row: { id: string; appliesNow: boolean }) => [row.id, row.appliesNow])).toEqual([[again.id, true], [first[0].body.id, false]]);
  });

  it('offers the pair again when either record is corrected, and keeps the earlier decision', async () => {
    const her = await account();
    for (const side of [0, 1]) {
      await prisma.cycleRecord.deleteMany({ where: { userId: her.userId } });
      const ids = await twins(her, 'PERIOD');
      const made = (await keepBoth(her, 'PERIOD', ids).expect(201)).body;
      await http().patch(`/health/cycles/${ids[side]}`).set(auth(her)).send({ periodEnd: '2026-03-04' }).expect(200);
      expect((await candidates(her, 'PERIOD')).data).toHaveLength(1);
      const listed = (await decisions(her, 'PERIOD')).data.find((row: { id: string }) => row.id === made.id);
      expect(listed).toMatchObject({ appliesNow: false, undoneAt: null });
      const renewed = (await keepBoth(her, 'PERIOD', ids).expect(201)).body;
      expect(renewed.id).not.toBe(made.id);
      expect((await candidates(her, 'PERIOD')).data).toEqual([]);
    }
  });

  // there and back again, so that the two readings are equal once more and only the version differs
  it.each([['systolic', 121, 120], ['diastolic', 81, 80]])('treats a blood pressure as changed when only its %s was corrected', async (part, other, back) => {
    const her = await account();
    const write = () => http().post('/health/measurements/blood-pressure').set(auth(her)).send({ systolic: 120, diastolic: 80, unit: 'mmHg', measuredAt: instant.toISOString() }).expect(201);
    await write();
    await write();
    const ids = (await candidates(her, 'MEASUREMENT')).data[0].records.map((record: { id: string }) => record.id);
    await keepBoth(her, 'MEASUREMENT', ids).expect(201);
    expect((await candidates(her, 'MEASUREMENT')).data).toEqual([]);
    for (const value of [other, back]) await http().patch(`/health/measurements/blood-pressure/${ids[0]}`).set(auth(her)).send({ [part]: value }).expect(200);
    expect((await candidates(her, 'MEASUREMENT')).data).toHaveLength(1);
    expect((await decisions(her, 'MEASUREMENT')).data[0].appliesNow).toBe(false);
  });

  it('shows a decision as no longer applying once a record is deleted', async () => {
    const her = await account();
    const ids = await twins(her, 'PERIOD');
    await keepBoth(her, 'PERIOD', ids).expect(201);
    await http().delete(`/health/cycles/${ids[0]}`).set(auth(her)).expect(200);
    expect((await decisions(her, 'PERIOD')).data).toEqual([expect.objectContaining({ recordIds: ids, appliesNow: false, undoneAt: null })]);
  });

  it('keeps her place when she decides the last pair of a page', async () => {
    const her = await account();
    for (const month of ['01', '02', '03']) await twins(her, 'PERIOD', { periodStart: day(`2026-${month}-01`) });
    const one = await candidates(her, 'PERIOD', '&limit=1');
    await keepBoth(her, 'PERIOD', one.data[0].records.map((record: { id: string }) => record.id)).expect(201);
    const two = await candidates(her, 'PERIOD', `&limit=1&cursor=${one.nextCursor}`);
    expect(two.data[0].records[0].fields.periodStart).toBe('2026-02-01');
    expect(two.nextCursor).not.toBeNull();
    const rest = await candidates(her, 'PERIOD');
    expect(rest.data.map((pair: { records: Array<{ fields: { periodStart: string } }> }) => pair.records[0].fields.periodStart)).toEqual(['2026-02-01', '2026-01-01']);
    expect(rest.nextCursor).toBeNull();
  });

  it('pages the decision log newest first', async () => {
    const her = await account();
    const made: string[] = [];
    for (const month of ['01', '02', '03']) made.push((await keepBoth(her, 'PERIOD', await twins(her, 'PERIOD', { periodStart: day(`2026-${month}-01`) })).expect(201)).body.id);
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page: { data: Array<{ id: string }>; nextCursor: string | null } = await decisions(her, 'PERIOD', `&limit=2${cursor ? `&cursor=${cursor}` : ''}`);
      seen.push(...page.data.map((row) => row.id));
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen).toEqual([...made].reverse());
    await http().get('/health/duplicates/decisions?type=PERIOD&cursor=unknown').set(auth(her)).expect(400);
  });

  it('refuses everything that is not exactly right, and changes nothing', async () => {
    const her = await account();
    const other = await account();
    const mine = await twins(her, 'PERIOD');
    const theirs = await twins(other, 'PERIOD');
    const unrelated = (await twins(her, 'PERIOD', { periodStart: day('2025-01-01') }))[0];
    const symptom = await twins(her, 'SYMPTOM');
    const state = async () => JSON.stringify([await prisma.duplicateDecision.count({ where: { userId: { in: [her.userId, other.userId] } } }), (await audits(her)).length, (await candidates(her, 'PERIOD')).data.length]);
    const before = await state();

    const post = (body: object) => http().post('/health/duplicates/decisions').set(auth(her)).send(body);
    const good = { type: 'PERIOD', recordIds: mine, choice: 'KEEP_BOTH' };
    for (const recordIds of [theirs, [mine[0], theirs[0]], [mine[0], randomUUID()], [mine[0], unrelated], symptom]) {
      const refused = await post({ ...good, recordIds }).expect(409);
      expect(refused.body).toMatchObject({ error: 'NOT_A_CURRENT_CANDIDATE', message: 'These two records are not a possible duplicate now' });
    }
    for (const body of [
      { ...good, recordIds: [mine[0]] }, { ...good, recordIds: [mine[0], mine[0]] }, { ...good, recordIds: [...mine, unrelated] }, { ...good, recordIds: 'x' }, { ...good, recordIds: [mine[0], 'a~b'] },
      { ...good, choice: 'SAME_THING' }, { ...good, choice: 'DISCARD_IMPORT' }, { ...good, choice: undefined }, { ...good, type: 'JOURNAL' },
      { ...good, keptId: mine[0] }, { ...good, source: 'DEVICE_IMPORTED' }, { ...good, userId: other.userId }, { ...good, actorId: other.userId },
    ]) {
      await post(body).expect(400);
    }
    await http().post('/health/duplicates/decisions').send(good).expect(401);
    await http().get('/health/duplicates/decisions?type=PERIOD').expect(401);
    expect(await state()).toBe(before);

    const made = (await keepBoth(her, 'PERIOD', mine).expect(201)).body;
    await undo(other, made.id).expect(404);
    await undo(her, randomUUID()).expect(404);
    await http().post(`/health/duplicates/decisions/${made.id}/undo`).expect(401);
    expect((await decisions(other, 'PERIOD')).data).toEqual([]);
    const service = app.get(DuplicatesService);
    await expect(service.decide(other.userId, her.userId, { type: 'PERIOD', recordIds: mine, choice: 'KEEP_BOTH' })).rejects.toMatchObject({ status: 403 });
    await expect(service.listDecisions(other.userId, her.userId, { type: 'PERIOD' })).rejects.toMatchObject({ status: 403 });
    await expect(service.undo(other.userId, her.userId, made.id)).rejects.toMatchObject({ status: 404 });
    expect((await stored(her))[0].undoneAt).toBeNull();
  });

  it('goes with her account', async () => {
    const her = await account();
    await keepBoth(her, 'PERIOD', await twins(her, 'PERIOD')).expect(201);
    await prisma.user.delete({ where: { id: her.userId } });
    expect(await prisma.duplicateDecision.count({ where: { userId: her.userId } })).toBe(0);
  });
});
