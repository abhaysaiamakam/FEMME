import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/client.js';
import { AccessControlService } from '../src/modules/access-control/access-control.service.js';
import type { AnalysisDefinition, AnalysisRunInput, AnalysisRunOutput } from '../src/modules/findings/analysis-definition.js';
import { AnalysisRegistry } from '../src/modules/findings/analysis-registry.js';
import { FindingsDataRightsService } from '../src/modules/findings/findings-data-rights.service.js';
import { FindingsReadService } from '../src/modules/findings/findings-read.service.js';
import { IntelligenceMetrics } from '../src/modules/findings/intelligence-metrics.service.js';
import { computeInputHash } from '../src/modules/findings/input-hash.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';
import { computingNow } from './helpers/computing-now.js';

/**
 * M7.1 stage C (plan §4, D10, D12, D13): her read-only findings API, the export and deletion hooks, and the
 * staff aggregate monitoring route. Synthetic analyses only; the production registry is empty.
 */
describe('Findings API, data rights and monitoring (e2e, M7.1)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let registry: AnalysisRegistry;
  let compute: ReturnType<typeof computingNow>;
  let rights: FindingsDataRightsService;
  let reads: FindingsReadService;
  let metrics: IntelligenceMetrics;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const staff = new Map<string, TestStaff>();
  const as = (name: string) => staffBearer((staff.get(name) as TestStaff).token);

  const newAccount = async () => {
    const account = await createVerifiedAccount(app, prisma);
    users.push(account.userId);
    const session = await login(app, account);
    return { userId: account.userId, token: session.accessToken };
  };
  const newEvent = (userId: string, title = 'Synthetic event') =>
    prisma.healthEvent.create({ data: { userId, type: 'OTHER', title, occurredAt: new Date(), source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' } });
  const correct = (userId: string, id: string, title: string) =>
    prisma.$transaction(async (tx) => {
      const context = JSON.stringify({ actorKind: 'PATIENT', actorId: userId, workflow: 'PATIENT_API', reasonCode: 'USER_EDIT', note: null });
      await tx.$executeRaw`SELECT set_config('femme.revision_context', ${context}, true)`;
      return tx.healthEvent.update({ where: { id }, data: { title } });
    });

  let counter = 0;
  const analysis = (version = 1, key = `synthetic-api-${++counter}-${randomUUID().slice(0, 8)}`): AnalysisDefinition => {
    const run = (input: AnalysisRunInput): AnalysisRunOutput => ({
      outcome: 'RESULT', result: { count: input.tables.flatMap((t) => t.rows).length }, dataQuality: {}, missingInformation: [], limitations: ['Synthetic analysis'], uncertainty: { level: 'LOW' },
    });
    const golden: AnalysisRunInput = { evaluationDate: '2026-01-01', findingType: 'event-count', subjectKey: '', rules: [], records: [], tables: [{ table: 'HealthEvent', fingerprint: 'a'.repeat(32), rows: [{ t: 1 }] }] };
    const definition: AnalysisDefinition = {
      key, version, contentClass: 'ANALYTICAL_OBSERVATION', findingTypes: ['event-count'], purpose: 'CYCLE_PREDICTION', scopes: ['INTELLIGENCE_INSIGHTS'], rules: [],
      collect: async (context) => { await context.readTable('HealthEvent'); },
      run,
      golden: [{ name: 'one', input: golden, expected: run(golden), expectedInputHash: computeInputHash({ key, version }, golden) }],
    };
    registry.register(definition);
    return definition;
  };
  /** Computing needs the analysis's own consent purpose; her own reads need none. */
  const allowCompute = () => {
    const access = app.get(AccessControlService);
    const original = access.authorize.bind(access);
    return vi.spyOn(access, 'authorize').mockImplementation((tx, req) =>
      req.purpose === 'CYCLE_PREDICTION' ? Promise.resolve({ authorized: true, reason: 'RESOURCE_OWNER' }) : original(tx, req),
    );
  };
  const makeFinding = async (userId: string, definition: AnalysisDefinition, subjectKey = '') =>
    ((await compute.compute(userId, definition.key, { findingType: 'event-count', subjectKey })) as { findingId: string }).findingId;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    registry = app.get(AnalysisRegistry);
    compute = computingNow(app);
    rights = app.get(FindingsDataRightsService);
    reads = app.get(FindingsReadService);
    metrics = app.get(IntelligenceMetrics);
    staff.set('admin', await createStaff(app, prisma, [StaffRole.ADMIN], 'intel-admin'));
    staff.set('security', await createStaff(app, prisma, [StaffRole.SECURITY], 'intel-security'));
    staff.set('support', await createStaff(app, prisma, [StaffRole.SUPPORT], 'intel-support'));
    staff.set('reviewer', await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'intel-reviewer'));
    staff.set('none', await createStaff(app, prisma, [], 'intel-none'));
  }, 120_000);

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await removeTestStaff(prisma);
    await app.close();
  });

  describe('her read-only API', () => {
    it('requires a signed-in account', async () => {
      await http().get('/health/findings').expect(401);
      await http().get('/health/findings/abc').expect(401);
      await http().get('/health/findings/abc/history').expect(401);
    });

    it('lists, shows and traces her own findings, with the stale state and every limit visible', async () => {
      const her = await newAccount();
      const event = await newEvent(her.userId, 'before');
      const definition = analysis();
      allowCompute();
      const id = await makeFinding(her.userId, definition);

      const list = await http().get('/health/findings').set(bearer(her.token)).expect(200);
      expect(list.body).toHaveLength(1);
      expect(list.body[0]).toMatchObject({
        id, analysisKey: definition.key, contentClass: 'ANALYTICAL_OBSERVATION', outcome: 'RESULT', status: 'CURRENT', current: true,
        provenance: { source: 'SYSTEM_GENERATED', verification: 'UNVERIFIED', inputChannel: 'SYSTEM' },
        limitations: ['Synthetic analysis'], missingInformation: [], result: { count: 1 },
      });
      expect(list.body[0].inputHash).toMatch(/^[0-9a-f]{64}$/);

      await correct(her.userId, event.id, 'after');
      const stale = await http().get(`/health/findings/${id}`).set(bearer(her.token)).expect(200);
      expect(stale.body).toMatchObject({ id, status: 'STALE', current: false });
      expect(stale.body.staleSince).toEqual(expect.any(String));
      expect(stale.body.inputs).toEqual([{ recordTable: 'HealthEvent', recordId: null, wholeTable: true, recordRevision: null }]);

      // Recalculate directly (the worker path is tested elsewhere): the old finding becomes history.
      const replacement = await makeFinding(her.userId, definition);
      const history = await http().get(`/health/findings/${replacement}/history`).set(bearer(her.token)).expect(200);
      expect(history.body.map((entry: { status: string }) => entry.status)).toEqual(['CURRENT', 'SUPERSEDED']);
      const current = await http().get('/health/findings').set(bearer(her.token)).expect(200);
      expect(current.body.map((entry: { id: string }) => entry.id)).toEqual([replacement]);
      const all = await http().get('/health/findings?includeSuperseded=true').set(bearer(her.token)).expect(200);
      expect(all.body).toHaveLength(2);
      const onlySuperseded = await http().get('/health/findings?status=SUPERSEDED').set(bearer(her.token)).expect(200);
      expect(onlySuperseded.body.map((entry: { id: string }) => entry.id)).toEqual([id]);
    });

    it('shows nobody else\'s finding: another account gets an empty list and a 404 that reveals nothing', async () => {
      const her = await newAccount();
      const other = await newAccount();
      await newEvent(her.userId);
      allowCompute();
      const id = await makeFinding(her.userId, analysis());
      expect((await http().get('/health/findings').set(bearer(other.token)).expect(200)).body).toEqual([]);
      const foreign = await http().get(`/health/findings/${id}`).set(bearer(other.token)).expect(404);
      const unknown = await http().get(`/health/findings/${randomUUID()}`).set(bearer(other.token)).expect(404);
      // The same answer for a foreign finding and for one that does not exist.
      expect({ statusCode: foreign.body.statusCode, message: foreign.body.message }).toEqual({ statusCode: unknown.body.statusCode, message: unknown.body.message });
      await http().get(`/health/findings/${id}/history`).set(bearer(other.token)).expect(404);
    });

    it('keeps another account\'s history of the same analysis out of her history', async () => {
      const her = await newAccount();
      const other = await newAccount();
      await newEvent(her.userId);
      await newEvent(other.userId);
      allowCompute();
      const definition = analysis();
      const mine = await makeFinding(her.userId, definition);
      await makeFinding(other.userId, definition);
      await makeFinding(other.userId, definition);
      const history = await http().get(`/health/findings/${mine}/history`).set(bearer(her.token)).expect(200);
      expect(history.body.map((entry: { id: string }) => entry.id)).toEqual([mine]);
      expect((await http().get('/health/findings?includeSuperseded=true').set(bearer(her.token)).expect(200)).body).toHaveLength(1);
    });

    it('filters by analysis and finding type', async () => {
      const her = await newAccount();
      await newEvent(her.userId);
      allowCompute();
      const first = analysis();
      const second = analysis();
      const a = await makeFinding(her.userId, first);
      const b = await makeFinding(her.userId, second);
      const byAnalysis = await http().get(`/health/findings?analysisKey=${first.key}`).set(bearer(her.token)).expect(200);
      expect(byAnalysis.body.map((entry: { id: string }) => entry.id)).toEqual([a]);
      const byType = await http().get('/health/findings?findingType=event-count').set(bearer(her.token)).expect(200);
      expect(byType.body.map((entry: { id: string }) => entry.id).sort()).toEqual([a, b].sort());
      expect((await http().get('/health/findings?findingType=other-type').set(bearer(her.token)).expect(200)).body).toEqual([]);
    });

    it('offers no way to create or change a finding, and deletes none on a bare request', async () => {
      const her = await newAccount();
      await newEvent(her.userId);
      allowCompute();
      const id = await makeFinding(her.userId, analysis());
      for (const [method, path] of [['post', '/health/findings'], ['put', `/health/findings/${id}`], ['patch', `/health/findings/${id}`], ['post', `/health/findings/${id}/history`]] as const) {
        await http()[method](path).set(bearer(her.token)).send({ status: 'CURRENT' }).expect(404);
      }
      // M11.4 Amendment 1: she may delete a summary, but only with the confirmation word and her identity confirmed
      await http().delete(`/health/findings/${id}`).set(bearer(her.token)).send({ status: 'CURRENT' }).expect(400);
      await http().delete(`/health/findings/${id}`).set(bearer(her.token)).expect(400);
      expect(await prisma.finding.count({ where: { userId: her.userId } })).toBe(1);
    });

    it('validates its query and refuses malformed identifiers', async () => {
      const her = await newAccount();
      for (const query of ['status=GUESS', 'take=0', 'take=101', 'take=abc', 'analysisKey=Bad%20Key', 'findingType=UPPER', 'includeSuperseded=maybe', 'unknown=1']) {
        await http().get(`/health/findings?${query}`).set(bearer(her.token)).expect(400);
      }
      await http().get('/health/findings/has%20space').set(bearer(her.token)).expect(404);
      await http().get(`/health/findings/${'x'.repeat(201)}`).set(bearer(her.token)).expect(404);
    });

    it('is refused when access control denies it', async () => {
      const her = await newAccount();
      vi.spyOn(app.get(AccessControlService), 'authorize').mockResolvedValue({ authorized: false, reason: 'PERMISSION_NOT_FOUND' });
      await http().get('/health/findings').set(bearer(her.token)).expect(403);
      await http().get('/health/findings/abc').set(bearer(her.token)).expect(403);
      await http().get('/health/findings/abc/history').set(bearer(her.token)).expect(403);
    });

    it('asks access control for her own data under the intelligence-insights scope', async () => {
      const her = await newAccount();
      const authorize = vi.spyOn(app.get(AccessControlService), 'authorize');
      await http().get('/health/findings').set(bearer(her.token)).expect(200);
      expect(authorize).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ actorId: her.userId, ownerId: her.userId, action: 'READ', requiredScope: 'INTELLIGENCE_INSIGHTS', purpose: 'PERSONAL_HEALTH_MANAGEMENT' }),
      );
    });
  });

  describe('data rights (DAT-008, DAT-023)', () => {
    it('exports every finding of the owner, including superseded ones, and nobody else\'s', async () => {
      const her = await newAccount();
      const other = await newAccount();
      await newEvent(her.userId);
      await newEvent(other.userId);
      allowCompute();
      const definition = analysis();
      await makeFinding(her.userId, definition);
      await makeFinding(her.userId, definition);
      await makeFinding(other.userId, definition);
      const exported = await rights.exportFor(her.userId);
      expect(exported.findings).toHaveLength(2);
      expect(exported.findings.map((f) => f.status).sort()).toEqual(['CURRENT', 'SUPERSEDED']);
      expect(exported.findings.every((f) => f.inputs.length === 1 && f.inputHash.length === 64)).toBe(true);
    });

    it('exports more than one page of findings completely and in order', async () => {
      const her = await newAccount();
      await newEvent(her.userId);
      allowCompute();
      const definition = analysis();
      for (let i = 0; i < 103; i += 1) await makeFinding(her.userId, definition, `s${i}`);
      const exported = await rights.exportFor(her.userId);
      expect(exported.findings).toHaveLength(103);
      expect(new Set(exported.findings.map((f) => f.id)).size).toBe(103);
      const times = exported.findings.map((f) => f.computedAt);
      expect([...times].sort().reverse()).toEqual(times);
      expect(await reads.list(her.userId, { take: 100 })).toHaveLength(100);
      expect(await reads.list(her.userId, { take: 100_000 })).toHaveLength(100);
    }, 120_000);

    it('erases her findings only, with their inputs, and direct deletion stays refused', async () => {
      const her = await newAccount();
      const other = await newAccount();
      await newEvent(her.userId);
      await newEvent(other.userId);
      allowCompute();
      const definition = analysis();
      const mine = await makeFinding(her.userId, definition);
      const theirs = await makeFinding(other.userId, definition);
      await expect(prisma.finding.delete({ where: { id: mine } })).rejects.toThrow();
      expect(await rights.eraseFor(her.userId)).toBe(1);
      expect(await prisma.finding.count({ where: { userId: her.userId } })).toBe(0);
      expect(await prisma.findingInput.count({ where: { findingId: mine } })).toBe(0);
      expect(await prisma.finding.count({ where: { id: theirs } })).toBe(1);
      // the erasure setting was local to its transaction
      await expect(prisma.finding.delete({ where: { id: theirs } })).rejects.toThrow();
      expect(await rights.eraseFor(her.userId)).toBe(0);
    });
  });

  describe('staff monitoring (OPS-025, OPS-026)', () => {
    it('is closed to everyone without the monitoring permission', async () => {
      await http().get('/staff/intelligence/status').expect(401);
      await http().get('/staff/intelligence/status').set(bearer('not-a-token')).expect(401);
      const her = await newAccount();
      await http().get('/staff/intelligence/status').set(bearer(her.token)).expect(401);
      for (const name of ['support', 'reviewer', 'none']) {
        await http().get('/staff/intelligence/status').set(as(name)).expect(403);
      }
    });

    it('gives aggregates only to security and administrators, and no identifier or health data', async () => {
      const her = await newAccount();
      const event = await newEvent(her.userId, 'SENTINEL-TITLE');
      allowCompute();
      const definition = analysis();
      const id = await makeFinding(her.userId, definition);
      await correct(her.userId, event.id, 'SENTINEL-CHANGED');

      for (const name of ['security', 'admin']) {
        const response = await http().get('/staff/intelligence/status').set(as(name)).expect(200);
        const body = response.body as Record<string, any>;
        expect(body.findings.stale).toBeGreaterThanOrEqual(1);
        expect(body.oldestStaleAgeSeconds).toEqual(expect.any(Number));
        expect(body.analyses.registered).toBeGreaterThanOrEqual(1);
        expect(body.notYetMeasured).toEqual(['repeated_ai_errors', 'model_performance_change']);
        expect(body.counters.finding_written).toBeGreaterThanOrEqual(1);
        const text = JSON.stringify(body);
        for (const secret of [her.userId, id, definition.key, 'SENTINEL', event.id]) expect(text).not.toContain(secret);
        // numbers, null and fixed words only
        const leaves: unknown[] = [];
        const walk = (value: unknown): void => {
          if (value !== null && typeof value === 'object') Object.values(value).forEach(walk);
          else leaves.push(value);
        };
        walk(body);
        expect(leaves.every((leaf) => leaf === null || typeof leaf === 'number' || typeof leaf === 'string')).toBe(true);
      }
    });

    it('counts findings on an outdated analysis version and stale findings whose records were removed', async () => {
      const her = await newAccount();
      const event = await newEvent(her.userId);
      allowCompute();
      const v1 = analysis(1);
      await makeFinding(her.userId, v1);
      const status = () => metrics.snapshot();
      const before = await status();
      analysis(2, v1.key);
      const afterVersion = await status();
      expect(afterVersion.analyses.findingsOnOutdatedVersion).toBe(before.analyses.findingsOnOutdatedVersion + 1);

      // A finding that depends on one record, which is later deleted.
      const perRecord = analysis(1);
      (perRecord as { collect: AnalysisDefinition['collect'] }).collect = async (context) => {
        await context.readRecord('HealthEvent', event.id);
      };
      await makeFinding(her.userId, perRecord);
      expect((await status()).missingSupportingRecords).toBe(before.missingSupportingRecords);
      await prisma.healthEvent.delete({ where: { id: event.id } });
      expect((await status()).missingSupportingRecords).toBe(before.missingSupportingRecords + 1);
    });

    it('counts calculation failures and retries', async () => {
      const her = await newAccount();
      await newEvent(her.userId);
      allowCompute();
      const failing = analysis();
      (failing as { run: AnalysisDefinition['run'] }).run = (input) => {
        if (input.tables.length > 0 && input.tables[0].rows.length > 0) throw new Error('synthetic failure');
        return { outcome: 'INSUFFICIENT_DATA', reasons: ['NOT_ENOUGH_RECORDS'], dataQuality: {}, missingInformation: [], limitations: ['x'], uncertainty: {} };
      };
      const before = (await metrics.snapshot()).counters.calculation_failed;
      await expect(compute.compute(her.userId, failing.key, { findingType: 'event-count' })).rejects.toThrow('synthetic failure');
      expect((await metrics.snapshot()).counters.calculation_failed).toBe(before + 1);
    });

    it('reports dead-lettered and pending events as aggregates', async () => {
      const event = await prisma.outboxEvent.create({ data: { type: 'synthetic.metrics', dedupeKey: `m-${randomUUID()}`, payload: { id: 'abc' } } });
      const pending = await metrics.snapshot();
      expect(pending.outbox.pending).toBeGreaterThanOrEqual(1);
      await prisma.outboxEvent.update({ where: { id: event.id }, data: { status: 'DEAD' } });
      expect((await metrics.snapshot()).outbox.deadLettered).toBeGreaterThanOrEqual(1);
      await prisma.outboxEvent.delete({ where: { id: event.id } });
    });
  });
});
