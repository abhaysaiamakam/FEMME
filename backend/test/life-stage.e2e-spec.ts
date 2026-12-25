import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { LIFE_STAGE_CATALOGUE, LIFE_STAGES } from '../src/modules/life-stage/life-stage-catalogue.js';
import { LifeStageService } from '../src/modules/life-stage/life-stage.service.js';
import { isConsistent } from '../src/modules/life-stage/life-stage-rules.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { setRevisionContext } from '../src/modules/health-records/record-revision.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { PLANNERS } from './helpers/quiet-background.js';
import { seedEveryTable } from './helpers/every-table.js';
import { registeredTestStaff, removeTestStaff } from './helpers/staff-cleanup.js';

/** M12.1 stage A, against the frozen plan (AC1 to AC7b). Synthetic data only. */
describe('Life stage: confirmation, history and corrections (e2e, M12.1 stage A)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const BASE = '/life-stage';

  type Her = { id: string; auth: { Authorization: string } };
  const account = async (): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { id: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  const confirm = (her: Her, body: object) => http().post(`${BASE}/transitions`).set(her.auth).send(body);
  const read = async (her: Her) => (await http().get(BASE).set(her.auth).expect(200)).body;
  const correct = (her: Her, id: string, body: object) => http().patch(`${BASE}/entries/${id}`).set(her.auth).send(body);
  const rowsOf = (her: Her) => prisma.lifeStageEntry.findMany({ where: { userId: her.id }, orderBy: { position: 'asc' } });
  /** Her life-stage audit events only: reading other routes is audited too and is not what is being counted. */
  const auditCount = (her: Her) => prisma.auditEvent.count({ where: { subjectId: her.id, resourceType: 'LIFE_STAGE_ENTRY' } });

  /** Tables that change with her sign-in or with the audit trail itself, not with what she recorded. */
  const NOT_HERS_TO_COMPARE = new Set(['LifeStageEntry', 'IdempotencyRecord', 'RefreshSession', 'Session', 'LoginAttempt', 'AuthSession',
    // written by the planners on the hour, by a worker of another test file as well as by this one (pausing this file's worker cannot stop them): not what a move did (M13.4)
    'CheckInOccurrence', 'LoggingReminder']);
  let tables: string[] | null = null;
  /** A fingerprint of every table that holds something of hers, so that a move can be shown to have changed nothing else. */
  const snapshot = async (userId: string): Promise<Record<string, string>> => {
    tables ??= (
      await prisma.$queryRaw<Array<{ table_name: string }>>`SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'userId' ORDER BY table_name`
    ).map((row) => row.table_name).filter((name) => !NOT_HERS_TO_COMPARE.has(name));
    const result: Record<string, string> = {};
    for (const table of tables) {
      const [row] = await prisma.$queryRawUnsafe<Array<{ h: string; c: number }>>(
        `SELECT COALESCE(md5(string_agg(t::text, '|' ORDER BY t::text)), '') AS h, count(*)::int AS c FROM "${table}" t WHERE "userId" = $1`,
        userId,
      );
      result[table] = `${row.c}:${row.h}`;
    }
    // what she shares is held under the owner, not under a user column
    const [shares] = await prisma.$queryRawUnsafe<Array<{ h: string; c: number }>>(`SELECT COALESCE(md5(string_agg(t::text, '|' ORDER BY t::text)), '') AS h, count(*)::int AS c FROM "SharePermission" t WHERE "ownerId" = $1`, userId);
    result.SharePermission = `${shares.c}:${shares.h}`;
    return result;
  };
  /** Every item on her timeline, dated and undated, as ids. */
  const timelineIds = async (her: Her): Promise<string[]> => {
    const ids: string[] = [];
    for (const path of ['/health/timeline', '/health/timeline/undated']) {
      let cursor: string | null = null;
      do {
        const res: request.Response = await http().get(path).query({ limit: 100, ...(cursor ? { cursor } : {}) }).set(her.auth).expect(200);
        ids.push(...res.body.data.map((item: { id: string }) => item.id));
        cursor = res.body.pageInfo?.nextCursor ?? null;
      } while (cursor);
    }
    return ids.sort();
  };
  const surfaces = async (her: Her) => {
    const out: Record<string, unknown> = {};
    for (const path of ['/onboarding/me', '/health/profile/me/modules', '/health/profile/me/experience', '/notifications/settings', '/health/timeline']) {
      out[path] = (await http().get(path).set(her.auth).expect(200)).body;
    }
    return out;
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    // the reminder and check-in planners add rows for any account that is due; the snapshots below must see only what a move did
    for (const planner of PLANNERS) await app.get(planner).worker.pause();
  }, 180_000);

  afterAll(async () => {
    for (const planner of PLANNERS) await app.get(planner).worker.resume();
    // her accounts first (the findings she was given pin rule versions), then the synthetic staff, one at a time
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    for (const staffId of registeredTestStaff()) await removeTestStaff(prisma, [staffId]);
    await app.close();
  });

  it('reads UNSET with no history, and nothing she does or records assigns a stage (AC1, AC5, AC7b)', async () => {
    const her = await account();
    const first = await read(her);
    expect(first.current).toEqual({ stage: 'UNSET', entryId: null, effectiveOn: null, confirmedAt: null });
    expect(first.history).toEqual([]);
    // she records things that could be mistaken for a stage: a pregnancy, a trying period, a statement that her periods stopped, a journey
    await prisma.tryingPeriod.create({ data: { userId: her.id, startedOn: new Date('2026-01-05T00:00:00Z'), ...WORKFLOW_PROVENANCE.patientStructuredEntry } });
    await prisma.pregnancy.create({ data: { userId: her.id, status: 'ONGOING', startedOn: new Date('2026-02-01T00:00:00Z'), startedPrecision: 'DAY', ...WORKFLOW_PROVENANCE.patientStructuredEntry } }).catch(() => undefined);
    await prisma.periodsStoppedStatement.create({ data: { userId: her.id, lastPeriodOn: new Date('2024-01-01T00:00:00Z'), ...WORKFLOW_PROVENANCE.patientStructuredEntry } });
    expect((await read(her)).current.stage).toBe('UNSET');
    expect(await prisma.lifeStageEntry.count({ where: { userId: her.id } })).toBe(0);
    // nothing chooses TRACKING for her, and nothing is refused or accepted because of those records
    expect((await confirm(her, { stage: 'TRACKING' }).expect(201)).body.stage).toBe('TRACKING');
  });

  it('offers a catalogue of availability only, with UNSET named as no stage (D1, D5)', async () => {
    const her = await account();
    const catalogue = (await http().get(`${BASE}/catalogue`).set(her.auth).expect(200)).body;
    expect(catalogue.version).toBe('v1');
    expect(catalogue.stages.map((stage: { key: string }) => stage.key).sort()).toEqual([...LIFE_STAGES].sort());
    expect(catalogue.unset.stage).toBe('UNSET');
    expect(catalogue.stages.map((stage: { key: string }) => stage.key)).not.toContain('UNSET');
    await http().get(`${BASE}/catalogue`).expect(401);
  });

  it('lets every other feature work while she is UNSET, and a stage changes none of what they show (AC4, AC7b)', async () => {
    const her = await account();
    await http().post('/health/symptoms').set(her.auth).send({ name: 'Fatigue', startedOn: { value: '2026-03-01', precision: 'DAY' } }).expect(201);
    const before = await surfaces(her);
    await http().post('/health/symptoms').set(her.auth).send({ name: 'Headache', startedOn: { value: '2026-03-02', precision: 'DAY' } }).expect(201);
    const unsetAfterRecording = await surfaces(her);
    expect(Object.keys(unsetAfterRecording)).toEqual(Object.keys(before));
    await confirm(her, { stage: 'PREGNANT' }).expect(201);
    const withStage = await surfaces(her);
    await confirm(her, { stage: 'MENOPAUSE' }).expect(201);
    // her modules, onboarding, preferences and journeys read the same whatever her stage, and the stage hides nothing
    for (const path of ['/onboarding/me', '/health/profile/me/modules', '/notifications/settings']) {
      expect((await surfaces(her))[path]).toEqual(withStage[path]);
      expect(withStage[path]).toEqual(unsetAfterRecording[path]);
    }
  });

  it('confirms each of the eight stages from UNSET, adding only the stage row and its audit event (AC2, AC5)', async () => {
    for (const stage of LIFE_STAGES) {
      const her = await account();
      const other = await account();
      await seedEveryTable(app, prisma, her.id, other.id, `UNSET${randomUUID().slice(0, 6)}`);
      await prisma.lifeStageEntry.deleteMany({ where: { userId: her.id } });
      const before = await snapshot(her.id);
      const timeline = await timelineIds(her);
      const audits = await auditCount(her);
      const res = await confirm(her, { stage, day: '2026-03-01' }).expect(201);
      expect(res.body).toMatchObject({ stage, position: 1, effectiveOn: '2026-03-01', effectiveEndedOn: null, supportingRecord: null });
      expect(await snapshot(her.id)).toEqual(before);
      // only additions: her stage row and its one neutral milestone, nothing else on her timeline moved
      expect(await timelineIds(her)).toEqual([...timeline, `MILESTONE:${res.body.id}`].sort());
      expect(await auditCount(her)).toBe(audits + 1);
      expect((await read(her)).current.stage).toBe(stage);
    }
  }, 240_000);

  it('compares, before and after a move, every kind of thing the plan names, each holding something of hers (AC2)', async () => {
    const her = await account();
    const other = await account();
    await seedEveryTable(app, prisma, her.id, other.id, `AC2${randomUUID().slice(0, 6)}`);
    await prisma.lifeStageEntry.deleteMany({ where: { userId: her.id } });
    await prisma.moduleSelection.upsert({ where: { userId_moduleKey: { userId: her.id, moduleKey: 'pcos' } }, create: { userId: her.id, moduleKey: 'pcos', state: 'ENABLED' }, update: {} });
    const snap = await snapshot(her.id);
    const held = (table: string) => Number((snap[table] ?? '0:').split(':')[0]);
    // records, documents, findings, evidence, consent, sharing, conditions and journey selections
    for (const table of ['HealthProfile', 'MedicalCondition', 'MedicalDocument', 'Finding', 'FindingEvidence', 'HealthConsent', 'SharePermission', 'JourneySelection', 'ModuleSelection', 'Medication', 'SymptomEntry', 'CycleRecord', 'RecordRevision']) {
      expect(held(table), `${table} holds something of hers`).toBeGreaterThan(0);
    }
    const timeline = await timelineIds(her);
    expect(timeline.length).toBeGreaterThan(0);
    for (const stage of ['PREGNANT', 'PREGNANCY_ENDED', 'MENOPAUSE'] as const) {
      await confirm(her, { stage }).expect(201);
      expect(await snapshot(her.id), stage).toEqual(snap);
    }
    // and only the stage entries and their milestones were added to her timeline
    expect((await timelineIds(her)).filter((id) => !timeline.includes(id) && !id.startsWith('MILESTONE:'))).toEqual([]);
  }, 120_000);

  it('moves between every ordered pair of the eight stages, nothing else changing, never needing another stage first (AC2, AC5)', async () => {
    // an Eulerian circuit over the complete directed graph of 8 stages: every one of the 56 ordered moves exactly once
    const out = new Map(LIFE_STAGES.map((stage) => [stage, LIFE_STAGES.filter((other) => other !== stage)]));
    const stack = [LIFE_STAGES[0]];
    const route: string[] = [];
    while (stack.length > 0) {
      const next = out.get(stack.at(-1)!)!.pop();
      if (next) stack.push(next);
      else route.push(stack.pop()!);
    }
    route.reverse();
    expect(route).toHaveLength(57);
    const moves = route.slice(1).map((to, index) => `${route[index]}>${to}`);
    expect(new Set(moves).size).toBe(56);

    const her = await account();
    const other = await account();
    await seedEveryTable(app, prisma, her.id, other.id, `CIRC${randomUUID().slice(0, 6)}`);
    await prisma.lifeStageEntry.deleteMany({ where: { userId: her.id } });
    await confirm(her, { stage: route[0] }).expect(201);
    let before = await snapshot(her.id);
    let timeline = await timelineIds(her);
    for (let index = 1; index < route.length; index++) {
      const audits = await auditCount(her);
      const res = await confirm(her, { stage: route[index] }).expect(201);
      expect(res.body).toMatchObject({ stage: route[index], position: index + 1 });
      const after = await snapshot(her.id);
      expect(after, `${route[index - 1]} to ${route[index]}`).toEqual(before);
      const nextTimeline = await timelineIds(her);
      expect(nextTimeline, `${route[index - 1]} to ${route[index]}`).toEqual([...timeline, `MILESTONE:${res.body.id}`].sort());
      expect(await auditCount(her)).toBe(audits + 1);
      before = after;
      timeline = nextTimeline;
    }
    const history = (await read(her)).history;
    expect(history).toHaveLength(57);
    expect(history.map((entry: { position: number }) => entry.position)).toEqual(Array.from({ length: 57 }, (_, index) => index + 1));
    // every entry is hers, confirmed once, in order
    expect(new Set(history.map((entry: { id: string }) => entry.id)).size).toBe(57);
  }, 600_000);

  it('refuses a repeat of the stage she is in, UNSET and an unknown stage, writing nothing (AC5)', async () => {
    const her = await account();
    await confirm(her, { stage: 'TRACKING' }).expect(201);
    const before = await rowsOf(her);
    const audits = await auditCount(her);
    await confirm(her, { stage: 'TRACKING' }).expect(409);
    for (const stage of ['UNSET', 'tracking', 'PREGNANT ', '', 'INFERRED', null, 7]) await confirm(her, { stage }).expect(400);
    await confirm(her, {}).expect(400);
    // the same rows and the same audit trail as before
    expect(await rowsOf(her)).toEqual(before);
    expect(await auditCount(her)).toBe(audits);
  });

  it('checks only the kind and ownership of a supporting record, never what it says (AC5)', async () => {
    const her = await account();
    const other = await account();
    const pregnancy = await prisma.pregnancy.create({ data: { userId: her.id, status: 'ONGOING', startedOn: new Date('2026-02-01T00:00:00Z'), startedPrecision: 'DAY', ...WORKFLOW_PROVENANCE.patientStructuredEntry } });
    const trying = await prisma.tryingPeriod.create({ data: { userId: her.id, startedOn: new Date('2026-01-05T00:00:00Z'), ...WORKFLOW_PROVENANCE.patientStructuredEntry } });
    const statement = await prisma.periodsStoppedStatement.create({ data: { userId: her.id, lastPeriodOn: new Date('2024-01-01T00:00:00Z'), ...WORKFLOW_PROVENANCE.patientStructuredEntry } });
    const theirs = await prisma.pregnancy.create({ data: { userId: other.id, status: 'ONGOING', startedOn: new Date('2026-02-01T00:00:00Z'), startedPrecision: 'DAY', ...WORKFLOW_PROVENANCE.patientStructuredEntry } });
    const before = await rowsOf(her);

    // a kind the stage does not list, a kind the stage lists for no one, a missing record and another woman's record write nothing
    await confirm(her, { stage: 'TRACKING', supportingRecord: { kind: 'PREGNANCY', id: pregnancy.id } }).expect(400);
    await confirm(her, { stage: 'CONCEIVING', supportingRecord: { kind: 'PREGNANCY', id: pregnancy.id } }).expect(400);
    await confirm(her, { stage: 'MENOPAUSE', supportingRecord: { kind: 'TRYING_PERIOD', id: trying.id } }).expect(400);
    await confirm(her, { stage: 'PREGNANT', supportingRecord: { kind: 'MOTHER', id: pregnancy.id } }).expect(400);
    const missing = await confirm(her, { stage: 'PREGNANT', supportingRecord: { kind: 'PREGNANCY', id: 'missing-id' } }).expect(404);
    const foreign = await confirm(her, { stage: 'PREGNANT', supportingRecord: { kind: 'PREGNANCY', id: theirs.id } }).expect(404);
    expect(foreign.body.message).toBe(missing.body.message);
    expect(await rowsOf(her)).toEqual(before);

    // what the record says is not checked: an ongoing pregnancy may support "my pregnancy has ended"
    for (const [stage, support] of [
      ['CONCEIVING', { kind: 'TRYING_PERIOD', id: trying.id }],
      ['PREGNANCY_ENDED', { kind: 'PREGNANCY', id: pregnancy.id }],
      ['PREGNANT', { kind: 'PREGNANCY', id: pregnancy.id }],
      ['MENOPAUSE', { kind: 'PERIODS_STOPPED_STATEMENT', id: statement.id }],
    ] as const) {
      const res = await confirm(her, { stage, supportingRecord: support }).expect(201);
      expect(res.body.supportingRecord).toEqual({ ...support, available: true });
    }
    // and nothing she pointed to was changed
    expect((await prisma.pregnancy.findUniqueOrThrow({ where: { id: pregnancy.id } })).status).toBe('ONGOING');
    expect(await prisma.pregnancy.count({ where: { userId: her.id } })).toBe(1);
    // pointing at a record that is later deleted leaves the entry, saying the record is gone
    await prisma.tryingPeriod.delete({ where: { id: trying.id } });
    const entry = (await read(her)).history.find((item: { stage: string }) => item.stage === 'CONCEIVING');
    expect(entry.supportingRecord).toEqual({ kind: 'TRYING_PERIOD', id: trying.id, available: false });
  });

  it('accepts only real days that are not in the future or before the stage she was in (AC5, AC7a)', async () => {
    const her = await account();
    await confirm(her, { stage: 'TRACKING', day: '2026-01-10' }).expect(201);
    const before = await rowsOf(her);
    for (const day of ['2099-01-01', '1899-12-31', '2026-02-30', '2026/01/20', '20260120', 'yesterday', 20260120]) {
      await confirm(her, { stage: 'CONCEIVING', day }).expect(400);
    }
    await confirm(her, { stage: 'CONCEIVING', day: '2026-01-09' }).expect(400);
    expect(await rowsOf(her)).toEqual(before);
    // the same day is allowed; so is no day, which has no effective start or end
    const same = await confirm(her, { stage: 'CONCEIVING', day: '2026-01-10' }).expect(201);
    expect(same.body.effectiveOn).toBe('2026-01-10');
    const none = await confirm(her, { stage: 'PREGNANT' }).expect(201);
    expect(none.body).toMatchObject({ effectiveOn: null, effectiveEndedOn: null });
    const view = await read(her);
    expect(view.history.map((entry: { effectiveEndedOn: string | null }) => entry.effectiveEndedOn)).toEqual(['2026-01-10', null, null]);
    // a day after the stage with no day is compared with the nearest dated one before it
    await confirm(her, { stage: 'PREGNANCY_ENDED', day: '2026-01-05' }).expect(400);
    await confirm(her, { stage: 'PREGNANCY_ENDED', day: '2026-02-01' }).expect(201);
    expect(isConsistent((await rowsOf(her)).map((row) => ({ position: row.position, effectiveOn: row.effectiveOn?.toISOString().slice(0, 10) ?? null })))).toBe(true);
  });

  it('answers a repeated or simultaneous confirmation with one new row (AC6)', async () => {
    const her = await account();
    const key = randomUUID().replaceAll('-', '');
    const first = await http().post(`${BASE}/transitions`).set(her.auth).set('Idempotency-Key', key).send({ stage: 'TRACKING' }).expect(201);
    const replay = await http().post(`${BASE}/transitions`).set(her.auth).set('Idempotency-Key', key).send({ stage: 'TRACKING' });
    expect([200, 201]).toContain(replay.status);
    expect(replay.body.id).toBe(first.body.id);
    expect(await prisma.lifeStageEntry.count({ where: { userId: her.id } })).toBe(1);
    // without a key, confirming the same stage again is refused
    await confirm(her, { stage: 'TRACKING' }).expect(409);

    // the same request twice at the same moment: one row
    const twin = await account();
    const both = await Promise.all([confirm(twin, { stage: 'PREGNANT' }), confirm(twin, { stage: 'PREGNANT' })]);
    expect(both.map((res) => res.status).sort((a, b) => a - b)).toEqual([201, 409]);
    expect(await prisma.lifeStageEntry.count({ where: { userId: twin.id } })).toBe(1);

    // different requests at the same moment: each is a real confirmation, in some order, with no gap or repeat in the positions
    const rush = await account();
    const stages = ['TRACKING', 'CONCEIVING', 'PREGNANT', 'POSTPARTUM', 'MOTHERHOOD', 'MENOPAUSE'];
    const results = await Promise.all(stages.map((stage) => confirm(rush, { stage })));
    expect(results.every((res) => res.status === 201)).toBe(true);
    const rows = await rowsOf(rush);
    expect(rows.map((row) => row.position)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(new Set(rows.map((row) => row.stage)).size).toBe(6);
    expect((await read(rush)).current.entryId).toBe(rows.at(-1)!.id);
    for (let index = 1; index < rows.length; index++) expect(rows[index].stage).not.toBe(rows[index - 1].stage);
  });

  it('corrects only the day or the supporting record, and keeps everything needed to audit the change (AC7)', async () => {
    const her = await account();
    const trying = await prisma.tryingPeriod.create({ data: { userId: her.id, startedOn: new Date('2026-01-05T00:00:00Z'), ...WORKFLOW_PROVENANCE.patientStructuredEntry } });
    const a = (await confirm(her, { stage: 'TRACKING', day: '2026-01-01' }).expect(201)).body;
    const b = (await confirm(her, { stage: 'CONCEIVING', day: '2026-02-01', supportingRecord: { kind: 'TRYING_PERIOD', id: trying.id } }).expect(201)).body;
    await confirm(her, { stage: 'PREGNANT', day: '2026-03-01' }).expect(201);
    expect(b).toMatchObject({ revision: 1, edited: false, corrected: false });

    // a stage is never changed by a correction; a correction says what it is based on and changes something
    await correct(her, b.id, { stage: 'PREGNANT', day: '2026-02-05', expectedRevision: 1 }).expect(400);
    expect((await prisma.lifeStageEntry.findUniqueOrThrow({ where: { id: b.id } })).stage).toBe('CONCEIVING');
    await correct(her, b.id, { day: '2026-02-05' }).expect(400);
    await correct(her, b.id, { expectedRevision: 1 }).expect(400);
    await correct(her, b.id, { day: '2026-02-05', expectedRevision: 9 }).expect(409);
    expect((await prisma.lifeStageEntry.findUniqueOrThrow({ where: { id: b.id } })).revision).toBe(1);

    const fixed = (await correct(her, b.id, { day: '2026-02-05', expectedRevision: 1, revisionReason: 'USER_CORRECTION', revisionNote: 'I misremembered' }).expect(200)).body;
    expect(fixed).toMatchObject({ stage: 'CONCEIVING', position: 2, effectiveOn: '2026-02-05', revision: 2, corrected: true });
    expect(fixed.confirmedAt).toEqual(b.confirmedAt);
    // the neighbours read the corrected day
    const view = await read(her);
    expect(view.history.map((entry: { effectiveEndedOn: string | null }) => entry.effectiveEndedOn)).toEqual(['2026-02-05', '2026-03-01', null]);

    await correct(her, b.id, { supportingRecord: null, expectedRevision: 2 }).expect(200);
    await correct(her, b.id, { day: null, expectedRevision: 3 }).expect(200);

    const history = (await http().get(`${BASE}/entries/${b.id}/revisions`).set(her.auth).expect(200)).body;
    expect(history).toMatchObject({ entryId: b.id, stage: 'CONCEIVING' });
    expect(history.confirmedAt).toBe(b.confirmedAt);
    // the original value and its provenance are never lost
    expect(history.original).toMatchObject({ effectiveOn: '2026-02-01', supportingRecord: { kind: 'TRYING_PERIOD', id: trying.id }, provenance: { source: 'USER_ENTERED', verification: 'UNVERIFIED' } });
    expect(history.revisions).toHaveLength(3);
    expect(history.revisions[0]).toMatchObject({
      revision: 1,
      changedFields: ['effectiveOn'],
      before: { effectiveOn: '2026-02-01' },
      after: { effectiveOn: '2026-02-05' },
      correctedBy: { actorKind: 'PATIENT', actorId: her.id, reasonCode: 'USER_CORRECTION', note: 'I misremembered' },
      provenanceBefore: { source: 'USER_ENTERED' },
      provenanceAfter: { source: 'USER_ENTERED' },
    });
    expect(new Date(history.revisions[0].correctedAt).getTime()).toBeGreaterThan(new Date(b.confirmedAt).getTime());
    expect(history.revisions[1]).toMatchObject({ before: { supportingRecord: { kind: 'TRYING_PERIOD' } }, after: { supportingRecord: null } });
    expect(history.revisions[2]).toMatchObject({ before: { effectiveOn: '2026-02-05' }, after: { effectiveOn: null } });
    expect(history.current).toMatchObject({ effectiveOn: null, supportingRecord: null, revision: 4 });
    expect(history.current.lastCorrectedAt).not.toBeNull();
    // the ordinary revision route reads the same history, owner only
    const generic = await http().get(`/health/records/life-stage/${b.id}/revisions`).set(her.auth).expect(200);
    expect(generic.body.revisions).toHaveLength(3);
    // the first row, untouched, has no revisions
    expect((await http().get(`${BASE}/entries/${a.id}/revisions`).set(her.auth).expect(200)).body.revisions).toEqual([]);
    // the database itself keeps what she confirmed
    await expect(prisma.lifeStageEntry.update({ where: { id: b.id }, data: { stage: 'MENOPAUSE' } })).rejects.toThrow();
    await expect(prisma.lifeStageEntry.update({ where: { id: b.id }, data: { confirmedAt: new Date('2020-01-01T00:00:00Z') } })).rejects.toThrow();
    await expect(prisma.lifeStageEntry.update({ where: { id: b.id }, data: { position: 99 } })).rejects.toThrow();
    // even with a valid revision context, as a correction has, the database refuses a changed stage, position, confirmation time or owner
    const stranger = await account();
    for (const data of [{ stage: 'MENOPAUSE' as const }, { position: 99 }, { confirmedAt: new Date('2020-01-01T00:00:00Z') }, { userId: stranger.id }]) {
      await expect(
        prisma.$transaction(async (tx) => {
          await setRevisionContext(tx, { actorKind: 'PATIENT', actorId: her.id, workflow: 'PATIENT_API', reasonCode: 'USER_CORRECTION', note: null });
          await tx.lifeStageEntry.update({ where: { id: b.id }, data });
        }),
      ).rejects.toThrow();
    }
    const kept = await prisma.lifeStageEntry.findUniqueOrThrow({ where: { id: b.id } });
    expect(kept).toMatchObject({ stage: 'CONCEIVING', position: 2, userId: her.id });
  });

  it('refuses a correction that would reverse, overlap or break the history, and then changes nothing at all (AC7a)', async () => {
    type Case = { name: string; days: Array<string | null>; target: number; day: string | null; accepted: boolean };
    const cases: Case[] = [
      { name: 'first row, before its successor', days: ['2026-02-01', '2026-03-01', '2026-04-01'], target: 1, day: '2026-02-20', accepted: true },
      { name: 'first row, after its successor', days: ['2026-02-01', '2026-03-01', '2026-04-01'], target: 1, day: '2026-03-02', accepted: false },
      { name: 'middle row, between its neighbours', days: ['2026-02-01', '2026-03-01', '2026-04-01'], target: 2, day: '2026-03-20', accepted: true },
      { name: 'middle row, on the earlier day', days: ['2026-02-01', '2026-03-01', '2026-04-01'], target: 2, day: '2026-02-01', accepted: true },
      { name: 'middle row, on the later day', days: ['2026-02-01', '2026-03-01', '2026-04-01'], target: 2, day: '2026-04-01', accepted: true },
      { name: 'middle row, before the earlier row', days: ['2026-02-01', '2026-03-01', '2026-04-01'], target: 2, day: '2026-01-31', accepted: false },
      { name: 'middle row, after the later row', days: ['2026-02-01', '2026-03-01', '2026-04-01'], target: 2, day: '2026-04-02', accepted: false },
      { name: 'last row, before its predecessor', days: ['2026-02-01', '2026-03-01', '2026-04-01'], target: 3, day: '2026-02-28', accepted: false },
      { name: 'last row, any later day', days: ['2026-02-01', '2026-03-01', '2026-04-01'], target: 3, day: '2026-06-01', accepted: true },
      { name: 'a row with no neighbours with a day', days: [null, null, null], target: 2, day: '2026-05-05', accepted: true },
      { name: 'a day added between undated rows and dated ones, too early', days: ['2026-02-01', null, '2026-04-01'], target: 2, day: '2026-01-15', accepted: false },
      { name: 'a day added between undated rows and dated ones, too late', days: ['2026-02-01', null, '2026-04-01'], target: 2, day: '2026-04-15', accepted: false },
      { name: 'a day added between undated rows and dated ones, between them', days: ['2026-02-01', null, '2026-04-01'], target: 2, day: '2026-03-03', accepted: true },
      { name: 'a day compared across rows with no day', days: ['2026-02-01', null, null, '2026-04-01'], target: 3, day: '2026-01-01', accepted: false },
      { name: 'a day taken away', days: ['2026-02-01', '2026-03-01', '2026-04-01'], target: 2, day: null, accepted: true },
    ];
    const stagesInOrder = ['TRACKING', 'CONCEIVING', 'PREGNANT', 'PREGNANCY_ENDED'];
    for (const item of cases) {
      const her = await account();
      for (const [index, day] of item.days.entries()) await confirm(her, { stage: stagesInOrder[index], ...(day ? { day } : {}) }).expect(201);
      const rows = await rowsOf(her);
      const target = rows[item.target - 1];
      const revisionsBefore = await prisma.recordRevision.count({ where: { recordTable: 'LifeStageEntry', recordId: { in: rows.map((row) => row.id) } } });
      const audits = await auditCount(her);
      const res = await correct(her, target.id, { day: item.day, expectedRevision: 1 });
      if (item.accepted) {
        expect(res.status, item.name).toBe(200);
        expect(isConsistent((await rowsOf(her)).map((row) => ({ position: row.position, effectiveOn: row.effectiveOn?.toISOString().slice(0, 10) ?? null }))), item.name).toBe(true);
      } else {
        expect(res.status, item.name).toBe(400);
        // the row, every revision, the revision count and the audit trail are exactly as they were
        expect(await rowsOf(her), item.name).toEqual(rows);
        expect(await prisma.recordRevision.count({ where: { recordTable: 'LifeStageEntry', recordId: { in: rows.map((row) => row.id) } } }), item.name).toBe(revisionsBefore);
        expect(await auditCount(her), item.name).toBe(audits);
        expect((await prisma.lifeStageEntry.findUniqueOrThrow({ where: { id: target.id } })).revision, item.name).toBe(1);
      }
    }
    // a correction cannot name a future day or a day before 1900
    const her = await account();
    const row = (await confirm(her, { stage: 'TRACKING', day: '2026-01-01' }).expect(201)).body;
    await correct(her, row.id, { day: '2099-01-01', expectedRevision: 1 }).expect(400);
    await correct(her, row.id, { day: '1899-01-01', expectedRevision: 1 }).expect(400);
    expect((await prisma.lifeStageEntry.findUniqueOrThrow({ where: { id: row.id } })).revision).toBe(1);
  }, 240_000);

  it('keeps the history consistent when corrections and new confirmations arrive together (AC7a)', async () => {
    const her = await account();
    const first = (await confirm(her, { stage: 'TRACKING', day: '2026-01-01' }).expect(201)).body;
    const second = (await confirm(her, { stage: 'CONCEIVING', day: '2026-03-01' }).expect(201)).body;
    // one correction would move the second stage before the first, the other a new stage onto a day before it
    const results = await Promise.all([
      correct(her, second.id, { day: '2026-01-15', expectedRevision: 1 }),
      correct(her, first.id, { day: '2026-02-15', expectedRevision: 1 }),
      confirm(her, { stage: 'PREGNANT', day: '2026-03-10' }),
      confirm(her, { stage: 'PREGNANCY_ENDED', day: '2026-02-01' }),
    ]);
    expect(results.every((res) => [200, 201, 400, 409].includes(res.status))).toBe(true);
    const rows = await rowsOf(her);
    expect(isConsistent(rows.map((row) => ({ position: row.position, effectiveOn: row.effectiveOn?.toISOString().slice(0, 10) ?? null })))).toBe(true);
    expect(rows.map((row) => row.position)).toEqual(rows.map((_, index) => index + 1));
    for (let index = 1; index < rows.length; index++) expect(rows[index].stage).not.toBe(rows[index - 1].stage);
  });

  it('lets her delete one entry, with its revisions, leaving every other entry and record as it was (AC14)', async () => {
    const her = await account();
    const other = await account();
    await seedEveryTable(app, prisma, her.id, other.id, `DEL${randomUUID().slice(0, 6)}`);
    await prisma.lifeStageEntry.deleteMany({ where: { userId: her.id } });
    const a = (await confirm(her, { stage: 'TRACKING', day: '2026-01-01' }).expect(201)).body;
    const b = (await confirm(her, { stage: 'CONCEIVING', day: '2026-02-01' }).expect(201)).body;
    const c = (await confirm(her, { stage: 'PREGNANT', day: '2026-03-01' }).expect(201)).body;
    await correct(her, b.id, { day: '2026-02-10', expectedRevision: 1 }).expect(200);
    const theirs = (await confirm(other, { stage: 'TRACKING' }).expect(201)).body;
    const others = await snapshot(her.id);
    const otherRevisions = await prisma.recordRevision.count({ where: { userId: her.id, recordTable: { not: 'LifeStageEntry' } } });
    const before = await rowsOf(her);
    const audits = await auditCount(her);

    // another woman's entry and a missing one answer alike, and write nothing
    const foreign = await http().delete(`${BASE}/entries/${theirs.id}`).set(her.auth).expect(404);
    const missing = await http().delete(`${BASE}/entries/missing-entry`).set(her.auth).expect(404);
    expect(foreign.body.message).toBe(missing.body.message);
    await http().delete(`${BASE}/entries/${a.id}`).expect(401);
    expect(await rowsOf(her)).toEqual(before);
    expect(await auditCount(her)).toBe(audits);
    expect(await prisma.lifeStageEntry.count({ where: { userId: other.id } })).toBe(1);

    // the middle entry, which has a revision: it goes with its revisions, the others stay exactly as they were
    expect(await prisma.recordRevision.count({ where: { recordTable: 'LifeStageEntry', recordId: b.id } })).toBe(1);
    expect((await http().delete(`${BASE}/entries/${b.id}`).set(her.auth).expect(200)).body).toEqual({ id: b.id, deleted: true });
    expect(await prisma.recordRevision.count({ where: { recordTable: 'LifeStageEntry', recordId: b.id } })).toBe(0);
    expect(await rowsOf(her)).toEqual(before.filter((row) => row.id !== b.id));
    // only the deleted entry's own revision history differs (the revisions of every other kind of record are counted below)
    const nowSnap = await snapshot(her.id);
    expect(Object.keys(nowSnap).filter((table) => nowSnap[table] !== others[table])).toEqual(['RecordRevision']);
    expect(await prisma.recordRevision.count({ where: { userId: her.id, recordTable: { not: 'LifeStageEntry' } } })).toBe(otherRevisions);
    const view = await read(her);
    expect(view.current).toMatchObject({ stage: 'PREGNANT', entryId: c.id });
    expect(view.history.map((entry: { position: number; effectiveEndedOn: string | null }) => [entry.position, entry.effectiveEndedOn])).toEqual([[1, '2026-03-01'], [3, null]]);
    await http().delete(`${BASE}/entries/${b.id}`).set(her.auth).expect(404);

    // the audit says that she deleted, never what
    const events = await prisma.auditEvent.findMany({ where: { subjectId: her.id, resourceType: 'LIFE_STAGE_ENTRY', action: 'DELETE' } });
    expect(events.map((event) => (event.metadata as { operation: string }).operation)).toEqual(['life_stage_entry_deleted']);
    const text = JSON.stringify(events).toLowerCase();
    for (const word of [...LIFE_STAGES, '2026-0']) expect(text).not.toContain(word.toLowerCase());

    // the current entry: the one before it is current again; the last: UNSET, and she may confirm any stage afresh
    await http().delete(`${BASE}/entries/${c.id}`).set(her.auth).expect(200);
    expect((await read(her)).current).toMatchObject({ stage: 'TRACKING', entryId: a.id });
    await confirm(her, { stage: 'TRACKING' }).expect(409);
    await http().delete(`${BASE}/entries/${a.id}`).set(her.auth).expect(200);
    expect((await read(her)).current).toEqual({ stage: 'UNSET', entryId: null, effectiveOn: null, confirmedAt: null });
    expect((await confirm(her, { stage: 'TRACKING' }).expect(201)).body.position).toBe(1);
    const finalSnap = await snapshot(her.id);
    expect(Object.keys(finalSnap).filter((table) => finalSnap[table] !== others[table])).toEqual(['RecordRevision']);
    expect(await prisma.recordRevision.count({ where: { userId: her.id, recordTable: { not: 'LifeStageEntry' } } })).toBe(otherRevisions);
  }, 120_000);

  it('suggests from her own records only when she asks, and never stores, sends or acts on a suggestion (AC10, D4, D8)', async () => {
    const her = await account();
    const other = await account();
    await prisma.pregnancy.create({ data: { userId: other.id, status: 'ONGOING', startedOn: new Date('2026-02-01T00:00:00Z'), startedPrecision: 'DAY', ...WORKFLOW_PROVENANCE.patientStructuredEntry } });
    expect((await read(her)).suggestions).toEqual([]);

    const pregnancy = await prisma.pregnancy.create({ data: { userId: her.id, status: 'ONGOING', startedOn: new Date('2026-02-01T00:00:00Z'), startedPrecision: 'DAY', ...WORKFLOW_PROVENANCE.patientStructuredEntry } });
    const trying = await prisma.tryingPeriod.create({ data: { userId: her.id, startedOn: new Date('2026-01-05T00:00:00Z'), ...WORKFLOW_PROVENANCE.patientStructuredEntry } });
    const statement = await prisma.periodsStoppedStatement.create({ data: { userId: her.id, lastPeriodOn: new Date('2024-01-01T00:00:00Z'), ...WORKFLOW_PROVENANCE.patientStructuredEntry } });
    const rowsBefore = await rowsOf(her);
    const audits = await prisma.auditEvent.count({ where: { subjectId: her.id, resourceType: 'LIFE_STAGE_ENTRY' } });
    const notices = await prisma.notification.count({ where: { userId: her.id } });

    const view = await read(her);
    expect(view.current.stage).toBe('UNSET');
    expect(view.suggestions.map((item: { code: string }) => item.code).sort()).toEqual(['ONGOING_PREGNANCY_RECORD', 'OPEN_TRYING_PERIOD', 'PERIODS_STOPPED_STATEMENT']);
    const by = (code: string) => view.suggestions.find((item: { code: string }) => item.code === code);
    expect(by('ONGOING_PREGNANCY_RECORD')).toMatchObject({ candidateStages: ['PREGNANT'], basedOn: { kind: 'PREGNANCY', id: pregnancy.id } });
    expect(by('OPEN_TRYING_PERIOD')).toMatchObject({ candidateStages: ['CONCEIVING'], basedOn: { kind: 'TRYING_PERIOD', id: trying.id } });
    // a statement that periods stopped offers two stages and chooses neither (D8)
    expect(by('PERIODS_STOPPED_STATEMENT')).toMatchObject({ candidateStages: ['PERIMENOPAUSE', 'MENOPAUSE'], basedOn: { kind: 'PERIODS_STOPPED_STATEMENT', id: statement.id } });

    // hiding one is for that response only: nothing is stored, and it comes back on the next request
    const hidden = await http().get(BASE).query({ hide: 'OPEN_TRYING_PERIOD,PERIODS_STOPPED_STATEMENT' }).set(her.auth).expect(200);
    expect(hidden.body.suggestions.map((item: { code: string }) => item.code)).toEqual(['ONGOING_PREGNANCY_RECORD']);
    expect((await read(her)).suggestions).toHaveLength(3);
    await http().get(BASE).query({ hide: 'NOT_A_SUGGESTION' }).set(her.auth).expect(400);

    // asking changed nothing: no stage, no audit event, no notification, no change to her records
    expect(await rowsOf(her)).toEqual(rowsBefore);
    expect(await prisma.auditEvent.count({ where: { subjectId: her.id, resourceType: 'LIFE_STAGE_ENTRY' } })).toBe(audits);
    expect(await prisma.notification.count({ where: { userId: her.id } })).toBe(notices);
    expect((await prisma.pregnancy.findUniqueOrThrow({ where: { id: pregnancy.id } })).status).toBe('ONGOING');

    // once she confirms the stage, that suggestion goes; ending the record is only pointed out, never turned into a stage, and says nothing of how it went
    await confirm(her, { stage: 'PREGNANT' }).expect(201);
    expect((await read(her)).suggestions.map((item: { code: string }) => item.code)).not.toContain('ONGOING_PREGNANCY_RECORD');
    await prisma.$transaction(async (tx) => {
      await setRevisionContext(tx, { actorKind: 'PATIENT', actorId: her.id, workflow: 'PATIENT_API', reasonCode: 'STATUS_CHANGE', note: null });
      await tx.pregnancy.update({ where: { id: pregnancy.id }, data: { status: 'ENDED', endedOn: new Date('2026-03-01T00:00:00Z'), endedPrecision: 'DAY', outcome: 'MISCARRIAGE', outcomeBasis: 'STATED' } });
    });
    const ended = await read(her);
    expect(ended.current.stage).toBe('PREGNANT');
    expect(ended.suggestions.find((item: { code: string }) => item.code === 'PREGNANCY_RECORD_ENDED')).toMatchObject({ candidateStages: ['PREGNANCY_ENDED', 'POSTPARTUM'], basedOn: { kind: 'PREGNANCY', id: pregnancy.id } });
    const words = JSON.stringify(ended.suggestions).toLowerCase();
    for (const word of ['miscarriage', 'loss', 'lost', 'outcome', 'birth', 'baby', 'failed', 'stillbirth']) expect(words).not.toContain(word);
    await confirm(her, { stage: 'PREGNANCY_ENDED' }).expect(201);
    expect((await read(her)).suggestions.map((item: { code: string }) => item.code)).not.toContain('PREGNANCY_RECORD_ENDED');
    // another woman's records never show up for her
    expect(JSON.stringify(await read(other))).not.toContain(pregnancy.id);
  });

  it('puts one neutral milestone on her own timeline for each stage she confirmed, with no outcome and no reason (D9, AC2, AC12)', async () => {
    const her = await account();
    const other = await account();
    const pregnancy = await prisma.pregnancy.create({ data: { userId: her.id, status: 'ENDED', startedOn: new Date('2026-01-01T00:00:00Z'), startedPrecision: 'DAY', endedOn: new Date('2026-02-01T00:00:00Z'), endedPrecision: 'DAY', outcome: 'MISCARRIAGE', outcomeBasis: 'STATED', ...WORKFLOW_PROVENANCE.patientStructuredEntry } });
    const items = async (path: string, types = 'MILESTONE') => (await http().get(path).query({ types, limit: 100 }).set(her.auth).expect(200)).body.data as Array<Record<string, any>>;
    const mine = (list: Array<Record<string, any>>) => list.filter((item) => item.provenance.sourceType === 'LifeStageEntry');
    expect(mine(await items('/health/timeline'))).toEqual([]);

    const first = (await confirm(her, { stage: 'PREGNANT', day: '2026-01-10', supportingRecord: { kind: 'PREGNANCY', id: pregnancy.id } }).expect(201)).body;
    const second = (await confirm(her, { stage: 'PREGNANCY_ENDED', day: '2026-02-01', supportingRecord: { kind: 'PREGNANCY', id: pregnancy.id } }).expect(201)).body;
    const undated = (await confirm(her, { stage: 'TRACKING' }).expect(201)).body;

    const dated = mine(await items('/health/timeline'));
    expect(dated.map((item) => item.id).sort((a, b) => a.localeCompare(b))).toEqual([`MILESTONE:${first.id}`, `MILESTONE:${second.id}`].sort((a, b) => a.localeCompare(b)));
    const pregnant = dated.find((item) => item.id === `MILESTONE:${first.id}`)!;
    expect(pregnant).toMatchObject({ type: 'MILESTONE', title: 'Stage changed to pregnant', datePrecision: 'DAY', dateBasis: 'STARTED_AT', summary: null });
    expect(pregnant.date).toMatchObject({ precision: 'DAY' });
    expect(pregnant.provenance).toMatchObject({ sourceType: 'LifeStageEntry', sourceId: first.id, source: 'USER_ENTERED', informationClass: 'USER_REPORTED' });
    expect(pregnant.history).toEqual({ recordType: 'life-stage', recordId: first.id });
    expect(pregnant.revision).toMatchObject({ edited: false, corrected: false });
    // a stage with no day is undated; the day she confirmed it is never shown as the day it began
    const noDay = mine(await items('/health/timeline/undated'));
    expect(noDay.map((item) => item.id)).toEqual([`MILESTONE:${undated.id}`]);
    expect(noDay[0]).toMatchObject({ title: 'Stage changed to tracking my cycle', datePrecision: 'UNKNOWN', date: { precision: 'UNKNOWN', value: null } });

    // the milestone for "pregnancy ended" says that and nothing else: no outcome, no reason, nothing from the record she pointed to
    const text = JSON.stringify(dated.find((item) => item.id === `MILESTONE:${second.id}`)).toLowerCase();
    expect(text).toContain('stage changed to pregnancy ended');
    for (const word of ['miscarriage', 'loss', 'lost', 'outcome', 'stated', 'failed', 'stillbirth', 'terminat', pregnancy.id]) expect(text).not.toContain(word.toLowerCase());

    // a correction shows on the milestone, with the history one step away; deleting the entry takes the milestone with it
    await correct(her, first.id, { day: '2026-01-12', expectedRevision: 1, revisionReason: 'USER_CORRECTION' }).expect(200);
    const fixed = mine(await items('/health/timeline')).find((item) => item.id === `MILESTONE:${first.id}`)!;
    expect(fixed.date).toMatchObject({ precision: 'DAY' });
    expect(JSON.stringify(fixed.date)).toContain('2026-01-12');
    expect(fixed.revision).toMatchObject({ edited: true, corrected: true });
    await http().delete(`${BASE}/entries/${first.id}`).set(her.auth).expect(200);
    expect(mine(await items('/health/timeline')).map((item) => item.id)).toEqual([`MILESTONE:${second.id}`]);

    // hers alone
    expect(JSON.stringify((await http().get('/health/timeline').query({ limit: 100 }).set(other.auth).expect(200)).body)).not.toContain('LifeStageEntry');

    // every stage reads from the one catalogue
    const every = await account();
    for (const [index, stage] of LIFE_STAGES.entries()) await confirm(every, { stage, day: `2026-03-${String(index + 1).padStart(2, '0')}` }).expect(201);
    const titles = (await http().get('/health/timeline').query({ types: 'MILESTONE', limit: 100 }).set(every.auth).expect(200)).body.data.map((item: { title: string }) => item.title).sort();
    expect(titles).toEqual(LIFE_STAGES.map((stage) => `Stage changed to ${LIFE_STAGE_CATALOGUE[stage].milestoneLabel}`).sort());
  });

  it('is hers alone, refuses an inactive account, and writes nothing about her health into the audit (AC12)', async () => {
    const her = await account();
    const other = await account();
    const entry = (await confirm(her, { stage: 'PREGNANT', day: '2026-02-02' }).expect(201)).body;
    // no route names another account; another woman's entry answers as a missing one
    await correct(other, entry.id, { day: '2026-02-03', expectedRevision: 1 }).expect(404);
    await http().get(`${BASE}/entries/${entry.id}/revisions`).set(other.auth).expect(404);
    await http().get(`/health/records/life-stage/${entry.id}/revisions`).set(other.auth).expect(404);
    expect((await read(other)).history).toEqual([]);
    for (const verb of ['get', 'post'] as const) await http()[verb](verb === 'get' ? BASE : `${BASE}/transitions`).send({ stage: 'TRACKING' }).expect(401);
    // the audit says that she confirmed and corrected, never what
    await correct(her, entry.id, { day: '2026-02-04', expectedRevision: 1 }).expect(200);
    const events = await prisma.auditEvent.findMany({ where: { subjectId: her.id, resourceType: 'LIFE_STAGE_ENTRY' } });
    expect(events.map((event) => (event.metadata as { operation: string }).operation).sort()).toEqual(['life_stage_confirmed', 'life_stage_entry_corrected']);
    const text = JSON.stringify(events);
    for (const word of [...LIFE_STAGES, '2026-02', 'pregnan']) expect(text.toLowerCase()).not.toContain(word.toLowerCase());
    // an account that is not active cannot change it, and nothing is written
    const closed = await account();
    await confirm(closed, { stage: 'TRACKING' }).expect(201);
    await prisma.user.update({ where: { id: closed.id }, data: { status: 'DEACTIVATED' } });
    const res = await confirm(closed, { stage: 'PREGNANT' });
    expect([401, 403]).toContain(res.status);
    expect(await prisma.lifeStageEntry.count({ where: { userId: closed.id } })).toBe(1);
    // the service itself refuses too, not only the sign-in guard in front of it
    const service = app.get(LifeStageService);
    await expect(service.confirm(closed.id, { stage: 'PREGNANT' })).rejects.toThrow('not active');
    await expect(service.correct(closed.id, (await rowsOf(closed))[0].id, { day: '2026-01-01', expectedRevision: 1 })).rejects.toThrow('not active');
    await expect(service.remove(closed.id, (await rowsOf(closed))[0].id)).rejects.toThrow('not active');
    expect(await prisma.lifeStageEntry.count({ where: { userId: closed.id } })).toBe(1);
    await prisma.user.update({ where: { id: closed.id }, data: { status: 'ACTIVE' } });
    // deleting her account removes her stages with her
    await prisma.user.delete({ where: { id: closed.id } });
    expect(await prisma.lifeStageEntry.count({ where: { userId: closed.id } })).toBe(0);
  });
});
