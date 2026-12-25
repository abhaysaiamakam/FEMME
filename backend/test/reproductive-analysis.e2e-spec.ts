import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AccessControlService } from '../src/modules/access-control/access-control.service.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { AnalysisRegistry } from '../src/modules/findings/analysis-registry.js';
import { AnalysisRequestService } from '../src/modules/findings/analysis-request.service.js';
import { RecalculationService } from '../src/modules/findings/recalculation.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { OutboxRelayService } from '../src/modules/outbox/outbox-relay.service.js';
import { CONTRACT_FIXTURES } from '../src/modules/reproductive-analysis/cycle-prediction.analysis.js';
import { IntelligenceClient } from '../src/modules/reproductive-analysis/intelligence-client.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { computingNow } from './helpers/computing-now.js';

/**
 * M7.2 stage C: the first real analysis end to end. The service runs for real (the platform verification starts it);
 * a failure to reach it fails these tests rather than skipping them. All data is synthetic.
 */
const CONTRACT = join(import.meta.dirname, '../../contracts/intelligence');
const DAY = 86_400_000;
const KEY = 'cycle-prediction';
const SLOT = { findingType: 'next-period' };

describe('Reproductive analysis (e2e, M7.2)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let compute: ReturnType<typeof computingNow>;
  let relay: OutboxRelayService;
  let client: IntelligenceClient;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const realUrl = process.env.FEMME_INTELLIGENCE_URL;

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { userId: created.userId, token: (await login(app, created)).accessToken };
  };
  const dayString = (date: Date) => date.toISOString().slice(0, 10);
  /** A history whose latest start is `daysAgo` days ago, with the given start-to-start intervals. */
  const cycles = async (userId: string, intervals: number[], daysAgo = 6) => {
    const today = new Date(`${dayString(new Date())}T00:00:00Z`).getTime();
    let start = today - daysAgo * DAY - intervals.reduce((sum, value) => sum + value, 0) * DAY;
    const created = [];
    for (let index = 0; index <= intervals.length; index += 1) {
      created.push(
        await prisma.cycleRecord.create({
          data: { ...WORKFLOW_PROVENANCE.patientStructuredEntry, userId, periodStart: new Date(start), periodEnd: index < intervals.length ? new Date(start + 4 * DAY) : null, cycleNotes: 'SENTINEL-NOTE' },
        }),
      );
      if (index < intervals.length) start += intervals[index] * DAY;
    }
    return created;
  };
  const shiftStart = (userId: string, id: string, days: number) =>
    prisma.$transaction(async (tx) => {
      const context = JSON.stringify({ actorKind: 'PATIENT', actorId: userId, workflow: 'PATIENT_API', reasonCode: 'USER_EDIT', note: null });
      await tx.$executeRaw`SELECT set_config('femme.revision_context', ${context}, true)`;
      const row = await tx.cycleRecord.findUniqueOrThrow({ where: { id } });
      return tx.cycleRecord.update({ where: { id }, data: { periodStart: new Date(row.periodStart.getTime() + days * DAY), periodEnd: null } });
    });
  /** Her own reads need no consent; the analysis's own purpose is allowed or denied by the test. */
  const consent = (allowed: boolean) => {
    const access = app.get(AccessControlService);
    const original = access.authorize.bind(access);
    return vi.spyOn(access, 'authorize').mockImplementation((tx, req) =>
      req.purpose === 'CYCLE_PREDICTION' ? Promise.resolve(allowed ? { authorized: true, reason: 'RESOURCE_OWNER' } : { authorized: false, reason: 'CONSENT_NOT_ACTIVE' as never }) : original(tx, req),
    );
  };
  const consentService = (granted: boolean) =>
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockResolvedValue(granted ? ({ authorized: true } as never) : ({ authorized: false, reason: 'NO_CONSENT' } as never));
  const waitFor = async <T>(read: () => Promise<T | null | undefined | false>, timeoutMs = 25_000): Promise<T> => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const value = await read();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error('Timed out waiting for the expected state');
  };
  /** Outbox events are removed only once finished; the test finishes them first. */
  const clearEvents = async (userId: string) => {
    await prisma.outboxEvent.updateMany({ where: { dedupeKey: { startsWith: `${userId}-` }, status: { in: ['PENDING', 'PROCESSING'] } }, data: { status: 'DEAD', lockedAt: null, lockToken: null } });
    await prisma.outboxEvent.deleteMany({ where: { dedupeKey: { startsWith: `${userId}-` } } });
  };
  const live = (userId: string) => prisma.finding.findFirst({ where: { userId, analysisKey: KEY, status: { in: ['CURRENT', 'STALE'] } }, orderBy: { computedAt: 'desc' } });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    compute = computingNow(app);
    relay = app.get(OutboxRelayService);
    client = app.get(IntelligenceClient);
  }, 120_000);

  afterEach(() => {
    vi.restoreAllMocks();
    process.env.FEMME_INTELLIGENCE_URL = realUrl;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.outboxEvent.updateMany({ where: { type: 'analysis.requested', status: { in: ['PENDING', 'PROCESSING'] } }, data: { status: 'DEAD', lockedAt: null, lockToken: null } });
    await app.close();
  });

  describe('the contract, replayed against the real service', () => {
    it.each(CONTRACT_FIXTURES)('answers %s exactly as the shared fixture says', async (name) => {
      const raw = readFileSync(join(CONTRACT, 'fixtures/reproductive', `${name}.request.json`));
      const expected = JSON.parse(readFileSync(join(CONTRACT, 'fixtures/reproductive', `${name}.response.json`), 'utf8')) as unknown;
      const actual = await client.postJson({ path: '/internal/v1/reproductive/analyses', body: raw });
      expect(actual).toEqual(expected);
    });
  });

  describe('a woman with a history, consent, and the service running', () => {
    it('lets her delete the period her current estimate rests on: only the link is cleared, and the estimate goes stale', async () => {
      const her = await account();
      const rows = await cycles(her.userId, [28, 29, 27, 30, 28, 29, 28, 27, 29, 28]);
      consent(true);
      expect((await compute.compute(her.userId, KEY, SLOT)).status).toBe('WRITTEN');
      const before = await prisma.cyclePrediction.findFirstOrThrow({ where: { userId: her.userId } });
      const latest = rows.at(-1)!;
      expect(before.cycleRecordId).toBe(latest.id);

      // the estimate itself stays locked, and its link cannot be cleared or moved while the period exists
      await expect(prisma.cyclePrediction.update({ where: { id: before.id }, data: { cycleRecordId: null } })).rejects.toThrow();
      await expect(prisma.cyclePrediction.update({ where: { id: before.id }, data: { cycleRecordId: rows[0].id } })).rejects.toThrow();
      await expect(prisma.cyclePrediction.update({ where: { id: before.id }, data: { predictedDate: new Date('2030-01-01') } })).rejects.toThrow();

      await http().delete(`/health/cycles/${latest.id}`).set(bearer(her.token)).expect(200);

      const after = await prisma.cyclePrediction.findUniqueOrThrow({ where: { id: before.id } });
      expect(after).toEqual({ ...before, cycleRecordId: null });
      expect(await live(her.userId)).toMatchObject({ id: before.findingId, status: 'STALE' });
      await expect(prisma.cyclePrediction.update({ where: { id: before.id }, data: { predictedDate: new Date('2030-01-01') } })).rejects.toThrow();
    });

    it('gets a calibrated next-period estimate as a finding and a linked prediction, shown as current', async () => {
      const her = await account();
      await cycles(her.userId, [28, 29, 27, 30, 28, 29, 28, 27, 29, 28]);
      consent(true);

      const outcome = await compute.compute(her.userId, KEY, SLOT);
      expect(outcome.status).toBe('WRITTEN');
      const finding = await prisma.finding.findUniqueOrThrow({ where: { id: (outcome as { findingId: string }).findingId } });
      expect(finding).toMatchObject({ outcome: 'RESULT', status: 'CURRENT', contentClass: 'ANALYTICAL_OBSERVATION', analysisKey: KEY, consentPurpose: 'CYCLE_PREDICTION' });
      expect(JSON.stringify(finding)).not.toContain('SENTINEL-NOTE');
      const inputs = await prisma.findingInput.findMany({ where: { findingId: finding.id } });
      expect(inputs.map((input) => input.recordTable).sort()).toEqual(['ContraceptionPeriod', 'CycleRecord', 'Pregnancy']);

      const predictions = await prisma.cyclePrediction.findMany({ where: { userId: her.userId } });
      expect(predictions).toHaveLength(1);
      expect(predictions[0]).toMatchObject({ findingId: finding.id, type: 'NEXT_PERIOD', source: 'SYSTEM_GENERATED', verification: 'UNVERIFIED', inputChannel: 'SYSTEM' });
      expect(JSON.stringify(predictions[0])).not.toContain('SENTINEL-NOTE');

      const list = await http().get('/health/cycle-predictions').set(bearer(her.token)).expect(200);
      expect(list.body).toHaveLength(1);
      expect(list.body[0]).toMatchObject({ current: true, finding: { status: 'CURRENT', id: finding.id }, calibrationBasis: expect.any(String), disclaimers: ['ESTIMATE_NOT_GUARANTEE', 'NOT_CONTRACEPTION'] });
      expect(list.body[0].intervals).toHaveLength(2);
      expect(list.body[0].limitations.length).toBeGreaterThan(0);
      expect(list.body[0].predictedDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(new Date(`${list.body[0].predictedDate}T00:00:00Z`).getTime()).toBeGreaterThan(Date.now());

      const status = await http().get('/health/cycle-predictions/status').set(bearer(her.token)).expect(200);
      expect(status.body).toMatchObject({ state: 'AVAILABLE', reasons: [], finding: { id: finding.id } });
    });

    it('after a correction the old prediction is stale, never current; recalculation supersedes it and writes a new one', async () => {
      const her = await account();
      const records = await cycles(her.userId, [28, 29, 27, 30, 28, 29, 28, 27, 29, 28]);
      consent(true);
      const first = (await compute.compute(her.userId, KEY, SLOT)) as { findingId: string };

      await shiftStart(her.userId, records[records.length - 1].id, 1);
      const stale = await http().get('/health/cycle-predictions').set(bearer(her.token)).expect(200);
      expect(stale.body[0]).toMatchObject({ current: false, finding: { id: first.findingId, status: 'STALE' } });
      consentService(true);
      expect((await http().get('/health/cycle-predictions/status').set(bearer(her.token)).expect(200)).body.state).toBe('RECALCULATING');

      await relay.runOnce();
      const replacement = await waitFor(async () => prisma.finding.findFirst({ where: { userId: her.userId, analysisKey: KEY, status: 'CURRENT' } }));
      expect(replacement.id).not.toBe(first.findingId);
      expect((await prisma.finding.findUniqueOrThrow({ where: { id: first.findingId } })).status).toBe('SUPERSEDED');

      const after = await http().get('/health/cycle-predictions').set(bearer(her.token)).expect(200);
      expect(after.body.length).toBeGreaterThanOrEqual(2);   // concurrent jobs may each recalculate; one finding is current
      expect(after.body.filter((item: { current: boolean }) => item.current)).toHaveLength(1);
      expect(after.body.find((item: { current: boolean }) => item.current).finding.id).toBe(replacement.id);
      expect(after.body.filter((item: { current: boolean }) => !item.current).every((item: { finding: { status: string } }) => item.finding.status === 'SUPERSEDED')).toBe(true);
    });

    it('with too little history, withholds with reasons and writes no prediction', async () => {
      const her = await account();
      await cycles(her.userId, [28, 29]);
      consent(true);
      expect((await compute.compute(her.userId, KEY, SLOT)).status).toBe('WRITTEN');
      const finding = await live(her.userId);
      expect(finding).toMatchObject({ outcome: 'INSUFFICIENT_DATA', insufficientReasons: ['NOT_ENOUGH_RECORDS'] });
      expect(await prisma.cyclePrediction.count({ where: { userId: her.userId } })).toBe(0);
      consentService(true);
      const status = await http().get('/health/cycle-predictions/status').set(bearer(her.token)).expect(200);
      expect(status.body).toMatchObject({ state: 'WITHHELD', reasons: ['INSUFFICIENT_INTERVALS'] });
    });

    it('while a pregnancy is ongoing, predictions are paused, with the reason as a code', async () => {
      const her = await account();
      await cycles(her.userId, [28, 29, 27, 30, 28, 29]);
      await prisma.pregnancy.create({ data: { ...WORKFLOW_PROVENANCE.patientStructuredEntry, userId: her.userId, status: 'ONGOING', startedOn: new Date(Date.now() - 60 * DAY), startedPrecision: 'DAY' } });
      consent(true);
      await compute.compute(her.userId, KEY, SLOT);
      expect(await live(her.userId)).toMatchObject({ outcome: 'INSUFFICIENT_DATA', insufficientReasons: ['RULE_NOT_APPLICABLE'] });
      consentService(true);
      const status = await http().get('/health/cycle-predictions/status').set(bearer(her.token)).expect(200);
      expect(status.body).toMatchObject({ state: 'PAUSED', reasons: ['PREGNANCY_ONGOING'] });
    });

    it('without her consent nothing is read or sent to the service', async () => {
      const her = await account();
      await cycles(her.userId, [28, 29, 27, 30]);
      consent(false);
      const spy = vi.spyOn(client, 'postJson');
      expect(await compute.compute(her.userId, KEY, SLOT)).toMatchObject({ status: 'NOT_AUTHORIZED' });
      expect(spy).not.toHaveBeenCalled();
      expect(await prisma.finding.count({ where: { userId: her.userId } })).toBe(0);
      consentService(false);
      expect((await http().get('/health/cycle-predictions/status').set(bearer(her.token)).expect(200)).body.state).toBe('CONSENT_REQUIRED');
    });

    it('writes the finding and its prediction together or not at all', async () => {
      const her = await account();
      await cycles(her.userId, [28, 29, 27, 30, 28, 29, 28]);
      consent(true);
      const analysis = app.get(AnalysisRegistry).latest(KEY) as { project: (...args: unknown[]) => Promise<void> };
      vi.spyOn(analysis, 'project').mockRejectedValueOnce(new Error('projection failed'));
      await expect(compute.compute(her.userId, KEY, SLOT)).rejects.toThrow('projection failed');
      expect(await prisma.finding.count({ where: { userId: her.userId } })).toBe(0);
      expect(await prisma.cyclePrediction.count({ where: { userId: her.userId } })).toBe(0);
    });
  });

  describe('asking for a first calculation', () => {
    it('a new cycle record for a woman with no current finding asks for one; the job computes it once', async () => {
      const her = await account();
      consent(true);
      await cycles(her.userId, [28, 29, 27, 30, 28, 29, 28]);
      const events = await prisma.outboxEvent.findMany({ where: { type: 'analysis.requested', dedupeKey: { startsWith: `${her.userId}-${KEY}-` } } });
      expect(events).toHaveLength(1);                         // eight records in one minute, one request
      expect(events[0].payload).toEqual({ userId: her.userId, analysisKey: KEY });

      await relay.runOnce();
      const finding = await waitFor(async () => prisma.finding.findFirst({ where: { userId: her.userId, analysisKey: KEY, status: 'CURRENT' } }));
      expect(finding.outcome).toBe('RESULT');
      expect(await prisma.finding.count({ where: { userId: her.userId } })).toBe(1);
      // a second request with a current finding does nothing
      expect(await app.get(AnalysisRequestService).run(her.userId, KEY)).toEqual({ status: 'NOT_NEEDED' });
    });

    it('does nothing without consent, and a woman with a current finding is not asked again', async () => {
      const her = await account();
      consent(false);
      await cycles(her.userId, [28, 29, 27, 30]);
      expect(await app.get(AnalysisRequestService).run(her.userId, KEY)).toMatchObject({ status: 'NOT_AUTHORIZED' });
      expect(await prisma.finding.count({ where: { userId: her.userId } })).toBe(0);

      const other = await account();
      consent(true);
      await cycles(other.userId, [28, 29, 27, 30]);
      await app.get(AnalysisRequestService).run(other.userId, KEY);
      await clearEvents(other.userId);
      const before = await prisma.outboxEvent.count({ where: { type: 'analysis.requested', dedupeKey: { startsWith: `${other.userId}-` } } });
      await prisma.pregnancy.create({ data: { ...WORKFLOW_PROVENANCE.patientStructuredEntry, userId: other.userId, status: 'ENDED', endedOn: new Date(Date.now() - 200 * DAY), endedPrecision: 'DAY' } });
      // a current finding exists, so the database trigger writes no request (staleness handles the change instead)
      expect(await prisma.outboxEvent.count({ where: { type: 'analysis.requested', dedupeKey: { startsWith: `${other.userId}-` } } })).toBe(before);
    });

    it('a CYCLE_PREDICTION consent grant asks for one too', async () => {
      const her = await account();
      const policy = await prisma.consentPolicy.create({
        data: { type: 'AI_PROCESSING', purposeKey: 'CYCLE_PREDICTION', version: `e2e-trigger-${randomUUID()}`, title: 'E2E trigger policy', summary: 'Test only.', policyText: 'Test-only policy text.', status: 'DRAFT' },
      });
      try {
        await prisma.healthConsent.create({ data: { userId: her.userId, policyId: policy.id, type: 'AI_PROCESSING', status: 'GRANTED', purposeKey: 'CYCLE_PREDICTION', policyVersion: policy.version, grantedAt: new Date() } });
        const events = await prisma.outboxEvent.findMany({ where: { type: 'analysis.requested', dedupeKey: { startsWith: `${her.userId}-${KEY}-` } } });
        expect(events).toHaveLength(1);
        // a withdrawal, or another purpose, asks for nothing
        await prisma.healthConsent.create({ data: { userId: her.userId, policyId: policy.id, type: 'AI_PROCESSING', status: 'WITHDRAWN', purposeKey: 'CYCLE_PREDICTION', policyVersion: policy.version, withdrawnAt: new Date() } });
        await prisma.healthConsent.create({ data: { userId: her.userId, policyId: policy.id, type: 'AI_PROCESSING', status: 'GRANTED', purposeKey: 'OTHER_PURPOSE', policyVersion: policy.version, grantedAt: new Date() } });
        expect(await prisma.outboxEvent.count({ where: { type: 'analysis.requested', dedupeKey: { startsWith: `${her.userId}-${KEY}-` } } })).toBe(1);
      } finally {
        await prisma.healthConsent.deleteMany({ where: { policyId: policy.id } });
        await prisma.consentPolicy.delete({ where: { id: policy.id } });
      }
    });

    it('the refresh route needs consent, queues one request a minute, and does nothing when a prediction is current', async () => {
      const her = await account();
      await cycles(her.userId, [28, 29, 27, 30, 28, 29]);
      await clearEvents(her.userId);

      consent(false);
      await http().post('/health/cycle-predictions/refresh').set(bearer(her.token)).expect(403);

      vi.restoreAllMocks();
      consent(true);
      const first = await http().post('/health/cycle-predictions/refresh').set(bearer(her.token)).expect(202);
      expect(first.body).toEqual({ requested: true, alreadyQueued: false });
      const second = await http().post('/health/cycle-predictions/refresh').set(bearer(her.token)).expect(202);
      expect(second.body).toEqual({ requested: true, alreadyQueued: true });
      expect(await prisma.outboxEvent.count({ where: { type: 'analysis.requested', dedupeKey: { startsWith: `${her.userId}-${KEY}-` } } })).toBe(1);

      await compute.compute(her.userId, KEY, SLOT);
      expect((await http().post('/health/cycle-predictions/refresh').set(bearer(her.token)).expect(202)).body).toEqual({ requested: false, reason: 'ALREADY_CURRENT' });
      await http().post('/health/cycle-predictions/refresh').expect(401);
    });
  });

  describe('her predictions API stays compatible and honest', () => {
    it('a prediction written before findings existed has no finding, current null, and still carries the disclaimers', async () => {
      const her = await account();
      await prisma.cyclePrediction.create({
        data: { userId: her.userId, type: 'NEXT_PERIOD', predictedDate: new Date('2099-01-01T00:00:00Z'), algorithmVersion: 'legacy-1', source: 'SYSTEM_GENERATED', verification: 'UNVERIFIED', inputChannel: 'SYSTEM' },
      });
      const list = await http().get('/health/cycle-predictions').set(bearer(her.token)).expect(200);
      expect(list.body[0]).toMatchObject({ finding: null, current: null, intervals: [], limitations: [], disclaimers: ['ESTIMATE_NOT_GUARANTEE', 'NOT_CONTRACEPTION'] });
    });

    it('another account cannot see her predictions or her status', async () => {
      const her = await account();
      const other = await account();
      await cycles(her.userId, [28, 29, 27, 30, 28, 29]);
      consent(true);
      await compute.compute(her.userId, KEY, SLOT);
      const prediction = await prisma.cyclePrediction.findFirstOrThrow({ where: { userId: her.userId } });
      expect((await http().get('/health/cycle-predictions').set(bearer(other.token)).expect(200)).body).toEqual([]);
      await http().get(`/health/cycle-predictions/${prediction.id}`).set(bearer(other.token)).expect(404);
      consentService(true);
      expect((await http().get('/health/cycle-predictions/status').set(bearer(other.token)).expect(200)).body.finding).toBeNull();
      await http().get('/health/cycle-predictions').expect(401);
      await http().get('/health/cycle-predictions/status').expect(401);
    });
  });

  describe('when the service misbehaves', () => {
    let fake: Server | undefined;
    const serve = async (body: unknown, status = 200) => {
      fake = createServer((_request, response) => {
        response.writeHead(status, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify(body));
      });
      await new Promise<void>((resolve) => fake!.listen(0, '127.0.0.1', resolve));
      const address = fake.address() as { port: number };
      process.env.FEMME_INTELLIGENCE_URL = `http://127.0.0.1:${address.port}`;
    };
    afterEach(async () => {
      await new Promise<void>((resolve) => (fake ? fake.close(() => resolve()) : resolve()));
      fake = undefined;
      (client as unknown as { breaker: { succeed(): void } }).breaker.succeed();
    });

    it('an answer to some other request is refused and nothing is stored', async () => {
      const her = await account();
      await cycles(her.userId, [28, 29, 27, 30, 28, 29]);
      consent(true);
      const fixtureAnswer = JSON.parse(readFileSync(join(CONTRACT, 'fixtures/reproductive/steady-ten-cycles.response.json'), 'utf8')) as unknown;
      await serve(fixtureAnswer);
      await expect(compute.compute(her.userId, KEY, SLOT)).rejects.toThrow(/INTELLIGENCE_RESPONSE_INVALID/);
      expect(await prisma.finding.count({ where: { userId: her.userId } })).toBe(0);
      expect(await prisma.cyclePrediction.count({ where: { userId: her.userId } })).toBe(0);
    });

    it('a rejected request is unrecoverable and is not retried', async () => {
      const her = await account();
      await cycles(her.userId, [28, 29, 27, 30, 28, 29]);
      consent(true);
      await serve({ detail: 'Invalid analysis request', errors: [] }, 422);
      const spy = vi.spyOn(client, 'postJson');
      await expect(compute.compute(her.userId, KEY, SLOT)).rejects.toThrow(/REJECTED_422/);
      expect(spy).toHaveBeenCalledTimes(1);
    });

    it('with the service down, a stale prediction stays stale (never current), the calculation fails visibly, and nothing is half-written', async () => {
      const her = await account();
      const records = await cycles(her.userId, [28, 29, 27, 30, 28, 29, 28]);
      consent(true);
      const first = (await compute.compute(her.userId, KEY, SLOT)) as { findingId: string };
      await shiftStart(her.userId, records[records.length - 1].id, 1);

      process.env.FEMME_INTELLIGENCE_URL = 'http://127.0.0.1:9';
      await expect(app.get(RecalculationService).recalculate(first.findingId)).rejects.toThrow(/UNAVAILABLE/);
      expect((await prisma.finding.findUniqueOrThrow({ where: { id: first.findingId } })).status).toBe('STALE');
      expect(await prisma.finding.count({ where: { userId: her.userId } })).toBe(1);
      consentService(true);
      expect((await http().get('/health/cycle-predictions/status').set(bearer(her.token)).expect(200)).body.state).toBe('RECALCULATING');
      const list = await http().get('/health/cycle-predictions').set(bearer(her.token)).expect(200);
      expect(list.body.every((item: { current: boolean }) => item.current === false)).toBe(true);
    }, 60_000);
  });
});
