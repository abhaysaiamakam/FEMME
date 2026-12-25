import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { countsOf } from '../src/modules/findings/evidence/types.js';
import { EVIDENCE_DECLARATIONS } from '../src/modules/findings/evidence/declarations.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { computingNow } from './helpers/computing-now.js';

/** M11.4 stages A and B, against plan section 6. Synthetic data only; the cycle service is the real one. */
describe('Finding evidence (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let compute: ReturnType<typeof computingNow>;
  const users: string[] = [];
  const policies: string[] = [];
  const http = () => request(app.getHttpServer());
  const NINE = ['finding', 'supportingRecords', 'method', 'relevantDates', 'dataQuality', 'missingInformation', 'limitations', 'uncertainty', 'provenance'];
  const PCOS = { findingType: 'pcos-monthly-summary' };

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { id: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  type Account = Awaited<ReturnType<typeof account>>;
  const patient = WORKFLOW_PROVENANCE.patientStructuredEntry;
  const cycle = (her: Account, start: string, end?: string) => prisma.cycleRecord.create({ data: { userId: her.id, periodStart: new Date(start), ...(end ? { periodEnd: new Date(end) } : {}), ...patient } });
  const weight = (her: Her, value: number, on: string) => http().post('/health/measurements').set(her.auth).send({ type: 'WEIGHT', value, unit: 'kg', measuredOn: { value: on, precision: 'DAY' } }).expect(201);
  type Her = Account;
  const written = async (her: Account, key = 'pcos-monthly', slot: { findingType: string } = PCOS) => {
    const outcome = await compute.compute(her.id, key, slot);
    if (outcome.status !== 'WRITTEN') throw new Error(`not written: ${outcome.status}`);
    return outcome.findingId;
  };
  const evidence = async (her: Account, id: string) => (await http().get(`/health/findings/${id}/evidence`).set(her.auth).expect(200)).body;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    compute = computingNow(app);
  }, 180_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.consentPolicy.deleteMany({ where: { id: { in: policies } } });
    await app.close();
  });

  it('gives all nine elements, with records that re-add to the result and reasons for the rest (N1, T1, M1)', async () => {
    const her = await account();
    await cycle(her, '2026-01-01');
    const first = await cycle(her, '2026-02-03');
    const twin = await prisma.cycleRecord.create({ data: { userId: her.id, periodStart: new Date('2026-02-05'), ...patient } });
    await http().post('/health/duplicates/decisions').set(her.auth).send({ type: 'PERIOD', recordIds: [first.id, twin.id], choice: 'SAME_THING', keptId: first.id }).expect(201);
    await weight(her, 61, '2026-02-10');
    await http().post('/health/symptoms').set(her.auth).send({ name: 'Acne', startedAt: '2026-02-11T09:00:00Z' }).expect(201);
    await http().post('/health/symptoms').set(her.auth).send({ name: 'Nausea', startedAt: '2026-02-12T09:00:00Z' }).expect(201);
    const id = await written(her);
    const answer = await evidence(her, id);
    for (const element of NINE) expect(answer, element).toHaveProperty(element);
    expect(answer.supportingRecords.state).toBe('RECORDED');
    const finding = await prisma.finding.findUniqueOrThrow({ where: { id } });
    const output = { outcome: finding.outcome, result: finding.result, dataQuality: finding.dataQuality } as never;
    expect(answer.supportingRecords.counts).toEqual(EVIDENCE_DECLARATIONS['pcos-monthly'].countsIn(output, PCOS.findingType));
    expect(countsOf(answer.supportingRecords.records.map((record: { role: 'COUNTED'; count: string; unit: number }) => record))).toEqual(answer.supportingRecords.counts);
    const reasons = answer.supportingRecords.records.filter((record: { role: string }) => record.role === 'LEFT_OUT').map((record: { reason: string }) => record.reason).sort();
    expect(reasons).toEqual(['NOT_THIS_SUMMARY', 'SET_ASIDE_AS_DUPLICATE']);
    expect(answer.method.howCalculated.length).toBeGreaterThan(0);
    expect(answer.doesNotShow).toContain('NOT_A_CAUSE');
    expect(answer.missingInformation).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'NOTHING_RECORDED', code: 'LINKED_MEDICINES' }), expect.objectContaining({ kind: 'LEFT_OUT', code: 'NOT_THIS_SUMMARY', have: 1 })]));
    expect(answer.provenance.reproducibility).toBe('CAN_BE_RERUN_WHILE_UNCHANGED');
    // no value or date of a record is stored (E4)
    const rows = await prisma.findingEvidence.findMany({ where: { findingId: id } });
    expect(JSON.stringify(rows)).not.toMatch(/2026-02-1|"61"|Acne/);
  });

  it('says what is needed when there is not enough, never zero (M1)', async () => {
    const her = await account();
    const answer = await evidence(her, await written(her));
    expect(answer.finding.outcome).toBe('INSUFFICIENT_DATA');
    expect(answer.finding.result).toBeNull();
    expect(answer.missingInformation).toEqual(expect.arrayContaining([{ kind: 'FEWER_THAN_NEEDED', code: 'ANY_RECORD_OF_THE_KINDS_SUMMARISED', have: 0, need: 1 }, { kind: 'NOTHING_RECORDED', code: 'PERIODS' }]));
  });

  it('keeps the old version as it was when records change or go, and says why it was replaced (H2, T2)', async () => {
    const her = await account();
    await cycle(her, '2026-01-01');
    const second = await cycle(her, '2026-02-03');
    const measured = (await weight(her, 61, '2026-02-10')).body;
    const old = await written(her);
    const before = await evidence(her, old);
    const rows = await prisma.findingEvidence.findMany({ where: { findingId: old }, orderBy: { id: 'asc' } });
    // nothing changed: run again from the same inputs, same hash and result
    const rerun = await written(her);
    const [a, b] = await Promise.all([old, rerun].map((id) => prisma.finding.findUniqueOrThrow({ where: { id } })));
    expect([b.inputHash, b.result]).toEqual([a.inputHash, a.result]);
    await http().patch(`/health/cycles/${second.id}`).set(her.auth).send({ periodStart: '2026-02-04', expectedRevision: 1 }).expect(200);
    await http().delete(`/health/measurements/${measured.id}`).set(her.auth).expect(200);
    await http().post('/health/symptoms').set(her.auth).send({ name: 'Acne', startedAt: '2026-02-11T09:00:00Z' }).expect(201);
    const fresh = await written(her);
    const after = await evidence(her, rerun);
    expect([after.finding.result, after.finding.status]).toEqual([before.finding.result, 'SUPERSEDED']);
    expect(after.supportingRecords.counts).toEqual(before.supportingRecords.counts);
    expect(after.supportingRecords.records.map((record: { now: string }) => record.now)).toEqual(expect.arrayContaining(['SAME', 'CHANGED', 'REMOVED']));
    expect(after.provenance.replaced).toEqual({ by: fresh, because: ['RECORDS_CHANGED', 'RECORDS_REMOVED', 'RECORDS_ADDED'] });
    expect(after.provenance.reproducibility).toBe('COUNTS_ONLY');
    expect(await prisma.findingEvidence.findMany({ where: { findingId: old }, orderBy: { id: 'asc' } })).toEqual(rows);
  });

  it('cannot have a finding\'s evidence changed or removed, even directly (H1)', async () => {
    const her = await account();
    await cycle(her, '2026-01-01');
    const id = await written(her);
    const row = await prisma.findingEvidence.findFirstOrThrow({ where: { findingId: id } });
    await expect(prisma.findingEvidence.update({ where: { id: row.id }, data: { role: 'LEFT_OUT', reason: 'X', countKey: null, unit: null } })).rejects.toThrow(/never changes/);
    await expect(prisma.findingEvidence.delete({ where: { id: row.id } })).rejects.toThrow(/only with the finding/);
    await expect(prisma.findingEvidenceSet.delete({ where: { findingId: id } })).rejects.toThrow(/only with the finding/);
    await expect(prisma.findingEvidence.create({ data: { findingId: id, userId: her.id, recordTable: 'CycleRecord', recordId: 'x', role: 'LEFT_OUT', reason: 'X' } })).rejects.toThrow(/no more evidence/);
  });

  it('answers for a finding made before evidence was recorded, without inventing it (H3)', async () => {
    const her = await account();
    await cycle(her, '2026-01-01');
    const declaration = vi.spyOn(EVIDENCE_DECLARATIONS['pcos-monthly'], 'contributors').mockReturnValueOnce(null);
    const id = await written(her);
    declaration.mockRestore();
    const answer = await evidence(her, id);
    expect(answer.supportingRecords).toMatchObject({ state: 'NOT_RECORDED_FOR_THIS_VERSION', counts: null, records: [], total: null });
    expect(answer.provenance.reproducibility).toBe('NOT_RECORDED');
    expect(answer.missingInformation).toEqual(expect.arrayContaining([{ kind: 'NOT_RECORDED_FOR_THIS_VERSION', code: 'SUPPORTING_RECORDS' }]));
  });

  it('records what the real cycle service used and set aside (D3)', async () => {
    const policy = await prisma.consentPolicy.create({ data: { type: 'AI_PROCESSING', purposeKey: 'CYCLE_PREDICTION', version: `e2e-${randomUUID()}`, title: 'Synthetic', summary: 'Test only.', policyText: 'Test only.', status: 'ACTIVE', effectiveAt: new Date(Date.now() - 1000) } });
    policies.push(policy.id);
    const her = await account();
    const given = (await http().post('/consent/grant').set(her.auth).send({ policyId: policy.id, accepted: true }).expect(201)).body as { id: string };
    const today = Date.now();
    for (let index = 8; index >= 1; index -= 1) await cycle(her, new Date(today - index * 28 * 86_400_000).toISOString().slice(0, 10));
    const id = await written(her, 'cycle-prediction', { findingType: 'next-period' });
    const answer = await evidence(her, id);
    expect(answer.finding.outcome).toBe('RESULT');
    expect(answer.supportingRecords.counts).toEqual({ evidenceRecords: (answer.finding.result as { evidenceRecordIds: string[] }).evidenceRecordIds.length });
    expect(answer.doesNotShow).toContain('NOT_A_FERTILE_WINDOW');

    // withdrawn: the finding says so; deleting what was calculated under it removes its evidence too (P2)
    await http().post(`/consent/${given.id}/withdraw`).set(her.auth).expect(201);
    const withdrawn = await evidence(her, id);
    expect(withdrawn.provenance.permissionWithdrawn).toBe(true);
    expect(withdrawn.missingInformation).toEqual(expect.arrayContaining([{ kind: 'NOT_INCLUDED_BY_HER_SETTINGS', code: 'CYCLE_PREDICTION' }]));
    await http().delete('/data-rights/derived/CYCLE_PREDICTION').set(her.auth).expect(200);
    expect([await prisma.findingEvidence.count({ where: { userId: her.id } }), await prisma.findingEvidenceSet.count({ where: { userId: her.id } })]).toEqual([0, 0]);
  });

  it('is hers alone, keeps identifiers out of logs and audit, and cannot be deleted apart from her account (P1, P3)', async () => {
    const her = await account();
    const other = await account();
    const record = await cycle(her, '2026-01-01');
    const output: string[] = [];
    const spies = [process.stdout, process.stderr].map((stream) => vi.spyOn(stream, 'write').mockImplementation(((chunk: unknown) => (output.push(String(chunk)), true)) as never));
    let id: string;
    try {
      id = await written(her);
      await evidence(her, id);
      await new Promise((resolve) => setTimeout(resolve, 200));
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
    expect(output.join('')).not.toContain(record.id);
    const audits = JSON.stringify(await prisma.auditEvent.findMany({ where: { subjectId: her.id } }));
    expect(audits).not.toContain(record.id);
    expect(audits).not.toMatch(/periodStarts|cycleLengths/);
    await http().get(`/health/findings/${id}/evidence`).set(other.auth).expect(404);
    const now = new Date();
    await prisma.sharePermission.create({ data: { ownerId: her.id, recipientId: other.id, scopes: ['INTELLIGENCE_INSIGHTS', 'REPRODUCTIVE_HEALTH', 'SYMPTOMS'], purposeKey: 'CLINICAL_CARE', purposeDescription: 'Synthetic', status: 'ACTIVE', grantedAt: now, acceptedAt: now } });
    await http().get(`/health/findings/${id}/evidence`).set(other.auth).expect(404);
    await http().get(`/health/findings/${id}/evidence`).expect(401);
    for (const bad of ['missing', 'x'.repeat(3000), "' OR 1=1 --"]) await http().get(`/health/findings/${encodeURIComponent(bad)}/evidence`).set(her.auth).expect(404);
    await http().get(`/health/findings/${id}/evidence?userId=${other.id}`).set(her.auth).expect(400);
    // a summary made under basic health management cannot be deleted by itself: only with her account
    await http().delete('/data-rights/derived/PERSONAL_HEALTH_MANAGEMENT').set(her.auth).expect(400);
  });
});
