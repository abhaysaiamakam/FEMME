import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AccessControlService } from '../src/modules/access-control/access-control.service.js';
import { DUPLICATE_TYPES } from '../src/modules/duplicates/duplicate-rules.js';
import { SET_ASIDE_TYPES, type SetAsideType } from '../src/modules/duplicates/reconciliation-eligibility.js';
import type { AnalysisRunInput, AnalysisRunOutput } from '../src/modules/findings/analysis-definition.js';
import { AnalysisRegistry } from '../src/modules/findings/analysis-registry.js';
import { FindingInputReader } from '../src/modules/findings/finding-input-reader.js';
import { computeInputHash } from '../src/modules/findings/input-hash.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { expectDbError } from './helpers/db-error.js';
import { computingNow } from './helpers/computing-now.js';

/**
 * M2.4 stage C (plan §3.3 to §3.5; gates 2, 3, 5, 6, 10): "same thing" and "discard the import" set one record aside,
 * undo restores it, and every reader treats it as §3.5 says. Synthetic data; imported rows are inserted directly because
 * no part of FEMME writes them yet.
 */
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const instant = new Date('2026-03-10T08:00:00.000Z');
const SECRET = 'ZEBRAWORD';
const MANUAL = WORKFLOW_PROVENANCE.patientStructuredEntry;
const IMPORTED = { source: 'DEVICE_IMPORTED', verification: 'UNVERIFIED', inputChannel: 'CONNECTED_DATA' } as const;
const exactTime = { measuredAt: instant, measuredPrecision: 'DATETIME', measuredTimeZoneSource: 'NOT_CAPTURED' };
const weight = { type: 'WEIGHT', value: '60', unit: 'kg', unitCode: 'kg', unitMapping: 'EXACT', ...exactTime };

interface Kind {
  model: 'cycleRecord' | 'symptomEntry' | 'measurement' | 'laboratoryResult';
  table: 'CycleRecord' | 'SymptomEntry' | 'Measurement' | 'LaboratoryResult';
  route: string;
  data: Record<string, unknown>;
  edit: Record<string, unknown>;
}
const KINDS: Record<SetAsideType, Kind> = {
  PERIOD: { model: 'cycleRecord', table: 'CycleRecord', route: '/health/cycles', data: { periodStart: day('2026-03-01'), periodEnd: day('2026-03-05') }, edit: { cycleNotes: 'changed' } },
  SYMPTOM: { model: 'symptomEntry', table: 'SymptomEntry', route: '/health/symptoms', data: { name: SECRET, startedOn: day('2026-03-10'), startedPrecision: 'DAY' }, edit: { impact: 'changed' } },
  MEASUREMENT: { model: 'measurement', table: 'Measurement', route: '/health/measurements', data: weight, edit: { value: 61 } },
  LABORATORY_RESULT: { model: 'laboratoryResult', table: 'LaboratoryResult', route: '/health/laboratory-results', data: { testName: SECRET, value: '2', unit: 'x', collectedOn: day('2026-03-10'), collectedPrecision: 'DAY' }, edit: { laboratoryName: 'changed' } },
};

type Row = Record<string, any>;
type Model = { create(a: unknown): Promise<Row>; findMany(a: unknown): Promise<Row[]>; findUniqueOrThrow(a: unknown): Promise<Row>; update(a: unknown): Promise<Row> };

describe('duplicate set aside (e2e, M2.4 stage C)', () => {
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
  const model = (name: string) => (prisma as unknown as Record<string, Model>)[name];
  const add = (her: Her, type: SetAsideType, provenance: object = MANUAL, over: Record<string, unknown> = {}) =>
    model(KINDS[type].model).create({ data: { userId: her.userId, ...provenance, ...KINDS[type].data, ...over } }).then((row) => row.id as string);
  const pairOfBloodPressure = async (her: Her, pairingId: string, provenance: object = MANUAL) => {
    const shared = { userId: her.userId, ...provenance, unit: 'mmHg', unitCode: 'mm[Hg]', unitMapping: 'NORMALISED' as const, pairingId, ...exactTime } as const;
    await prisma.measurement.createMany({
      data: [
        { ...(shared as any), type: 'BLOOD_PRESSURE_SYSTOLIC', value: '118' },
        { ...(shared as any), type: 'BLOOD_PRESSURE_DIASTOLIC', value: '76' },
      ],
    });
    return pairingId;
  };
  const get = async (her: Her, path: string, status = 200) => (await http().get(path).set(auth(her)).expect(status)).body;
  const decide = (her: Her, body: Record<string, unknown>) => http().post('/health/duplicates/decisions').set(auth(her)).send(body);
  const same = (her: Her, type: SetAsideType, kept: string, aside: string, choice = 'SAME_THING') => decide(her, { type, recordIds: [kept, aside], keptId: kept, choice });
  const undo = (her: Her, id: string) => http().post(`/health/duplicates/decisions/${id}/undo`).set(auth(her));
  const candidates = async (her: Her, type: string) => (await get(her, `/health/duplicates?type=${type}`)).data as Row[];
  const timeline = async (her: Her) => (await get(her, '/health/timeline?limit=100')).data as Row[];
  const timelineIds = async (her: Her) => (await timeline(her)).map((item) => item.provenance.sourceId as string);
  const listIds = async (her: Her, type: SetAsideType) => {
    const body = await get(her, KINDS[type].route);
    return ((body.data ?? body) as Row[]).map((row) => row.id as string);
  };
  const inputs = (her: Her, type: SetAsideType) => app.get(FindingInputReader).context(her.userId).readTable(KINDS[type].table, { columns: ['id'] });
  const stored = (her: Her, type: SetAsideType) => model(KINDS[type].model).findMany({ where: { userId: her.userId }, orderBy: { id: 'asc' } });
  /** Everything a refusal must leave alone. */
  const state = async (her: Her, type: SetAsideType) =>
    JSON.stringify([
      await stored(her, type),
      await prisma.duplicateDecision.findMany({ where: { userId: her.userId } }),
      await prisma.recordRevision.count({ where: { userId: her.userId } }),
      await prisma.auditEvent.count({ where: { actorId: her.userId, resourceType: { in: ['DUPLICATE_DECISION', 'DUPLICATE_RECORD'] } } }),
      await timelineIds(her),
      (await inputs(her, type)).rows,
    ]);
  const refused = async (her: Her, type: SetAsideType, body: Record<string, unknown>, status: number, error?: string) => {
    const before = await state(her, type);
    const response = await decide(her, body).expect(status);
    if (error) expect(response.body.error).toBe(error);
    expect(await state(her, type)).toBe(before);
    return response.body;
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 120_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it.each(SET_ASIDE_TYPES)('%s: same thing sets one aside everywhere it should, and undo restores it', async (type) => {
    const her = await account();
    const [kept, aside] = [await add(her, type), await add(her, type)];
    const kind = KINDS[type];
    expect((await candidates(her, type))[0].availableActions).toEqual(['KEEP_BOTH', 'SAME_THING']);
    expect((await timeline(her)).some((item) => 'setAsideDuplicateIds' in item.relationships)).toBe(false);
    const original = await model(kind.model).findUniqueOrThrow({ where: { id: aside } });

    const made = (await same(her, type, kept, aside).expect(201)).body;
    expect(made).toMatchObject({ choice: 'SAME_THING', keptId: kept, setAsideId: aside, appliesNow: true, undoneAt: null });

    // excluded
    expect(new Set(await timelineIds(her))).toEqual(new Set([kept]));
    expect((await inputs(her, type)).rows).toEqual([{ id: kept }]);
    expect(await app.get(FindingInputReader).context(her.userId).readRecord(kind.table, aside)).toBeNull();
    expect(await candidates(her, type)).toEqual([]);
    // the kept entry says another record is linked
    for (const item of await timeline(her)) expect(item.relationships.setAsideDuplicateIds).toEqual([aside]);
    // included and marked
    expect((await listIds(her, type)).sort()).toEqual([kept, aside].sort());
    expect((await get(her, `${kind.route}/${aside}`)).duplicateOfId).toBe(kept);
    expect((await get(her, `${kind.route}/${kept}`)).duplicateOfId).toBeNull();
    // no value or provenance changed; a revision records the change, never called a correction
    const now = await model(kind.model).findUniqueOrThrow({ where: { id: aside } });
    expect({ ...now, updatedAt: null, revision: null, duplicateOfId: null }).toEqual({ ...original, updatedAt: null, revision: null, duplicateOfId: null });
    expect(now).toMatchObject({ revision: 2, lastCorrectedAt: null });
    const revisions = await prisma.recordRevision.findMany({ where: { recordId: aside } });
    expect(revisions).toHaveLength(1);
    expect(revisions[0]).toMatchObject({ changedFields: ['duplicateOfId'], reasonCode: 'STATUS_CHANGE', actorId: her.userId });

    // D11: no edit while set aside
    const edit = await http().patch(`${kind.route}/${aside}`).set(auth(her)).send(kind.edit).expect(409);
    expect(edit.body.error).toBe('RECORD_SET_ASIDE');
    expect(await model(kind.model).findUniqueOrThrow({ where: { id: aside } })).toEqual(now);

    // safe to repeat
    expect((await same(her, type, kept, aside).expect(201)).body.id).toBe(made.id);
    expect(await prisma.duplicateDecision.count({ where: { userId: her.userId } })).toBe(1);

    const undone = (await undo(her, made.id).expect(200)).body;
    expect(undone).toMatchObject({ appliesNow: false, undoneAt: expect.any(String), keptId: kept });
    expect(new Set(await timelineIds(her))).toEqual(new Set([kept, aside]));
    expect((await inputs(her, type)).rows).toHaveLength(2);
    expect(await candidates(her, type)).toHaveLength(1);
    expect((await get(her, `${kind.route}/${aside}`)).duplicateOfId).toBeNull();
    await http().patch(`${kind.route}/${aside}`).set(auth(her)).send(kind.edit).expect(200);
    await undo(her, made.id).expect(200); // again: nothing more
    expect(await prisma.recordRevision.count({ where: { recordId: aside } })).toBe(3);

    const events = await prisma.auditEvent.findMany({ where: { actorId: her.userId, resourceType: 'DUPLICATE_DECISION' }, orderBy: { occurredAt: 'asc' } });
    expect(events.map((event) => (event.metadata as Row).operation)).toEqual(['duplicate_same_thing', 'duplicate_record_restored']);
    for (const event of events) expect(event.metadata).toEqual({ operation: expect.any(String), subjectId: her.userId, actorId: her.userId, recordType: type, recordIds: [kept, aside].sort(), choice: 'SAME_THING', keptId: kept });
    expect(JSON.stringify(events)).not.toContain(SECRET);
  });

  it.each(SET_ASIDE_TYPES)('%s: deleting the kept record restores the other, and says so', async (type) => {
    const her = await account();
    const [kept, aside] = [await add(her, type), await add(her, type)];
    const made = (await same(her, type, kept, aside).expect(201)).body;
    await http().delete(`${KINDS[type].route}/${kept}`).set(auth(her)).expect(200);
    expect(await model(KINDS[type].model).findUniqueOrThrow({ where: { id: aside } })).toMatchObject({ duplicateOfId: null, revision: 3 });
    expect(await timelineIds(her)).toContain(aside);
    expect((await inputs(her, type)).rows).toEqual([{ id: aside }]);
    expect((await prisma.recordRevision.findMany({ where: { recordId: aside }, orderBy: { revision: 'asc' } })).map((row) => row.reasonCode)).toEqual(['STATUS_CHANGE', 'LINKED_RECORD_REMOVED']);
    const events = await prisma.auditEvent.findMany({ where: { actorId: her.userId, resourceType: 'DUPLICATE_RECORD' } });
    expect(events.map((event) => [event.resourceId, (event.metadata as Row).operation])).toEqual([[aside, 'duplicate_record_restored_by_deletion']]);
    const log = (await get(her, `/health/duplicates/decisions?type=${type}`)).data;
    expect(log).toEqual([expect.objectContaining({ id: made.id, appliesNow: false, undoneAt: null })]);
    await undo(her, made.id).expect(200);
    expect(await model(KINDS[type].model).findUniqueOrThrow({ where: { id: aside } })).toMatchObject({ revision: 3 });
  });

  it.each(SET_ASIDE_TYPES)('%s: a set-aside record can be deleted, and account deletion leaves nothing behind', async (type) => {
    const her = await account();
    const [kept, aside] = [await add(her, type), await add(her, type)];
    await same(her, type, kept, aside).expect(201);
    await http().delete(`${KINDS[type].route}/${aside}`).set(auth(her)).expect(200);
    expect((await get(her, `${KINDS[type].route}/${kept}`)).duplicateOfId).toBeNull();

    const [third, fourth] = [await add(her, type), await add(her, type)];
    await same(her, type, third, fourth).expect(201);
    await prisma.user.delete({ where: { id: her.userId } });
    expect(await stored(her, type)).toEqual([]);
    expect(await prisma.duplicateDecision.count({ where: { userId: her.userId } })).toBe(0);
    expect(await prisma.recordRevision.count({ where: { userId: her.userId } })).toBe(0);
  });

  it('periods (gate 3): a manual period and an overlapping import are one candidate; nothing changes until she decides; then one cycle', async () => {
    const her = await account();
    for (const start of ['2025-12-05', '2026-01-02', '2026-01-30']) await add(her, 'PERIOD', MANUAL, { periodStart: day(start), periodEnd: null });
    const manual = await add(her, 'PERIOD');
    const imported = await add(her, 'PERIOD', IMPORTED, { periodStart: day('2026-03-02'), periodEnd: day('2026-03-06') });
    const calendar = () => get(her, '/health/calendar?from=2026-02-01&to=2026-03-31');
    const history = async () => JSON.stringify(await get(her, '/health/cycles/history'));
    expect((await candidates(her, 'PERIOD'))[0].availableActions).toEqual(['KEEP_BOTH', 'SAME_THING', 'DISCARD_IMPORT']);
    expect(JSON.stringify(await calendar())).toContain(imported);
    expect(await history()).toContain(imported);

    const made = (await same(her, 'PERIOD', manual, imported, 'DISCARD_IMPORT').expect(201)).body;
    expect(made).toMatchObject({ choice: 'DISCARD_IMPORT', keptId: manual, setAsideId: imported });
    expect(JSON.stringify(await calendar())).not.toContain(imported);
    expect(await history()).not.toContain(imported);
    expect(await history()).toContain(manual);
    expect(await get(her, '/health/cycles/summary')).toBeDefined();

    await undo(her, made.id).expect(200);
    expect(JSON.stringify(await calendar())).toContain(imported);
    expect(await history()).toContain(imported);
  });

  it('periods: the calendar does not place or count a set-aside period anywhere (window, previous, latest, cycle day)', async () => {
    const her = await account();
    const kept = await add(her, 'PERIOD', MANUAL, { periodStart: day('2026-03-01') });
    const later = await add(her, 'PERIOD', MANUAL, { periodStart: day('2026-03-04'), periodEnd: day('2026-03-06') });
    await same(her, 'PERIOD', kept, later).expect(201);
    // a window after both: the previous and latest period, and every cycle day, come from the counted one
    const after = await get(her, '/health/calendar?from=2026-03-10&to=2026-03-12');
    expect(JSON.stringify(after)).not.toContain(later);
    expect(JSON.stringify(after)).toContain(kept);
    expect(after.days[0].cycleDay).toMatchObject({ cycleDay: 10 });
  });

  it('periods and observations: a linked observation stays and analytics still work', async () => {
    const her = await account();
    const [kept, aside] = [await add(her, 'PERIOD'), await add(her, 'PERIOD')];
    const observation = await prisma.reproductiveObservation.create({
      data: { userId: her.userId, ...MANUAL, type: 'SPOTTING', observedOn: day('2026-03-02'), valueCode: 'PRESENT', cycleRecordId: aside },
    });
    await same(her, 'PERIOD', kept, aside).expect(201);
    expect(await prisma.reproductiveObservation.findUniqueOrThrow({ where: { id: observation.id } })).toMatchObject({ cycleRecordId: aside, revision: 1 });
    for (const view of ['history', 'summary', 'trends']) await get(her, `/health/cycles/${view}`);
    expect(await timelineIds(her)).toContain(observation.id);
  });

  it('symptoms: the calendar leaves it out; a reaction may still link it; the same-symptom filter still works from it', async () => {
    const her = await account();
    const [kept, aside] = [await add(her, 'SYMPTOM'), await add(her, 'SYMPTOM')];
    const calendar = async () => JSON.stringify(await get(her, '/health/calendar?from=2026-03-01&to=2026-03-31'));
    expect(await calendar()).toContain(aside);
    await same(her, 'SYMPTOM', kept, aside).expect(201);
    expect(await calendar()).not.toContain(aside);
    expect(await calendar()).toContain(kept);
    const filtered = (await get(her, `/health/timeline?symptomId=${aside}`)).data as Row[];
    expect(filtered.map((item) => item.provenance.sourceId)).toEqual([kept]);
    const medication = await prisma.medication.create({ data: { userId: her.userId, ...MANUAL, name: 'Synthetic medicine' } });
    await http().post(`/health/medications/${medication.id}/reactions`).set(auth(her)).send({ name: 'Synthetic', symptomEntryId: aside, startedAt: '2026-03-10T10:00:00.000Z' }).expect(201);
  });

  it('measurements: both readings of a blood pressure move together', async () => {
    const her = await account();
    const kept = await pairOfBloodPressure(her, `bp_kept_${her.userId}`);
    const aside = await pairOfBloodPressure(her, `bp_aside_${her.userId}`);
    const made = (await same(her, 'MEASUREMENT', kept, aside).expect(201)).body;
    const rows = await prisma.measurement.findMany({ where: { userId: her.userId } });
    const of = (pairing: string, type: string) => rows.find((row) => row.pairingId === pairing && row.type === type)!;
    for (const type of ['BLOOD_PRESSURE_SYSTOLIC', 'BLOOD_PRESSURE_DIASTOLIC']) {
      expect(of(aside, type).duplicateOfId).toBe(of(kept, type).id);
      expect(of(kept, type).duplicateOfId).toBeNull();
    }
    expect((await get(her, `/health/measurements/blood-pressure/${aside}`)).duplicateOfId).toBe(kept);
    expect((await get(her, `/health/measurements/blood-pressure/${kept}`)).duplicateOfId).toBeNull();
    expect((await timelineIds(her)).sort()).toEqual(rows.filter((row) => row.pairingId === kept).map((row) => row.id).sort());
    const edit = await http().patch(`/health/measurements/blood-pressure/${aside}`).set(auth(her)).send({ systolic: 121 }).expect(409);
    expect(edit.body.error).toBe('RECORD_SET_ASIDE');
    // one half alone cannot be moved, even directly in the database (checked when the change is committed)
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT set_config('femme.revision_context', ${JSON.stringify({ actorKind: 'PATIENT', actorId: her.userId, workflow: 'PATIENT_API', reasonCode: 'STATUS_CHANGE' })}, true)`;
        await tx.measurement.update({ where: { id: of(aside, 'BLOOD_PRESSURE_SYSTOLIC').id }, data: { duplicateOfId: null } });
      }),
    ).rejects.toThrow(/Both readings of a blood pressure are/);
    expect((await prisma.measurement.findUniqueOrThrow({ where: { id: of(aside, 'BLOOD_PRESSURE_SYSTOLIC').id } })).duplicateOfId).not.toBeNull();
    await undo(her, made.id).expect(200);
    expect((await prisma.measurement.findMany({ where: { userId: her.userId } })).every((row) => row.duplicateOfId === null)).toBe(true);

    await same(her, 'MEASUREMENT', kept, aside).expect(201);
    await http().delete(`/health/measurements/blood-pressure/${kept}`).set(auth(her)).expect(200);
    expect((await prisma.measurement.findMany({ where: { userId: her.userId } })).map((row) => row.duplicateOfId)).toEqual([null, null]);
  });

  it.each(SET_ASIDE_TYPES)('%s: revision history of a set-aside record stays readable and shows when it was set aside', async (type) => {
    const her = await account();
    const [kept, aside] = [await add(her, type), await add(her, type)];
    const made = (await same(her, type, kept, aside).expect(201)).body;
    await undo(her, made.id).expect(200);
    const route = { PERIOD: 'cycles', SYMPTOM: 'symptoms', MEASUREMENT: 'measurements', LABORATORY_RESULT: 'laboratory-results' }[type];
    const history = await get(her, `/health/records/${route}/${aside}/revisions`);
    expect(history.revisions.map((entry: Row) => [entry.changedFields, entry.snapshot.duplicateOfId])).toEqual([
      [['duplicateOfId'], null],
      [['duplicateOfId'], kept],
    ]);
  });

  it('measurements: a list shared with a clinician includes the set-aside reading, marked', async () => {
    const her = await account();
    const doctor = await account();
    const [kept, aside] = [await add(her, 'MEASUREMENT'), await add(her, 'MEASUREMENT')];
    await same(her, 'MEASUREMENT', kept, aside).expect(201);
    await prisma.sharePermission.create({
      data: { ownerId: her.userId, recipientId: doctor.userId, scopes: ['MEASUREMENTS'], purposeKey: 'CLINICAL_CARE', purposeDescription: 'Synthetic', status: 'ACTIVE', grantedAt: new Date(), acceptedAt: new Date() },
    });
    const shared = (await get(doctor, `/health/measurements/shared/${her.userId}`)).data as Row[];
    expect(Object.fromEntries(shared.map((row) => [row.id, row.duplicateOfId]))).toEqual({ [kept]: null, [aside]: kept });
  });

  it('a retried create returns the record as it is now, set aside and marked', async () => {
    const her = await account();
    const key = randomUUID();
    const create = () => http().post('/health/cycles').set(auth(her)).set('Idempotency-Key', key).send({ periodStart: '2026-03-01' });
    const first = (await create().expect(201)).body;
    const kept = await add(her, 'PERIOD');
    await same(her, 'PERIOD', kept, first.id).expect(201);
    expect((await create().expect(201)).body).toMatchObject({ id: first.id, duplicateOfId: kept });
    expect(await prisma.cycleRecord.count({ where: { userId: her.userId } })).toBe(2);
  });

  it.each(SET_ASIDE_TYPES)('%s: findings that read the records become stale on set aside and on restore, and never read the set-aside one', async (type) => {
    const her = await account();
    // the one set aside is a record from before revision history: set aside must mark findings stale for it too
    const [kept, aside] = [await add(her, type), await add(her, type, MANUAL, { revisionBaselineLegacy: true })];
    const table = KINDS[type].table;
    const key = `synthetic-m24-${type.toLowerCase().replace('_', '-')}-${randomUUID().slice(0, 8)}`;
    const run = (input: AnalysisRunInput): AnalysisRunOutput => ({
      outcome: 'RESULT', result: { count: input.tables.flatMap((t) => t.rows).length }, dataQuality: {}, missingInformation: [], limitations: ['Synthetic analysis'], uncertainty: { level: 'LOW' },
    });
    const golden: AnalysisRunInput = { evaluationDate: '2026-01-01', findingType: 'record-count', subjectKey: '', rules: [], records: [], tables: [{ table, fingerprint: 'a'.repeat(32), rows: [{ t: 1 }] }] };
    app.get(AnalysisRegistry).register({
      key, version: 1, contentClass: 'ANALYTICAL_OBSERVATION', findingTypes: ['record-count'], purpose: 'CYCLE_PREDICTION', scopes: ['INTELLIGENCE_INSIGHTS'], rules: [],
      collect: async (context) => { await context.readTable(table, { columns: ['id'] }); },
      run,
      golden: [{ name: 'one', input: golden, expected: run(golden), expectedInputHash: computeInputHash({ key, version: 1 }, golden) }],
    });
    const access = app.get(AccessControlService);
    const authorize = access.authorize.bind(access);
    const spy = vi.spyOn(access, 'authorize').mockImplementation((tx, req) => (req.purpose === 'CYCLE_PREDICTION' ? Promise.resolve({ authorized: true, reason: 'RESOURCE_OWNER' }) : authorize(tx, req)));
    // computing goes through the real reader, writer and the database's own check of the inputs
    const compute = async () => ((await computingNow(app).compute(her.userId, key, { findingType: 'record-count', subjectKey: '' })) as { findingId: string }).findingId;
    const finding = (id: string) => prisma.finding.findUniqueOrThrow({ where: { id } });

    const first = await compute();
    expect(await finding(first)).toMatchObject({ status: 'CURRENT', result: { count: 2 } });
    const made = (await same(her, type, kept, aside).expect(201)).body;
    expect((await finding(first)).status).toBe('STALE');
    const second = await compute();
    expect(await finding(second)).toMatchObject({ status: 'CURRENT', result: { count: 1 } });
    await undo(her, made.id).expect(200);
    expect((await finding(second)).status).toBe('STALE');
    expect(await finding(await compute())).toMatchObject({ status: 'CURRENT', result: { count: 2 } });
    spy.mockRestore();
  });

  it('is refused for every other record type, also when called directly', async () => {
    const her = await account();
    for (const type of DUPLICATE_TYPES.filter((value) => !(SET_ASIDE_TYPES as readonly string[]).includes(value))) {
      for (const choice of ['SAME_THING', 'DISCARD_IMPORT']) {
        const response = await decide(her, { type, recordIds: ['a', 'b'], keptId: 'a', choice }).expect(409);
        expect(response.body.error).toBe('SAME_THING_NOT_AVAILABLE');
      }
    }
    expect(await prisma.duplicateDecision.count({ where: { userId: her.userId } })).toBe(0);
  });

  it('refuses invalid direct calls and changes nothing', async () => {
    const her = await account();
    const other = await account();
    const [kept, aside] = [await add(her, 'PERIOD'), await add(her, 'PERIOD')];
    const unrelated = await add(her, 'PERIOD', MANUAL, { periodStart: day('2025-06-01'), periodEnd: null });
    const theirs = await add(other, 'PERIOD');
    const symptom = await add(her, 'SYMPTOM');
    const body = { type: 'PERIOD', recordIds: [kept, aside], keptId: kept, choice: 'SAME_THING' };

    await refused(her, 'PERIOD', { ...body, keptId: undefined }, 400);
    await refused(her, 'PERIOD', { ...body, keptId: unrelated }, 400);
    await refused(her, 'PERIOD', { ...body, choice: 'KEEP_BOTH' }, 400);
    await refused(her, 'PERIOD', { ...body, recordIds: [kept, kept] }, 400);
    await refused(her, 'PERIOD', { ...body, recordIds: [kept, unrelated] }, 409, 'NOT_A_CURRENT_CANDIDATE');
    await refused(her, 'PERIOD', { ...body, recordIds: [kept, symptom] }, 409, 'NOT_A_CURRENT_CANDIDATE');
    const unknown = await refused(her, 'PERIOD', { ...body, recordIds: [kept, 'missing'] }, 409, 'NOT_A_CURRENT_CANDIDATE');
    const foreign = await refused(her, 'PERIOD', { ...body, recordIds: [kept, theirs] }, 409, 'NOT_A_CURRENT_CANDIDATE');
    expect(foreign.message).toEqual(unknown.message);
    await http().post('/health/duplicates/decisions').send(body).expect(401);
    // another account cannot decide on, or undo, hers
    await decide(other, body).expect(409);
    expect((await model('cycleRecord').findUniqueOrThrow({ where: { id: aside } })).duplicateOfId).toBeNull();
    const made = (await decide(her, body).expect(201)).body;
    await undo(other, made.id).expect(404);
    expect((await model('cycleRecord').findUniqueOrThrow({ where: { id: aside } })).duplicateOfId).toBe(kept);

    // already set aside: the other way round, or with a third record
    await refused(her, 'PERIOD', { ...body, keptId: aside }, 409, 'NOT_A_CURRENT_CANDIDATE');
    const third = await add(her, 'PERIOD');
    await refused(her, 'PERIOD', { ...body, recordIds: [aside, third], keptId: third }, 409, 'NOT_A_CURRENT_CANDIDATE');
    // no chains: the kept record cannot now be set aside
    await refused(her, 'PERIOD', { type: 'PERIOD', recordIds: [kept, third], keptId: third, choice: 'SAME_THING' }, 409, 'HAS_SET_ASIDE_DUPLICATE');
    await same(her, 'PERIOD', kept, third).expect(201);
    expect((await get(her, `/health/cycles/${third}`)).duplicateOfId).toBe(kept);
  });

  it('keep both and same thing do not overwrite each other', async () => {
    const her = await account();
    const [a, b] = [await add(her, 'PERIOD'), await add(her, 'PERIOD')];
    const both = (await decide(her, { type: 'PERIOD', recordIds: [a, b], choice: 'KEEP_BOTH' }).expect(201)).body;
    await refused(her, 'PERIOD', { type: 'PERIOD', recordIds: [a, b], keptId: a, choice: 'SAME_THING' }, 409, 'ALREADY_DECIDED');
    await undo(her, both.id).expect(200);
    const made = (await same(her, 'PERIOD', a, b).expect(201)).body;
    await refused(her, 'PERIOD', { type: 'PERIOD', recordIds: [a, b], choice: 'KEEP_BOTH' }, 409, 'NOT_A_CURRENT_CANDIDATE');
    await undo(her, made.id).expect(200);
    expect(await candidates(her, 'PERIOD')).toHaveLength(1);
  });

  it('undoing an old decision never restores a record that a later decision set aside', async () => {
    const her = await account();
    const [first, aside] = [await add(her, 'PERIOD'), await add(her, 'PERIOD')];
    const old = (await same(her, 'PERIOD', first, aside).expect(201)).body;
    await http().delete(`/health/cycles/${first}`).set(auth(her)).expect(200); // restores it
    const other = await add(her, 'PERIOD');
    await same(her, 'PERIOD', other, aside).expect(201);
    await undo(her, old.id).expect(200);
    expect((await get(her, `/health/cycles/${aside}`)).duplicateOfId).toBe(other);
    const events = await prisma.auditEvent.findMany({ where: { actorId: her.userId, resourceId: old.id }, orderBy: { occurredAt: 'asc' } });
    expect((events.at(-1)!.metadata as Row).operation).toBe('duplicate_decision_undone');
  });

  it('offers only what can be done: a record that others are set aside for is never offered to be set aside', async () => {
    const her = await account();
    const imported = await add(her, 'PERIOD', IMPORTED);
    const under = await add(her, 'PERIOD');
    await same(her, 'PERIOD', imported, under).expect(201);
    const manual = await add(her, 'PERIOD');
    // the import now has a record set aside for it: it cannot be discarded, but the other record can be set aside
    expect((await candidates(her, 'PERIOD'))[0].availableActions).toEqual(['KEEP_BOTH', 'SAME_THING']);
    await refused(her, 'PERIOD', { type: 'PERIOD', recordIds: [imported, manual], keptId: manual, choice: 'DISCARD_IMPORT' }, 409, 'HAS_SET_ASIDE_DUPLICATE');
    const second = await add(her, 'PERIOD');
    await same(her, 'PERIOD', manual, second).expect(201);
    // both of the remaining pair are kept records
    expect((await candidates(her, 'PERIOD'))[0].availableActions).toEqual(['KEEP_BOTH']);
  });

  it('keeps her place in the list when the last pair of a page is set aside', async () => {
    const her = await account();
    const pairs: string[][] = [];
    for (const start of ['2026-01-01', '2025-10-01', '2025-07-01']) {
      pairs.push([await add(her, 'PERIOD', MANUAL, { periodStart: day(start), periodEnd: null }), await add(her, 'PERIOD', MANUAL, { periodStart: day(start), periodEnd: null })]);
    }
    const page = await get(her, '/health/duplicates?type=PERIOD&limit=1');
    const [x, y] = page.data[0].records.map((record: Row) => record.id as string);
    await same(her, 'PERIOD', x, y).expect(201);
    const next = await get(her, `/health/duplicates?type=PERIOD&limit=5&cursor=${page.nextCursor}`);
    expect(next.data).toHaveLength(2);
  });

  it('survives crossing requests: at most one of two opposite choices wins, with no chain', async () => {
    const her = await account();
    for (let round = 0; round < 10; round += 1) {
      const [a, b] = [await add(her, 'PERIOD', MANUAL, { periodStart: day(`20${10 + round}-03-01`) }), await add(her, 'PERIOD', MANUAL, { periodStart: day(`20${10 + round}-03-01`) })];
      const results = await Promise.all([same(her, 'PERIOD', a, b), same(her, 'PERIOD', b, a), same(her, 'PERIOD', a, b)]);
      expect(results.every((response) => response.status === 201 || response.status === 409)).toBe(true);
      const rows = await prisma.cycleRecord.findMany({ where: { id: { in: [a, b] } } });
      expect(rows.filter((row) => row.duplicateOfId !== null)).toHaveLength(1);
      expect(await prisma.duplicateDecision.count({ where: { userId: her.userId, firstId: [a, b].sort()[0], undoneAt: null } })).toBe(1);
    }
  });

  describe.each(SET_ASIDE_TYPES)('%s: discard the import (gate 10)', (type) => {
    const body = (kept: string, aside: string) => ({ type, recordIds: [kept, aside], keptId: kept, choice: 'DISCARD_IMPORT' });

    it('sets aside only a record whose stored source is an import; sources never change', async () => {
      const her = await account();
      const [manual, imported] = [await add(her, type), await add(her, type, IMPORTED)];
      expect((await candidates(her, type))[0].availableActions).toContain('DISCARD_IMPORT');
      await refused(her, type, body(imported, manual), 409, 'NOT_AN_IMPORTED_RECORD');
      const made = (await decide(her, body(manual, imported)).expect(201)).body;
      const rows = await stored(her, type);
      expect(rows.map((row) => row.source).sort((x, y) => x.localeCompare(y))).toEqual(['DEVICE_IMPORTED', MANUAL.source].sort((x, y) => x.localeCompare(y)));
      expect(rows.find((row) => row.id === imported)!.duplicateOfId).toBe(manual);
      const [event] = await prisma.auditEvent.findMany({ where: { actorId: her.userId, resourceType: 'DUPLICATE_DECISION' } });
      expect(event.metadata).toMatchObject({ operation: 'duplicate_discard_import', choice: 'DISCARD_IMPORT' });
      await undo(her, made.id).expect(200);
      expect((await stored(her, type)).every((row) => row.duplicateOfId === null)).toBe(true);
      expect((await stored(her, type)).find((row) => row.id === imported)!.source).toBe('DEVICE_IMPORTED');
    });

    it('allows two imports, her choice which to keep', async () => {
      const her = await account();
      const [first, second] = [await add(her, type, IMPORTED), await add(her, type, IMPORTED)];
      await decide(her, body(second, first)).expect(201);
      expect((await stored(her, type)).find((row) => row.id === first)!.duplicateOfId).toBe(second);
    });

    it('refuses two manual records, a document-extracted one, and every claim made by the caller', async () => {
      const her = await account();
      const [a, b] = [await add(her, type), await add(her, type)];
      expect((await candidates(her, type))[0].availableActions).not.toContain('DISCARD_IMPORT');
      await refused(her, type, body(a, b), 409, 'NOT_AN_IMPORTED_RECORD');
      for (const forged of [{ source: 'DEVICE_IMPORTED' }, { verification: 'UNVERIFIED' }, { inputChannel: 'CONNECTED_DATA' }, { isImported: true }, { metadata: { source: 'DEVICE_IMPORTED' } }]) {
        await refused(her, type, { ...body(a, b), ...forged }, 400);
      }
      const before = await state(her, type);
      const query = await http().post('/health/duplicates/decisions?source=DEVICE_IMPORTED&isImported=true').set(auth(her)).send(body(a, b)).expect(409);
      expect(query.body.error).toBe('NOT_AN_IMPORTED_RECORD');
      expect(await state(her, type)).toBe(before);
      // creating or editing through the record's own API cannot give a source
      // (laboratory results have no create route of their own)
      await http().post(KINDS[type].route).set(auth(her)).send({ source: 'DEVICE_IMPORTED' }).expect(type === 'LABORATORY_RESULT' ? 404 : 400);
      await http().patch(`${KINDS[type].route}/${b}`).set(auth(her)).send({ ...KINDS[type].edit, source: 'DEVICE_IMPORTED' }).expect(400);
      // nor can the database be told to change it
      await expectDbError(model(KINDS[type].model).update({ where: { id: b }, data: { source: 'DEVICE_IMPORTED' } }), /immutable|Revision context required/);
      await refused(her, type, body(a, b), 409, 'NOT_AN_IMPORTED_RECORD');
    });
  });

  it('claims of an import in free text or metadata are never read, and an extracted value is not a device import', async () => {
    const her = await account();
    const claim = { metadata: { source: 'DEVICE_IMPORTED' }, laboratoryName: 'DEVICE_IMPORTED' };
    const document = await prisma.medicalDocument.create({
      data: { userId: her.userId, type: 'LAB_REPORT', status: 'CONFIRMED', originalFilename: 'synthetic.pdf', mimeType: 'application/pdf', fileSize: 10, storageKey: `e2e/m24/${randomUUID()}.pdf`, ...WORKFLOW_PROVENANCE.documentUpload },
    });
    const extraction = await prisma.documentExtraction.create({ data: { documentId: document.id, status: 'COMPLETED' } });
    const observation = await prisma.documentObservation.create({ data: { extractionId: extraction.id, position: 0, originalTestName: SECRET, originalValue: '2', originalEvidence: 'synthetic', sourcePage: 1 } });
    const a = await add(her, 'LABORATORY_RESULT', MANUAL, claim);
    const b = await add(her, 'LABORATORY_RESULT', WORKFLOW_PROVENANCE.documentReviewConfirmation, { ...claim, sourceDocumentId: document.id, sourceObservationId: observation.id });
    await refused(her, 'LABORATORY_RESULT', { type: 'LABORATORY_RESULT', recordIds: [a, b], keptId: a, choice: 'DISCARD_IMPORT' }, 409, 'NOT_AN_IMPORTED_RECORD');
    // deleting the source document while the record is set aside still clears its link (D11 covers her edits only)
    await same(her, 'LABORATORY_RESULT', a, b).expect(201);
    await prisma.medicalDocument.delete({ where: { id: document.id } });
    expect(await prisma.laboratoryResult.findUniqueOrThrow({ where: { id: b } })).toMatchObject({ sourceDocumentId: null, duplicateOfId: a });
  });

  it('the database refuses what the application never asks for', async () => {
    const her = await account();
    const other = await account();
    const [a, b, c] = [await add(her, 'PERIOD'), await add(her, 'PERIOD'), await add(her, 'PERIOD')];
    const theirs = await add(other, 'PERIOD');
    const link = (id: string, to: string | null, extra: object = {}) =>
      prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT set_config('femme.revision_context', ${JSON.stringify({ actorKind: 'PATIENT', actorId: her.userId, workflow: 'PATIENT_API', reasonCode: 'STATUS_CHANGE' })}, true)`;
        await tx.cycleRecord.update({ where: { id }, data: { duplicateOfId: to, ...extra } });
      });
    await expectDbError(link(a, a), /once|counted/);
    await expectDbError(link(a, theirs), /same owner/);
    await expectDbError(link(a, b, { cycleNotes: 'x' }), /not edited/);
    await link(a, b);
    await expectDbError(link(a, c), /once/);
    await expectDbError(link(c, a), /counted/);
    await expectDbError(link(b, c), /cannot itself be set aside/);
    await expectDbError(link(a, b, { cycleNotes: 'x' }), /not edited/);
    await expectDbError(prisma.cycleRecord.create({ data: { userId: her.userId, ...MANUAL, periodStart: day('2026-03-01'), duplicateOfId: c } }), /created set aside/);
    await expectDbError(
      prisma.duplicateDecision.create({ data: { userId: her.userId, actorId: her.userId, recordType: 'MEDICATION', firstId: 'a', secondId: 'b', keptId: 'a', choice: 'SAME_THING', firstVersion: 1, secondVersion: 1 } }),
      /choice_available/,
    );
  });
});
