import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { buildHealthTimelineQuery, type TimelineQueryMode } from '../src/modules/health-timeline/health-timeline.query.js';
import { TIMELINE_DOMAINS, TimelineEventType, type TimelineCursor, type TimelineDomain, type TimelineRow } from '../src/modules/health-timeline/timeline.types.js';
import { createVerifiedAccount } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { buildHealthTimelineQuery as referenceQuery } from './reference/timeline-query-before-m25d.js';

/**
 * M2.5 stage D (plan §3.5): the query that cuts each source before merging must give exactly what the old query gave,
 * which sorted the whole history. Seeded random histories over every source, every filter and every page. Synthetic data.
 */
let seed = 20261207;
const random = (n: number) => {
  seed = (seed * 48271) % 2147483647;
  return seed % n;
};
const pick = <T>(values: readonly T[]) => values[random(values.length)];
const DAY = 86_400_000;
const base = Date.UTC(2025, 0, 1);
// few distinct moments, so that ties across and within sources are common
const instant = () => new Date(base + random(90) * DAY + pick([0, 0, 43_200_000]));
const civil = (precision: 'DAY' | 'MONTH' | 'YEAR') => {
  const date = new Date(base + random(precision === 'YEAR' ? 700 : 90) * DAY);
  if (precision === 'MONTH') date.setUTCDate(1);
  if (precision === 'YEAR') date.setUTCMonth(0, 1);
  return date;
};
/** The five columns of one partial date, at random precision. */
const partial = (field: string, precisions: readonly string[] = ['DATETIME', 'DAY', 'MONTH', 'YEAR', 'UNKNOWN']) => {
  const precision = pick(precisions);
  if (precision === 'DATETIME') return { [`${field}At`]: instant(), [`${field}Precision`]: precision, [`${field}TimeZoneSource`]: 'NOT_CAPTURED' };
  if (precision === 'UNKNOWN') return { [`${field}Precision`]: precision };
  return { [`${field}On`]: civil(precision as 'DAY'), [`${field}Precision`]: precision };
};
/** A calendar date of a profile record; `yearsEarlier` keeps a start safely before any end. */
const calendar = (on: string, precision: string, yearsEarlier = 0) => {
  const value = pick(['DAY', 'MONTH', 'YEAR', 'UNKNOWN'] as const);
  if (value === 'UNKNOWN') return { [precision]: value };
  const date = civil(value);
  date.setUTCFullYear(date.getUTCFullYear() - yearsEarlier);
  return { [on]: date, [precision]: value };
};

describe('timeline query equivalence (e2e, M2.5 stage D)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const conditions: string[] = [];
  const symptoms: string[] = [];

  async function seedHistory(userId: string) {
    const db = prisma as unknown as Record<string, { create(args: unknown): Promise<{ id: string }>; createMany(args: unknown): Promise<unknown> }>;
    const p = WORKFLOW_PROVENANCE.patientStructuredEntry;
    const many = (model: string, n: number, row: (i: number) => object) => db[model].createMany({ data: Array.from({ length: n }, (_v, i) => ({ userId, ...row(i), ...p })) });
    const one = (model: string, data: object) => db[model].create({ data: { userId, ...data, ...p } });

    const condition = (await one('medicalCondition', { name: 'C', ...partial('diagnosed') })).id;
    conditions.push(condition);
    const linked = () => (random(3) === 0 ? { conditionId: condition } : {});
    for (let i = 0; i < 6; i += 1) {
      symptoms.push((await one('symptomEntry', { name: pick(['Cramps', 'Own words']), ...(random(2) ? { termCode: 'CRAMPS', termVocabulary: 'symptom', termDisplay: 'Cramps', termVersion: 1, termMapping: 'MAPPED' } : {}), ...linked(), ...partial('started'), ...(random(2) ? partial('ended') : {}) })).id);
    }
    await many('healthEvent', 12, () => ({ type: 'OTHER', title: 'e', ...linked(), ...partial('occurred') }));
    await many('cycleRecord', 8, (i) => ({ periodStart: new Date(base + (i * 11 + random(9)) * DAY), ...(random(2) ? { periodEnd: new Date(base + 200 * DAY) } : {}) }));
    await many('reproductiveObservation', 12, () => ({ type: 'SPOTTING', observedOn: civil('DAY'), valueCode: 'LIGHT' }));
    for (let i = 0; i < 12; i += 1) await db.bleedingDay.create({ data: { userId, day: new Date(base + i * 7 * DAY), intensity: 'LIGHT', ...p } });
    const medication = (await one('medication', { name: 'M', ...linked(), ...partial('started'), ...partial('prescribed') })).id;
    await many('medicationDoseLog', 8, () => ({ medicationId: medication, status: 'TAKEN', takenAt: instant() }));
    await many('medicationDoseLog', 8, () => ({ medicationId: medication, status: 'SKIPPED', ...(random(2) ? { scheduledFor: instant() } : {}) }));
    await many('medicationReaction', 5, () => ({ medicationId: medication, name: 'r', ...partial('started'), ...(random(2) ? partial('ended') : {}) }));
    await many('measurement', 15, () => ({ type: 'WEIGHT', value: 60, unit: 'kg', unitCode: 'kg', unitMapping: 'EXACT', ...partial('measured') }));
    await many('sleepEntry', 15, () => ({ quality: 'GOOD', ...partial('started') }));
    await many('activityEntry', 12, () => ({ name: 'Walking', termMapping: 'UNMAPPED', ...partial('started') }));
    await many('foodEntry', 15, () => ({ mealType: 'LUNCH', description: 'x', ...partial('occurred') }));
    await many('hydrationEntry', 20, () => ({ amount: 1, unit: 'L', unitCode: 'L', unitMapping: 'EXACT', ...partial('occurred') }));
    await many('wellbeingCheckIn', 15, () => ({ kind: 'MOOD', rating: 3, ...partial('occurred', ['DATETIME', 'DAY']) }));
    await many('journalEntry', 8, () => ({ content: 'x', ...partial('occurred', ['DATETIME', 'DAY']) }));
    await many('pregnancy', 3, () => ({ status: 'ENDED', ...calendar('startedOn', 'startedPrecision', 4), ...calendar('endedOn', 'endedPrecision') }));
    await many('allergy', 4, (i) => ({ substance: `S${i}`, category: 'OTHER', assertion: 'SUSPECTED', clinicalStatus: 'ACTIVE', ...calendar('onsetOn', 'onsetPrecision') }));
    await many('contraceptionPeriod', 3, () => ({ method: 'CONDOM', isCurrent: false, startedPrecision: 'MONTH', startedOn: new Date(Date.UTC(2020, random(12), 1)), ...calendar('endedOn', 'endedPrecision') }));
    await db.reproductiveHistory.create({ data: { userId, menarcheOn: civil('YEAR'), menarchePrecision: 'YEAR', ...p } });
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    for (let i = 0; i < 2; i += 1) {
      const account = await createVerifiedAccount(app, prisma);
      users.push(account.userId);
      await seedHistory(account.userId);
    }
  }, 240_000);

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { id: { in: users } } });
    await app?.close();
  });

  type Args = Parameters<typeof buildHealthTimelineQuery>[0];
  const run = async (build: typeof buildHealthTimelineQuery, args: Args) => prisma.$queryRaw<TimelineRow[]>(build(args));
  const cursorOf = (row: TimelineRow): TimelineCursor => ({
    version: 2, ownerId: '', filterKey: '', occurredAt: (row.occurredAt ?? new Date(0)).toISOString(), precisionRank: row.precisionRank, type: row.type, sourceId: row.sourceId,
  });

  /** Every page of both queries for one set of filters; returns how many rows were compared. */
  async function compare(actorId: string, filters: Args['filters'], limit: number, includePredictions: boolean, mode: TimelineQueryMode, label: string): Promise<number> {
    let cursor: TimelineCursor | null = null;
    let seen = 0;
    for (let page = 0; page < 500; page += 1) {
      const args = { actorId, filters, cursor, limit, includePredictions, mode };
      const [expected, actual] = [await run(referenceQuery as typeof buildHealthTimelineQuery, args), await run(buildHealthTimelineQuery, args)];
      expect(actual, `${label} page ${page}`).toEqual(expected);
      if (mode === 'undatedCount' || expected.length <= limit) return seen + expected.length;
      cursor = cursorOf(expected[limit - 1]);
      seen += limit;
    }
    throw new Error(`${label}: paging did not end`);
  }

  it('is not an empty comparison: the history covers every source and every precision', async () => {
    const rows = await run(buildHealthTimelineQuery, { actorId: users[0], filters: {}, cursor: null, limit: 5000, includePredictions: true });
    const undated = await run(buildHealthTimelineQuery, { actorId: users[0], filters: {}, cursor: null, limit: 5000, includePredictions: true, mode: 'undated' });
    expect(new Set(rows.map((row) => row.sourceType)).size).toBeGreaterThanOrEqual(19);
    expect(new Set(rows.map((row) => row.datePrecision))).toEqual(new Set(['DATETIME', 'DAY', 'MONTH', 'YEAR']));
    expect(undated.length).toBeGreaterThan(10);
  });

  it('can answer each large source from its index: an expression that drifts would stop matching', async () => {
    const query = buildHealthTimelineQuery({ actorId: users[0], filters: {}, cursor: null, limit: 20, includePredictions: false });
    const plan = await prisma.$transaction(async (tx) => {
      // with sequential and bitmap scans discouraged, an index that matches the sort key is chosen
      await tx.$executeRawUnsafe('SET LOCAL enable_seqscan = off');
      await tx.$executeRawUnsafe('SET LOCAL enable_bitmapscan = off');
      await tx.$executeRawUnsafe('SET LOCAL enable_sort = off');
      return tx.$queryRawUnsafe<Array<{ 'QUERY PLAN': string }>>(`EXPLAIN ${query.text}`, ...query.values);
    });
    const used = plan.map((row) => row['QUERY PLAN']).join('\n');
    for (const index of [
      'SleepEntry_timeline_idx', 'ActivityEntry_timeline_idx', 'FoodEntry_timeline_idx', 'HydrationEntry_timeline_idx', 'WellbeingCheckIn_timeline_idx',
      'JournalEntry_timeline_idx', 'Measurement_timeline_idx', 'SymptomEntry_timeline_idx', 'SymptomEntry_timeline_end_idx', 'MedicationDoseLog_timeline_idx',
      'ReproductiveObservation_timeline_idx', 'BleedingDay_timeline_idx',
    ]) {
      expect(used, index).toContain(index);
    }
  });

  it('gives identical pages with no filter, at several page sizes, dated, undated and counted', async () => {
    let compared = 0;
    for (const actor of users) {
      for (const limit of [1, 3, 17, 100]) {
        for (const mode of ['dated', 'undated', 'undatedCount'] as const) compared += await compare(actor, {}, limit, true, mode, `${mode} limit ${limit}`);
      }
    }
    expect(compared).toBeGreaterThan(1500);
  }, 600_000);

  it('gives identical pages under random combinations of every filter', async () => {
    const types = Object.values(TimelineEventType);
    const domains = Object.keys(TIMELINE_DOMAINS) as TimelineDomain[];
    for (let round = 0; round < 150; round += 1) {
      const filters: Args['filters'] = {};
      if (random(2)) {
        const from = new Date(base + (random(110) - 10) * DAY + pick([0, 43_200_000, 3_600_000]));
        if (random(3)) filters.from = from.toISOString();
        if (random(3)) filters.to = new Date(from.getTime() + pick([0, 1, 5, 40, 400]) * DAY).toISOString();
      }
      if (random(4) === 0) filters.types = [...new Set([pick(types), pick(types), pick(types)])];
      if (random(5) === 0) filters.domains = [pick(domains)];
      const record = random(14);
      if (record < 2) filters.conditionId = pick(conditions);
      if (record === 2) filters.symptomCode = 'CRAMPS';
      if (record === 3) filters.symptomId = pick(symptoms);
      const mode = random(6) === 0 ? pick(['undated', 'undatedCount'] as const) : 'dated';
      await compare(pick(users), filters, pick([1, 2, 7, 50]), random(2) === 1, mode, `round ${round} ${mode} ${JSON.stringify(filters)}`);
    }
  }, 600_000);
});
