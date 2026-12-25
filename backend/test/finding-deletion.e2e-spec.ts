import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplication } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import { FindingDeletionService } from '../src/modules/data-rights/deletion/finding-deletion.service.js';
import { ExportBuilderService } from '../src/modules/data-rights/export/export-builder.service.js';
import { DataRightsOperatorService } from '../src/modules/data-rights/retention/operator.service.js';
import { AccessControlService } from '../src/modules/access-control/access-control.service.js';
import type { AnalysisRunInput, AnalysisRunOutput } from '../src/modules/findings/analysis-definition.js';
import { computeInputHash } from '../src/modules/findings/input-hash.js';
import { AnalysisRegistry } from '../src/modules/findings/analysis-registry.js';
import { AnalysisRecalculationProcessor } from '../src/modules/findings/analysis-recalculation.processor.js';
import { AnalysisRequestService } from '../src/modules/findings/analysis-request.service.js';
import { FindingWriter } from '../src/modules/findings/finding-writer.service.js';
import { ANALYSIS_RECALCULATION_QUEUE, ANALYSIS_REQUEST_JOB } from '../src/modules/findings/findings.constants.js';
import { FindingsDataRightsService } from '../src/modules/findings/findings-data-rights.service.js';
import { RecalculationPublisher } from '../src/modules/findings/recalculation.publisher.js';
import { RecalculationService } from '../src/modules/findings/recalculation.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { OutboxRelayService } from '../src/modules/outbox/outbox-relay.service.js';
import { getPrivateStorageRoot } from '../src/modules/private-storage/private-storage.constants.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { computingNow } from './helpers/computing-now.js';
import { createTestApp } from './helpers/create-test-app.js';
import { enrolMfa } from './helpers/mfa-flow.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/** M11.4 stage B2, against Amendment 1 (DEL1 to DEL8) and Amendment 2 (DEL9 to DEL15). Synthetic data only. */
describe('Deleting a summary and its history (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let compute: ReturnType<typeof computingNow>;
  let staff: TestStaff;
  const users: string[] = [];
  const policies: string[] = [];
  const holds: string[] = [];
  const http = () => request(app.getHttpServer());
  const PCOS = { findingType: 'pcos-monthly-summary' };
  const NEXT = { findingType: 'next-period' };

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const token = (await login(app, created)).accessToken;
    return { ...created, id: created.userId, token, auth: { Authorization: `Bearer ${token}` } };
  };
  type Her = Awaited<ReturnType<typeof account>>;
  const patient = WORKFLOW_PROVENANCE.patientStructuredEntry;
  const cycle = (her: Her, start: string) => prisma.cycleRecord.create({ data: { userId: her.id, periodStart: new Date(start), ...patient } });
  const written = async (her: Her, key = 'pcos-monthly', slot = PCOS) => {
    const outcome = await compute.compute(her.id, key, slot);
    if (outcome.status !== 'WRITTEN') throw new Error(`not written: ${outcome.status}`);
    return outcome.findingId;
  };
  const withHistory = async (her: Her, versions = 3) => {
    await cycle(her, '2026-01-01');
    const ids = [await written(her)];
    for (let index = 1; index < versions; index += 1) {
      await cycle(her, `2026-0${index + 1}-03`);
      ids.push(await written(her));
    }
    return ids;
  };
  /** She corrects a period, which marks what was made from it stale (the worker is paused). */
  const correct = async (her: Her) => {
    const latest = await prisma.cycleRecord.findFirstOrThrow({ where: { userId: her.id }, orderBy: { periodStart: 'desc' } });
    const moved = new Date(latest.periodStart.getTime() + 86_400_000).toISOString().slice(0, 10);
    await http().patch(`/health/cycles/${latest.id}`).set(her.auth).send({ periodStart: moved, expectedRevision: latest.revision }).expect(200);
  };
  /** Eight periods and a permission: what the next-period summary needs. */
  const predictable = async (her: Her) => {
    const policy = await prisma.consentPolicy.create({ data: { type: 'AI_PROCESSING', purposeKey: 'CYCLE_PREDICTION', version: `e2e-${randomUUID()}`, title: 'Synthetic', summary: 'Test only.', policyText: 'Test only.', status: 'ACTIVE', effectiveAt: new Date(Date.now() - 1000) } });
    policies.push(policy.id);
    await http().post('/consent/grant').set(her.auth).send({ policyId: policy.id, accepted: true }).expect(201);
    for (let index = 8; index >= 1; index -= 1) await cycle(her, new Date(Date.now() - index * 28 * 86_400_000).toISOString().slice(0, 10));
  };
  const remove = (her: Her, id: string, body: Record<string, unknown> = {}) =>
    http().delete(`/health/findings/${id}`).set(her.auth).send({ confirm: 'DELETE', password: her.password, ...body });
  const removeDirectly = (her: Her, id: string) => app.get(FindingDeletionService).remove(her.id, id, 'DELETE');
  const rowsOf = async (her: Her) => {
    const where = { userId: her.id };
    const [findings, inputs, sets, evidence, pins, predictions] = await Promise.all([
      prisma.finding.findMany({ where, select: { id: true }, orderBy: { id: 'asc' } }),
      prisma.findingInput.count({ where }),
      prisma.findingEvidenceSet.count({ where }),
      prisma.findingEvidence.count({ where }),
      prisma.findingRulePin.count({ where: { finding: where } }),
      prisma.cyclePrediction.count({ where }),
    ]);
    return { findings: findings.map((row) => row.id), inputs, sets, evidence, pins, predictions };
  };
  const NOTHING = { findings: [], inputs: 0, sets: 0, evidence: 0, pins: 0, predictions: 0 };
  const place = async (her: Her) => {
    const hold = await app.get(DataRightsOperatorService).place(staff.staffId, her.id, 'Synthetic legal hold reason');
    holds.push(hold.id);
    return hold;
  };

  type Stub = Record<string, (...args: unknown[]) => unknown>;
  /** Stops the next calculation after it has read everything and before it writes. */
  const holdAt = <T extends object, K extends keyof T>(target: T, method: K) => {
    const original = (target[method] as (...args: unknown[]) => Promise<unknown>).bind(target);
    let reached!: () => void;
    let release!: () => void;
    const there = new Promise<void>((resolve) => (reached = resolve));
    const gate = new Promise<void>((resolve) => (release = resolve));
    const spy = vi.spyOn(target as unknown as Stub, method as string).mockImplementationOnce((async (...args: unknown[]) => {
      reached();
      await gate;
      return original(...args);
    }) as never);
    return { there, release, restore: () => spy.mockRestore() };
  };

  /** The same, stopping after the step has happened and before its caller goes on. */
  const holdAfter = <T extends object, K extends keyof T>(target: T, method: K) => {
    const original = (target[method] as (...args: unknown[]) => Promise<unknown>).bind(target);
    let reached!: () => void;
    let release!: () => void;
    const there = new Promise<void>((resolve) => (reached = resolve));
    const gate = new Promise<void>((resolve) => (release = resolve));
    const spy = vi.spyOn(target as unknown as Stub, method as string).mockImplementationOnce((async (...args: unknown[]) => {
      const result = await original(...args);
      reached();
      await gate;
      return result;
    }) as never);
    return { there, release, restore: () => spy.mockRestore() };
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    compute = computingNow(app);
    // so that the only calculations here are the ones each test starts
    await app.get(AnalysisRecalculationProcessor).worker.pause();
    staff = await createStaff(app, prisma, [StaffRole.ADMIN], 'del-admin');
  }, 180_000);

  afterAll(async () => {
    void app.get(AnalysisRecalculationProcessor).worker.resume();
    await prisma.legalHold.deleteMany({ where: { id: { in: holds } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.consentPolicy.deleteMany({ where: { id: { in: policies } } });
    await removeTestStaff(prisma);
    await app.close();
  });

  it('removes every version and everything hanging on them, and nothing else (DEL1, DEL2, DEL7, DEL8, DEL14)', async () => {
    const her = await account();
    const other = await account();
    const ids = await withHistory(her);
    await withHistory(other, 1);
    const kept = await written(her, 'thyroid-monthly', { findingType: 'thyroid-monthly-summary' });
    await prisma.outboxEvent.create({ data: { type: 'finding.stale', dedupeKey: `test-${ids[1]}`, payload: { findingId: ids[1] }, status: 'PENDING' } });
    const queue = app.get<Queue>(getQueueToken(ANALYSIS_RECALCULATION_QUEUE));
    await queue.add('recalculate', { findingId: ids[0] }, { jobId: `test-${ids[0]}`, delay: 600_000 });
    const records = () => Promise.all([prisma.cycleRecord.findMany({ where: { userId: her.id }, orderBy: { id: 'asc' } }), prisma.recordRevision.findMany({ where: { userId: her.id }, orderBy: { id: 'asc' } })]);
    const before = await records();
    const theirs = await rowsOf(other);

    // by a superseded version's identifier
    const answer = (await remove(her, ids[0]).expect(200)).body;
    expect(answer).toMatchObject({ versionsDeleted: 3, exportsCancelled: 0 });
    expect((await rowsOf(her)).findings).toEqual([kept]);
    for (const model of [prisma.findingInput, prisma.findingEvidence, prisma.findingEvidenceSet, prisma.findingRulePin] as Array<{ count: (args: object) => Promise<number> }>) {
      expect(await model.count({ where: { findingId: { in: ids } } })).toBe(0);
    }
    expect(await prisma.outboxEvent.count({ where: { dedupeKey: `test-${ids[1]}` } })).toBe(0);
    expect(await queue.getJob(`test-${ids[0]}`)).toBeUndefined();
    expect(await records()).toEqual(before);
    expect(await rowsOf(other)).toEqual(theirs);
    await http().get(`/health/findings/${ids[2]}`).set(her.auth).expect(404);

    const audit = await prisma.auditEvent.findFirstOrThrow({ where: { subjectId: her.id, resourceType: 'FINDING', action: 'DELETE' } });
    expect(audit.metadata).toEqual({ operation: 'finding_history_deleted', versions: 3, exportsCancelled: 0 });
    expect(JSON.stringify(audit)).not.toContain(ids[0]);
    expect(JSON.stringify(audit)).not.toContain('pcos');

    const fresh = await written(her);
    const evidence = (await http().get(`/health/findings/${fresh}/evidence`).set(her.auth).expect(200)).body;
    const now = new Set((await prisma.cycleRecord.findMany({ where: { userId: her.id } })).map((row) => row.id));
    const named = evidence.supportingRecords.records.filter((record: { table?: string; recordTable?: string }) => (record.recordTable ?? record.table) === 'CycleRecord');
    expect(named.length).toBeGreaterThan(0);
    for (const record of named) expect(now.has(record.recordId ?? record.id)).toBe(true);
    expect((await prisma.finding.findMany({ where: { userId: her.id, analysisKey: 'pcos-monthly' } })).map((row) => [row.id, row.status])).toEqual([[fresh, 'CURRENT']]);
  }, 60_000);

  it('is hers alone, and needs the word and her password (DEL3, DEL7, DEL10)', async () => {
    const her = await account();
    const other = await account();
    const [id] = await withHistory(her, 1);
    const before = await rowsOf(her);
    const now = new Date();
    await prisma.sharePermission.create({ data: { ownerId: her.id, recipientId: other.id, scopes: ['INTELLIGENCE_INSIGHTS', 'REPRODUCTIVE_HEALTH', 'SYMPTOMS'], purposeKey: 'CLINICAL_CARE', purposeDescription: 'Synthetic', status: 'ACTIVE', grantedAt: now, acceptedAt: now } });
    // the same words as for one that does not exist; only the request's own number differs
    const said = async (target: string) => {
      const { error, message } = (await remove(other, target).expect(404)).body;
      return { error, message };
    };
    expect(await said(id)).toEqual(await said('missing'));
    await http().delete(`/health/findings/${id}`).send({ confirm: 'DELETE' }).expect(401);
    await http().delete(`/health/findings/${id}`).set(staffBearer(staff.token)).send({ confirm: 'DELETE' }).expect(401);

    await remove(her, id, { confirm: undefined }).expect(400);
    await remove(her, id, { confirm: 'delete' }).expect(400);
    for (const password of [undefined, 'wrong-password-123']) {
      expect((await remove(her, id, { password }).expect(401)).body.error).toBe('PASSWORD_INVALID');
    }
    expect(await rowsOf(her)).toEqual(before);
    const audits = JSON.stringify(await prisma.auditEvent.findMany({ where: { subjectId: { in: [her.id, other.id] } } }));
    expect(audits).toContain('identity_not_confirmed');
    expect(audits).not.toContain('wrong-password');
    expect(audits).not.toContain(her.password);
  }, 60_000);

  it('with a second factor, needs a recent check instead of the password (DEL10)', async () => {
    const her = await account();
    const [id] = await withHistory(her, 1);
    await enrolMfa(app, prisma, her, her.token);
    await prisma.authSession.updateMany({ where: { userId: her.id }, data: { mfaVerifiedAt: new Date(Date.now() - 60 * 60_000) } });
    expect((await remove(her, id).expect(403)).body.error).toBe('MFA_STEP_UP_REQUIRED');
    await prisma.authSession.updateMany({ where: { userId: her.id }, data: { mfaVerifiedAt: new Date() } });
    await remove(her, id, { password: undefined }).expect(200);
  }, 60_000);

  it('is refused during a legal hold, and a hold placed at the same moment never leaves a part (DEL4)', async () => {
    const her = await account();
    const ids = await withHistory(her, 2);
    const before = await rowsOf(her);
    const exported = await prisma.exportRequest.create({ data: { userId: her.id, requestedById: her.id, scope: 'ALL', status: 'RUNNING' } });
    const hold = await place(her);
    expect((await remove(her, ids[0]).expect(409)).body.error).toBe('LEGAL_HOLD');
    expect(await rowsOf(her)).toEqual(before);
    expect((await prisma.exportRequest.findUniqueOrThrow({ where: { id: exported.id } })).status).toBe('RUNNING');
    await app.get(DataRightsOperatorService).release(staff.staffId, hold.id, 'Synthetic release reason');
    await remove(her, ids[0]).expect(200);
    expect(await rowsOf(her)).toEqual(NOTHING);

    // a hold placed while a deletion is half way waits for it to finish
    const second = await account();
    const [id] = await withHistory(second, 1);
    const half = holdAt(app.get(FindingsDataRightsService), 'eraseSummary');
    const deletion = removeDirectly(second, id);
    await half.there;
    let placed = false;
    const holding = place(second).then(() => (placed = true));
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(placed).toBe(false);
    half.release();
    await deletion;
    await holding;
    half.restore();
    expect(await rowsOf(second)).toEqual(NOTHING);
  }, 60_000);

  it('cancels every server-held copy that holds what was deleted, and no other (DEL5, DEL9)', async () => {
    const her = await account();
    await predictable(her);
    const id = await written(her, 'cycle-prediction', NEXT);
    const ready = async (body: Record<string, unknown>) => {
      const created = (await http().post('/data-rights/exports').set(her.auth).send({ password: her.password, ...body }).expect(202)).body;
      for (let i = 0; i < 300; i += 1) {
        const row = await prisma.exportRequest.findUniqueOrThrow({ where: { id: created.id } });
        if (row.status === 'READY') return row;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw new Error('the export did not finish');
    };
    const everything = await ready({ scope: 'ALL' });
    const timeline = await ready({ scope: 'TIMELINE', filters: { includePredictions: true } });
    const plain = await ready({ scope: 'TIMELINE' });
    const medicines = await ready({ scope: 'MEDICATIONS' });
    const building = await prisma.exportRequest.create({ data: { userId: her.id, requestedById: her.id, scope: 'ALL', status: 'RUNNING' } });
    const file = (key: string) => join(getPrivateStorageRoot(), key);
    for (const row of [everything, timeline]) expect(existsSync(file(row.artefactKey!))).toBe(true);

    expect((await remove(her, id).expect(200)).body.exportsCancelled).toBe(3);
    const status = async (exportId: string) => (await prisma.exportRequest.findUniqueOrThrow({ where: { id: exportId } })).status;
    expect(await Promise.all([everything, timeline, building, plain, medicines].map((row) => status(row.id)))).toEqual(['CANCELLED', 'CANCELLED', 'CANCELLED', 'READY', 'READY']);
    for (const row of [everything, timeline]) {
      await http().post(`/data-rights/exports/${row.id}/download`).set(her.auth).send({ password: her.password }).expect(409);
    }
    for (let i = 0; i < 100 && [everything, timeline].some((row) => existsSync(file(row.artefactKey!))); i += 1) {
      await app.get(OutboxRelayService).runOnce();
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    for (const row of [everything, timeline]) expect(existsSync(file(row.artefactKey!))).toBe(false);
    for (const row of [plain, medicines]) expect(existsSync(file(row.artefactKey!))).toBe(true);
    for (const row of [plain, medicines]) await http().delete(`/data-rights/exports/${row.id}`).set(her.auth).expect(200);
  }, 90_000);

  it('makes a copy that starts while a deletion is half way wait for it (DEL5)', async () => {
    const her = await account();
    const [id] = await withHistory(her, 1);
    const waiting = await prisma.exportRequest.create({ data: { userId: her.id, requestedById: her.id, scope: 'ALL' } });
    const half = holdAt(app.get(FindingsDataRightsService), 'eraseSummary');
    const deletion = removeDirectly(her, id);
    await half.there;
    const building = app.get(ExportBuilderService).build(waiting.id);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect((await prisma.exportRequest.findUniqueOrThrow({ where: { id: waiting.id } })).status).toBe('REQUESTED');
    half.release();
    await deletion;
    half.restore();
    expect(await building).toBe('READY');
    await http().delete(`/data-rights/exports/${waiting.id}`).set(her.auth).expect(200);
  }, 60_000);

  it('keeps timeline copies when the summary made no prediction, and a copy not yet started (DEL5)', async () => {
    const her = await account();
    const [id] = await withHistory(her, 1);
    const timeline = await prisma.exportRequest.create({ data: { userId: her.id, requestedById: her.id, scope: 'TIMELINE', status: 'RUNNING', filters: { includePredictions: true } } });
    await remove(her, id).expect(200);
    expect((await prisma.exportRequest.findUniqueOrThrow({ where: { id: timeline.id } })).status).toBe('RUNNING');
    // one that has not started is built afterwards, so it holds nothing deleted
    await prisma.exportRequest.update({ where: { id: timeline.id }, data: { status: 'CANCELLED' } });
    const waiting = await prisma.exportRequest.create({ data: { userId: her.id, requestedById: her.id, scope: 'ALL', status: 'REQUESTED' } });
    const [next] = await withHistory(her, 1);
    await remove(her, next).expect(200);
    expect((await prisma.exportRequest.findUniqueOrThrow({ where: { id: waiting.id } })).status).toBe('REQUESTED');
  });

  it('removes her unlinked next-period predictions with that summary, and no others (DEL11)', async () => {
    const her = await account();
    const other = await account();
    await predictable(her);
    const old = (userId: string, type: 'NEXT_PERIOD' | 'OVULATION') => prisma.cyclePrediction.create({ data: { userId, type, predictedDate: new Date('2026-03-01'), ...WORKFLOW_PROVENANCE.systemCalculation } });
    const [mine, ovulation, theirs] = await Promise.all([old(her.id, 'NEXT_PERIOD'), old(her.id, 'OVULATION'), old(other.id, 'NEXT_PERIOD')]);
    const left = async () => (await prisma.cyclePrediction.findMany({ where: { id: { in: [mine.id, ovulation.id, theirs.id] } } })).map((row) => row.id).sort();
    await remove(her, await written(her)).expect(200);
    expect(await left()).toEqual([mine.id, ovulation.id, theirs.id].sort());
    await remove(her, await written(her, 'cycle-prediction', NEXT)).expect(200);
    expect(await left()).toEqual([ovulation.id, theirs.id].sort());
  }, 60_000);

  describe('calculations already started', () => {
    it.each([
      ['a backend analysis', 'pcos-monthly', PCOS],
      ['a service analysis', 'cycle-prediction', NEXT],
    ])('writes nothing when %s has read its inputs before the deletion (DEL12)', async (_name, key, slot) => {
      const her = await account();
      await predictable(her);
      const id = await written(her, key, slot);
      const held = holdAt(app.get(FindingWriter), 'write');
      const running = compute.compute(her.id, key, slot);
      await held.there;
      await removeDirectly(her, id);
      held.release();
      await expect(running).resolves.toEqual({ status: 'INVALIDATED', reason: 'DELETED_SINCE_STARTED' });
      held.restore();
      expect(await rowsOf(her)).toEqual(NOTHING);
      // one started afterwards may, and from what is there now (DEL14)
      await written(her, key, slot);
      expect((await rowsOf(her)).findings).toHaveLength(1);
    }, 60_000);

    it('runs nothing for a request recorded before the deletion (DEL13)', async () => {
      const her = await account();
      const [id] = await withHistory(her, 1);
      const requests = app.get(AnalysisRequestService);
      await removeDirectly(her, id);
      const job = (data: Record<string, unknown>) => ({ name: ANALYSIS_REQUEST_JOB, data }) as unknown as Job;
      const processor = app.get(AnalysisRecalculationProcessor);
      expect(await processor.process(job({ userId: her.id, analysisKey: 'pcos-monthly' }))).toEqual({ status: 'INVALIDATED' });
      expect(await requests.run(her.id, 'pcos-monthly', 0)).toEqual({ status: 'INVALIDATED', reason: 'DELETED_SINCE_STARTED' });
      expect(await rowsOf(her)).toEqual(NOTHING);
      // one recorded after it does
      expect(await processor.process(job({ userId: her.id, analysisKey: 'pcos-monthly', generation: '1' }))).toEqual({ status: 'COMPUTED' });
    });

    it('records the number with a queued request and passes it on (DEL13)', async () => {
      const her = await account();
      await predictable(her);
      await removeDirectly(her, await written(her, 'cycle-prediction', NEXT));
      await http().post('/health/cycle-predictions/refresh').set(her.auth).expect((response) => expect(response.status).toBeLessThan(300));
      const event = await prisma.outboxEvent.findFirstOrThrow({ where: { type: 'analysis.requested', dedupeKey: { startsWith: `${her.id}-cycle-prediction-`, endsWith: '-1' } } });
      expect(event.payload).toMatchObject({ generation: '1' });
        const publisher = app.get(RecalculationPublisher);
      const added = vi.spyOn((publisher as unknown as { queue: Queue }).queue, 'add').mockResolvedValue(undefined as never);
      await publisher.publishRequest({ id: 'test', type: event.type, dedupeKey: event.dedupeKey, payload: event.payload as Record<string, string>, correlationId: event.correlationId, attempts: event.attempts });
      expect(added.mock.calls[0][1]).toEqual({ userId: her.id, analysisKey: 'cycle-prediction', generation: '1' });
      added.mockRestore();
    }, 60_000);

    it.each(['the recalculation itself', 'her request'])('writes nothing when %s read its stale finding before the deletion (DEL13)', async (path) => {
      const her = await account();
      const [id] = await withHistory(her, 1);
      await correct(her);
      expect((await prisma.finding.findUniqueOrThrow({ where: { id } })).status).toBe('STALE');
      const held = holdAt(app.get(FindingWriter), 'write');
      const running = path === 'her request' ? app.get(AnalysisRequestService).run(her.id, 'pcos-monthly') : app.get(RecalculationService).recalculate(id);
      await held.there;
      await removeDirectly(her, id);
      held.release();
      await expect(running).resolves.toEqual({ status: 'INVALIDATED', reason: 'DELETED_SINCE_STARTED' });
      held.restore();
      expect(await rowsOf(her)).toEqual(NOTHING);
    });

    /** A test analysis with two summaries under one name, so that deleting one can happen while the other is calculated. */
    const twoSummaries = () => {
      const key = `synthetic-two-${randomUUID().slice(0, 8)}`;
      const run = (input: AnalysisRunInput): AnalysisRunOutput => ({
        outcome: 'RESULT', result: { count: input.tables[0].rows.length }, dataQuality: {}, missingInformation: [], limitations: ['Synthetic analysis'], uncertainty: { level: 'LOW' },
      });
      const input: AnalysisRunInput = { evaluationDate: '2026-01-01', findingType: 'first', subjectKey: '', rules: [], records: [], tables: [{ table: 'HealthEvent', fingerprint: 'a'.repeat(32), rows: [] }] };
      app.get(AnalysisRegistry).register({
        key, version: 1, contentClass: 'VALIDATED_CALCULATION', findingTypes: ['first', 'second'], purpose: 'CYCLE_PREDICTION', scopes: ['INTELLIGENCE_INSIGHTS'], rules: [],
        collect: async (context) => {
          await context.readTable('HealthEvent');
        },
        run,
        golden: [{ name: 'none', input, expected: run(input), expectedInputHash: computeInputHash({ key, version: 1 }, input) }],
      });
      return key;
    };

    it.each(['has no summary yet', 'has a stale one'])('takes the number when her request starts, before reading anything, where the first type %s (DEL13)', async (state) => {
      const key = twoSummaries();
      const allowed = vi.spyOn(app.get(AccessControlService), 'authorize').mockResolvedValue({ authorized: true, reason: 'RESOURCE_OWNER' });
      const her = await account();
      const event = () => prisma.healthEvent.create({ data: { userId: her.id, type: 'OTHER', title: 'Synthetic', occurredAt: new Date(), source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' } });
      await event();
      const second = await written(her, key, { findingType: 'second' });
      if (state === 'has a stale one') {
        await written(her, key, { findingType: 'first' });
        await event();
        // a new record marks them stale
        expect(await prisma.finding.count({ where: { userId: her.id, analysisKey: key, status: 'STALE' } })).toBe(2);
      }
      const held = holdAfter(prisma.finding, 'findFirst');
      const running = app.get(AnalysisRequestService).run(her.id, key);
      await held.there;
      await removeDirectly(her, second);
      held.release();
      await expect(running).resolves.toEqual({ status: 'INVALIDATED', reason: 'DELETED_SINCE_STARTED' });
      held.restore();
      // nothing new was written; the first type keeps only what it had
      expect((await rowsOf(her)).findings).toHaveLength(state === 'has a stale one' ? 1 : 0);
      // asked again, it is calculated
      expect((await app.get(AnalysisRequestService).run(her.id, key)).status).toBe('COMPUTED');
      allowed.mockRestore();
    });

    it('takes the number before it looks at the stale finding again (DEL13)', async () => {
      const her = await account();
      const [id] = await withHistory(her, 1);
      await correct(her);
      const held = holdAfter(prisma.finding, 'count');
      const running = app.get(RecalculationService).recalculate(id);
      await held.there;
      await removeDirectly(her, id);
      held.release();
      await expect(running).resolves.toEqual({ status: 'INVALIDATED', reason: 'DELETED_SINCE_STARTED' });
      held.restore();
      expect(await rowsOf(her)).toEqual(NOTHING);
    });

    it('leaves no earlier version and no part of one under repeated concurrency (DEL6, DEL15)', async () => {
      const her = await account();
      await cycle(her, '2026-01-01');
      for (let round = 0; round < 12; round += 1) {
        const old = [await written(her)];
        await cycle(her, `2026-02-${String(round + 1).padStart(2, '0')}`);
        old.push(await written(her));
        const calculation = compute.compute(her.id, 'pcos-monthly', PCOS);
        const deletion = new Promise((resolve) => setTimeout(resolve, round * 3)).then(() => removeDirectly(her, old[0]));
        const [outcome] = await Promise.all([calculation, deletion]);
        const rows = await rowsOf(her);
        expect(rows.findings.filter((row) => old.includes(row))).toEqual([]);
        expect(rows.findings.length).toBeLessThanOrEqual(1);
        expect(rows.sets).toBe(rows.findings.length);
        expect(['WRITTEN', 'INVALIDATED']).toContain(outcome.status);
        if (rows.findings.length) await removeDirectly(her, rows.findings[0]);
      }
    }, 90_000);
  });
});
