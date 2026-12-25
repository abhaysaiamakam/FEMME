import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import type { DuplicateType } from '../src/modules/duplicates/duplicate-rules.js';
import { DuplicatesService } from '../src/modules/duplicates/duplicates.service.js';
import { SET_ASIDE_TYPES } from '../src/modules/duplicates/reconciliation-eligibility.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * M2.4 stage A, gates 4 and 6: for every record type, a matching pair is offered and each differing detail suppresses it,
 * through the real API and database; the list is hers only and changes nothing. Synthetic data.
 */
type Data = Record<string, unknown>;
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const at = (value: string) => new Date(value);
const onDay = (field: string, value: string): Data => ({ [`${field}On`]: day(value), [`${field}At`]: null, [`${field}Precision`]: 'DAY', [`${field}TimeZoneSource`]: null });
const exact = (field: string, value: string): Data => ({ [`${field}At`]: at(value), [`${field}On`]: null, [`${field}Precision`]: 'DATETIME', [`${field}TimeZoneSource`]: 'NOT_CAPTURED' });
const month = (field: string, value: string): Data => ({ [`${field}On`]: day(`${value}-01`), [`${field}At`]: null, [`${field}Precision`]: 'MONTH', [`${field}TimeZoneSource`]: null });

interface Case {
  type: DuplicateType;
  model: string;
  base: Data;
  /** Changes to the second record that still leave a possible duplicate. */
  offered: Record<string, Data>;
  /** Changes to the second record, or [first, second], that must suppress the pair. */
  suppressed: Record<string, Data | [Data, Data]>;
}

const weight = { type: 'WEIGHT', value: '60', unit: 'kg', unitCode: 'kg', unitMapping: 'EXACT', ...exact('measured', '2026-03-10T08:00:00Z') };
const lab = { testName: 'Synthetic TSH', value: '2.1', unit: 'mIU/L', ...onDay('collected', '2026-03-10') };

const CASES: Case[] = [
  {
    type: 'PERIOD', model: 'cycleRecord', base: { periodStart: day('2026-03-01'), periodEnd: day('2026-03-05') },
    offered: { 'same dates': {}, 'seven days later': { periodStart: day('2026-03-08'), periodEnd: null }, 'another intensity': { bleedingIntensity: 'HEAVY' } },
    suppressed: { 'eight days later': { periodStart: day('2026-03-09'), periodEnd: day('2026-03-12') } },
  },
  {
    type: 'SYMPTOM', model: 'symptomEntry', base: { name: 'Synthetic ache', severity: 'MILD', painScore: 3, bodyLocation: 'head', ...onDay('started', '2026-03-10') },
    offered: { 'same entry': {}, 'case and spacing': { name: '  synthetic   ACHE ' }, 'detail left empty': { severity: null, painScore: null, bodyLocation: null } },
    suppressed: {
      'another name': { name: 'Synthetic itch' }, 'another day': onDay('started', '2026-03-11'), 'another severity': { severity: 'SEVERE' }, 'another pain score': { painScore: 4 },
      'another location': { bodyLocation: 'back' }, 'only a month': month('started', '2026-03'),
      'times 11 minutes apart': [exact('started', '2026-03-10T08:00:00Z'), exact('started', '2026-03-10T08:11:00Z')],
      'another end': [onDay('ended', '2026-03-11'), onDay('ended', '2026-03-12')],
    },
  },
  {
    type: 'MEASUREMENT', model: 'measurement', base: weight,
    offered: { 'same reading': {}, 'ten minutes later': exact('measured', '2026-03-10T08:10:00Z'), 'same mass in grams': { value: '60000', unit: 'g', unitCode: 'g' }, 'only the day': onDay('measured', '2026-03-10') },
    suppressed: { 'a different value': { value: '60.1' }, 'eleven minutes later': exact('measured', '2026-03-10T08:11:00Z'), 'another type': { type: 'HEART_RATE', unit: '/min', unitCode: '/min' }, 'only a month': month('measured', '2026-03') },
  },
  {
    type: 'LABORATORY_RESULT', model: 'laboratoryResult', base: lab,
    offered: { 'same result': {}, 'laboratory stated once': { laboratoryName: 'Synthetic Lab' } },
    suppressed: {
      'another value': { value: '2.2' }, 'another unit': { unit: 'IU/L' }, 'another test': { testName: 'Synthetic T4' }, 'another day': onDay('collected', '2026-03-11'),
      'another laboratory': [{ laboratoryName: 'North' }, { laboratoryName: 'South' }], 'another time': [exact('collected', '2026-03-10T08:00:00Z'), exact('collected', '2026-03-10T09:00:00Z')],
      'no value on either': [{ value: null }, { value: null }], 'codes that differ': [{ testCode: 'a' }, { testCode: 'b' }],
    },
  },
  {
    type: 'SLEEP', model: 'sleepEntry', base: { ...exact('started', '2026-03-09T22:00:00Z'), ...exact('ended', '2026-03-10T06:00:00Z'), quality: 'GOOD' },
    offered: { 'same night': {}, 'overlapping': { ...exact('started', '2026-03-10T05:00:00Z'), ...exact('ended', '2026-03-10T07:00:00Z') } },
    suppressed: { 'touching, not overlapping': { ...exact('started', '2026-03-10T06:00:00Z'), ...exact('ended', '2026-03-10T07:00:00Z') }, 'another quality': { quality: 'POOR' }, 'only days': { ...onDay('started', '2026-03-09'), ...onDay('ended', '2026-03-10') } },
  },
  {
    type: 'ACTIVITY', model: 'activityEntry', base: { name: 'Synthetic walk', termMapping: 'UNMAPPED', durationMinutes: 30, effort: 'LIGHT', ...exact('started', '2026-03-10T08:00:00Z') },
    offered: { 'same session': {}, 'fifteen minutes later': exact('started', '2026-03-10T08:15:00Z') },
    suppressed: { 'sixteen minutes later': exact('started', '2026-03-10T08:16:00Z'), 'another activity': { name: 'Synthetic swim' }, 'another duration': { durationMinutes: 45 }, 'another effort': { effort: 'VIGOROUS' }, 'only the day': onDay('started', '2026-03-10') },
  },
  {
    type: 'CYCLE_OBSERVATION', model: 'reproductiveObservation', base: { type: 'SPOTTING', observedOn: day('2026-03-10'), valueCode: 'PRESENT' },
    offered: { 'same observation': {} },
    suppressed: { 'another day': { observedOn: day('2026-03-11') }, 'another value': { valueCode: 'ABSENT' }, 'another observed time': [{ observedAt: at('2026-03-10T08:00:00Z') }, { observedAt: at('2026-03-10T20:00:00Z') }] },
  },
  {
    type: 'MEDICATION', model: 'medication', base: { name: 'Synthetic medicine', strength: '10 mg', route: 'oral', ...onDay('started', '2026-01-01') },
    offered: { 'same entry': {}, 'later start, still open': onDay('started', '2026-02-01') },
    suppressed: {
      'another medicine': { name: 'Synthetic other' }, 'another strength': { strength: '20 mg' }, 'another route': { route: 'topical' }, 'start unknown': { startedOn: null, startedPrecision: null },
      'ended before the other started': [onDay('ended', '2026-01-31'), onDay('started', '2026-02-01')],
    },
  },
  {
    type: 'CONDITION', model: 'medicalCondition', base: { name: 'Synthetic condition', status: 'ACTIVE' },
    offered: { 'same entry': {}, 'dated once': onDay('diagnosed', '2026-01-01') },
    suppressed: { 'another condition': { name: 'Synthetic other' }, 'another status': { status: 'RESOLVED' }, 'resolved before the other was diagnosed': [onDay('resolved', '2025-01-31'), onDay('diagnosed', '2026-02-01')] },
  },
  {
    type: 'ALLERGY', model: 'allergy', base: { substance: 'Synthetic substance', category: 'FOOD', assertion: 'SUSPECTED', reaction: 'rash', severity: 'MILD' },
    offered: { 'same entry': {}, 'reaction left empty': { reaction: null, severity: null } },
    suppressed: { 'another substance': { substance: 'Synthetic other' }, 'another reaction': { reaction: 'swelling' }, 'another severity': { severity: 'SEVERE' }, 'another assertion': { assertion: 'REACTION_REPORTED' } },
  },
  {
    type: 'HEALTH_EVENT', model: 'healthEvent', base: { type: 'APPOINTMENT', title: 'Synthetic visit', ...onDay('occurred', '2026-03-10') },
    offered: { 'same visit': {}, 'clinician stated once': { clinicianName: 'Dr Synthetic' } },
    suppressed: {
      'another title': { title: 'Synthetic scan' }, 'another type': { type: 'PROCEDURE' }, 'another day': onDay('occurred', '2026-03-11'),
      'another clinician': [{ clinicianName: 'Dr A' }, { clinicianName: 'Dr B' }], 'another facility': [{ facilityName: 'A' }, { facilityName: 'B' }],
      'another time': [exact('occurred', '2026-03-10T08:00:00Z'), exact('occurred', '2026-03-10T15:00:00Z')],
    },
  },
];

describe('possible duplicates (e2e, M2.4 stage A)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  let her: { userId: string; token: string };
  let other: { userId: string; token: string };

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { userId: created.userId, token: (await login(app, created)).accessToken };
  };
  const table = (model: string) => (prisma as unknown as Record<string, { create(a: unknown): Promise<{ id: string }>; deleteMany(a: unknown): Promise<unknown>; findMany(a: unknown): Promise<unknown[]> }>)[model];
  const insert = (model: string, userId: string, data: Data, provenance: object = WORKFLOW_PROVENANCE.patientStructuredEntry) => table(model).create({ data: { userId, ...provenance, ...data } });
  const list = (token: string, query: string) => http().get(`/health/duplicates?${query}`).set({ Authorization: `Bearer ${token}` });
  const pairsOf = async (type: DuplicateType) => (await list(her.token, `type=${type}`).expect(200)).body;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    her = await account();
    other = await account();
  }, 120_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  describe.each(CASES)('$type', ({ type, model, base, offered, suppressed }) => {
    const run = async (first: Data, second: Data) => {
      await table(model).deleteMany({ where: { userId: her.userId } });
      const a = await insert(model, her.userId, { ...base, ...first });
      const b = await insert(model, her.userId, { ...base, ...second });
      const body = await pairsOf(type);
      return { body, ids: [a.id, b.id].sort() };
    };

    it.each(Object.entries(offered))('offers: %s', async (_name, second) => {
      const { body, ids } = await run({}, second);
      expect(body.data).toHaveLength(1);
      expect(body.data[0].records.map((record: { id: string }) => record.id).sort()).toEqual(ids);
      expect(Object.keys(body.data[0])).toEqual(['records', 'availableActions']);
      // stage C: the four eligible types also offer "same thing"; none of these pairs holds an import
      expect(body.data[0].availableActions).toEqual((SET_ASIDE_TYPES as readonly string[]).includes(type) ? ['KEEP_BOTH', 'SAME_THING'] : ['KEEP_BOTH']);
      for (const record of body.data[0].records) {
        expect(record).toMatchObject({ source: 'USER_ENTERED', verification: 'UNVERIFIED', provenance: { informationClass: 'USER_REPORTED' }, edited: false });
        expect(record).not.toHaveProperty('userId');
      }
    });

    it.each(Object.entries(suppressed))('does not offer: %s', async (_name, change) => {
      const [first, second] = Array.isArray(change) ? change : [{}, change];
      const { body } = await run(first, second);
      expect(body.data).toEqual([]);
      expect(body.truncated).toBe(false);
    });
  });

  describe('blood pressure', () => {
    const reading = async (pairingId: string, systolic: string, diastolic: string) => {
      const shared = { userId: her.userId, ...WORKFLOW_PROVENANCE.patientStructuredEntry, unit: 'mmHg', unitCode: 'mm[Hg]', unitMapping: 'NORMALISED' as const, pairingId, ...exact('measured', '2026-03-10T08:00:00Z') };
      await prisma.measurement.createMany({ data: [{ ...shared, type: 'BLOOD_PRESSURE_SYSTOLIC', value: systolic }, { ...shared, type: 'BLOOD_PRESSURE_DIASTOLIC', value: diastolic }] as never });
    };

    it('is compared and named as a pair', async () => {
      await prisma.measurement.deleteMany({ where: { userId: her.userId } });
      await reading(`bp-a-${her.userId}`, '118', '76');
      await reading(`bp-b-${her.userId}`, '118', '76');
      await reading(`bp-c-${her.userId}`, '118', '80');
      const body = await pairsOf('MEASUREMENT');
      expect(body.data).toHaveLength(1);
      expect(body.data[0].records.map((record: { id: string }) => record.id)).toEqual([`bp-a-${her.userId}`, `bp-b-${her.userId}`]);
      expect(body.data[0].records[0].fields).toMatchObject({ type: 'BLOOD_PRESSURE', systolic: '118', diastolic: '76' });
    });
  });

  describe('the list', () => {
    beforeAll(async () => {
      await prisma.cycleRecord.deleteMany({ where: { userId: { in: [her.userId, other.userId] } } });
      for (const month_ of ['01', '02', '03']) {
        await insert('cycleRecord', her.userId, { periodStart: day(`2026-${month_}-01`) });
        await insert('cycleRecord', her.userId, { periodStart: day(`2026-${month_}-02`) }, { source: 'DEVICE_IMPORTED', verification: 'UNVERIFIED', inputChannel: 'CONNECTED_DATA' });
      }
      await insert('cycleRecord', other.userId, { periodStart: day('2026-03-01') });
    });

    it('names the rule and version, shows both sources and prefers neither', async () => {
      const body = await pairsOf('PERIOD');
      expect(body).toMatchObject({ type: 'PERIOD', rule: { name: 'PERIODS_OVERLAP_OR_START_CLOSE', version: 1 }, nextCursor: null, truncated: false });
      expect(body.data[0].records.map((record: { source: string }) => record.source).sort()).toEqual(['DEVICE_IMPORTED', 'USER_ENTERED']);
      expect(JSON.stringify(body)).not.toMatch(/score|confidence|suggest|preferred|winner/i);
    });

    it('pages newest first without repeating or losing a pair', async () => {
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const body: any = (await list(her.token, `type=PERIOD&limit=1${cursor ? `&cursor=${cursor}` : ''}`).expect(200)).body;
        seen.push(body.data[0].records.map((record: { fields: { periodStart: string } }) => record.fields.periodStart).sort()[0]);
        cursor = body.nextCursor;
      } while (cursor);
      expect(seen).toEqual(['2026-03-01', '2026-02-01', '2026-01-01']);
    });

    it('shows nothing of another account, and refuses a cursor that is not hers', async () => {
      const mine = (await list(her.token, 'type=PERIOD&limit=1').expect(200)).body;
      expect((await list(other.token, 'type=PERIOD').expect(200)).body.data).toEqual([]);
      await list(other.token, `type=PERIOD&cursor=${mine.nextCursor}`).expect(400);
      await expect(app.get(DuplicatesService).list(other.userId, her.userId, { type: 'PERIOD' })).rejects.toMatchObject({ status: 403 });
    });

    it('refuses a request that is not exactly right', async () => {
      await http().get('/health/duplicates?type=PERIOD').expect(401);
      for (const query of ['', 'type=JOURNAL', 'type=PERIOD&limit=0', 'type=PERIOD&limit=101', 'type=PERIOD&cursor=abc', 'type=PERIOD&cursor=a~b', `type=PERIOD&userId=${other.userId}`, 'type=PERIOD&source=DEVICE_IMPORTED']) {
        await list(her.token, query).expect(400);
      }
    });

    it('changes nothing: no record, revision or decision', async () => {
      const state = async () => JSON.stringify([
        await prisma.cycleRecord.findMany({ where: { userId: her.userId }, orderBy: { id: 'asc' } }),
        await prisma.recordRevision.count({ where: { userId: her.userId } }),
      ]);
      const before = await state();
      await pairsOf('PERIOD');
      expect(await state()).toBe(before);
    });
  });
});
