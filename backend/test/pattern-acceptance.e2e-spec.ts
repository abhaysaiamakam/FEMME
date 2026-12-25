import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentPolicyStatus, StaffRole } from '../src/generated/prisma/client.js';
import { CONSENT_PURPOSES } from '../src/modules/consent/consent-purposes.js';
import { AnalysisRecalculationProcessor } from '../src/modules/findings/analysis-recalculation.processor.js';
import { FindingsApiService } from '../src/modules/findings/findings-api.service.js';
import { RecalculationService } from '../src/modules/findings/recalculation.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { addSymptom, addSymptoms } from './helpers/symptom-diary.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/** M11.6 stage C acceptance checks (lifecycle, opt-out, deletion, export, access). The definition, its numbers and every record here are synthetic and state no clinical fact. */
describe('Pattern search: what Stage C acceptance rests on (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let author: TestStaff;
  let approver: TestStaff;
  let policyId: string;
  let sourceId: string;
  let rule: { id: string; versions: Array<{ id: string }> };
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const reason = 'M11.6 e2e synthetic fixture';
  // the routes search up to today, so the diary ends yesterday
  const START = Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`) - 370 * 86_400_000;
  const day = (plus: number) => new Date(START + plus * 86_400_000).toISOString().slice(0, 10);
  const PAIR = ['symptoms.night_sweats', 'symptoms.headache'];
  const BASE = '/health/pattern-discovery';

  /** Past menopause by her own statement unless said otherwise; `periods` records a cycle every four weeks. */
  const account = async (options: { periods?: boolean; consent?: boolean; stated?: boolean } = {}) => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    await prisma.userPreferences.updateMany({ where: { userId: created.userId }, data: { timeZone: 'UTC' } });
    const auth = { Authorization: `Bearer ${(await login(app, created)).accessToken}` };
    const post = async (path: string, body: object) => (await http().post(path).set(auth).send(body).expect(201)).body as { id: string };
    if (options.consent !== false) await post('/consent/grant', { policyId, accepted: true });
    if (options.stated !== false) await http().put('/health/periods-stopped').set(auth).send({ lastPeriodOn: '2020-06-01' }).expect(200);
    if (options.periods === true) for (let start = 5; start < 364; start += 28) await post('/health/cycles', { periodStart: day(start), periodEnd: day(start + 3) });
    return { id: created.userId, password: created.password, auth, post };
  };
  type Her = Awaited<ReturnType<typeof account>>;
  const symptom = (her: Her, name: string, at: number) => addSymptom(prisma, her.id, name, day(at));
  /** A diary with something written most days, so that a quiet day can be told from an unlogged one. */
  const diary = async (her: Her, linked = true) => {
    const entries: Array<{ name: string; day: string }> = [];
    for (let at = 0; at < 364; at += 2) entries.push({ name: 'Fatigue', day: day(at) });
    // night sweats every third week or so, a headache the day after each (or well away from it)
    for (let at = 3; at < 360; at += 19) {
      entries.push({ name: 'Night sweats', day: day(at) });
      entries.push({ name: 'Headache', day: day(linked ? at + 1 : at + 9) });
    }
    await addSymptoms(prisma, her.id, entries);
  };
  const run = async (her: Her) => (await http().post(`${BASE}/search`).set(her.auth).expect(200)).body as { status: string; findingId: string | null };
  const finding = async (her: Her, id: string) => (await http().get(`/health/findings/${id}`).set(her.auth).expect(200)).body as {
    status: string; outcome: string; limitations: string[]; insufficientReasons: string[];
    result: { patterns: Array<Record<string, unknown>>; searched: string[][]; inputs: Array<{ name: string; inWindow: number }> };
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    await app.get(AnalysisRecalculationProcessor).worker.pause();
    const purpose = CONSENT_PURPOSES.CROSS_CONDITION_INTELLIGENCE;
    policyId = (await prisma.consentPolicy.create({
      data: { type: purpose.consentType, purposeKey: purpose.key, version: `e2e-${randomUUID()}`, title: `E2E ${purpose.title}`, summary: 'E2E policy.', policyText: 'E2E policy text.', status: ConsentPolicyStatus.ACTIVE, effectiveAt: new Date(Date.now() - 1_000) },
    })).id;
    author = await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'm116c-author');
    approver = await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'm116c-approver');
    sourceId = ((await http().post('/staff/governance/evidence-sources').set(staffBearer(author.token)).send({
      type: 'PEER_REVIEWED_LITERATURE', title: `Synthetic ${randomUUID()}`, publisher: 'Synthetic Publisher', publicationYear: 2024, reason,
      assessment: { reliability: 'HIGH', relevance: 'MODERATE', applicability: 'Synthetic', nextAssessmentDue: '2099-01-01' },
    }).expect(201)).body as { id: string }).id;
  }, 180_000);

  afterAll(async () => {
    try {
      void app.get(AnalysisRecalculationProcessor).worker.resume();
      await prisma.user.deleteMany({ where: { id: { in: users } } });
      await removeTestStaff(prisma);
      await prisma.consentPolicy.deleteMany({ where: { id: policyId } });
    } finally {
      await app.close();
    }
  });

  const approve = async () => {
    rule = (await http().post('/staff/governance/rules').set(staffBearer(author.token)).send({
      key: 'pattern-discovery', kind: 'CALCULATION_METHOD', healthDomains: ['general-womens-health'], analyticalPurpose: 'Synthetic search', requiredInputs: ['cycles', ...PAIR],
      method: 'Synthetic', rationale: 'Synthetic', limitations: 'Synthetic', evidenceSourceIds: [sourceId], reason,
      parameters: {
        schema: 'cxi-discovery/1', pairs: [PAIR], firstOffset: 0, lastOffset: 1, episodeFreeDays: 1, alpha: 0.05, lookDays: 182, minSpanDays: 182,
        minLoggedShare: 0.4, minEvents: 8, minAnchorEvents: 8, minPeriodStarts: 4, cycleEdges: [-13, -6, -2, 4, 11], blockDays: 91, recentDays: 365, recentAlpha: 0.05, minDaysSinceLastPeriod: 30, modes: ['PAST_MENOPAUSE'],
      },
    }).expect(201)).body;
    for (const [who, action, body] of [[author, 'submit', { reason }], [approver, 'approve', { reason, nextReviewDueOn: '2099-01-01' }]] as const) {
      await http().post(`/staff/governance/rules/${rule.id}/versions/${rule.versions[0].id}/${action}`).set(staffBearer(who.token)).send(body).expect(200);
    }
  };

  it('staff of every role, another woman, a report and the timeline get nothing of it', async () => {
    await approve();
    const her = await account();
    await diary(her);
    await http().put(BASE).set(her.auth).expect(200);
    const id = (await run(her)).findingId!;
    const other = await account({ periods: false });
    for (const path of [`/health/findings/${id}`, `/health/findings/${id}/evidence`, `/health/findings/${id}/history`]) await http().get(path).set(other.auth).expect(404);
    await http().delete(`/health/findings/${id}`).set(other.auth).send({ confirm: 'DELETE', password: other.password }).expect(404);
    for (const role of [StaffRole.ADMIN, StaffRole.SECURITY, StaffRole.SUPPORT, StaffRole.CLINICAL_REVIEWER]) {
      const who = await createStaff(app, prisma, [role], `m116acc-${role.toLowerCase()}`);
      const bearer = staffBearer(who.token);
      const calls = [
        () => http().get(`/health/findings/${id}`), () => http().get(`/health/findings/${id}/evidence`), () => http().get('/health/findings'), () => http().get(BASE), () => http().put(BASE),
        () => http().delete(BASE), () => http().post(`${BASE}/search`), () => http().get('/health/periods-stopped'), () => http().delete(`/health/findings/${id}`).send({ confirm: 'DELETE', password: 'x-password-123' }),
      ];
      for (const call of calls) expect((await call().set(bearer)).status, role).toBe(401);
      if (role === StaffRole.ADMIN) expect(JSON.stringify((await http().get('/staff/intelligence/status').set(bearer).expect(200)).body)).not.toContain('pattern-discovery');
    }
    expect(JSON.stringify(await app.get(FindingsApiService).evidenceSection(her.id))).not.toContain('pattern-discovery');
    expect(JSON.stringify((await http().get('/health/timeline').set(her.auth).expect(200)).body)).not.toContain('pattern-discovery');
  }, 180_000);

  it('switched off it stays stored and is not worked out again; her export has it; deleting removes it and cancels the export', async () => {
    const her = await account();
    await diary(her);
    await http().put(BASE).set(her.auth).expect(200);
    const id = (await run(her)).findingId!;
    await http().delete(BASE).set(her.auth).expect(200);
    await symptom(her, 'Headache', 7);
    expect(await app.get(RecalculationService).recalculate(id)).toMatchObject({ status: 'NOT_APPLICABLE' });
    expect((await prisma.finding.findUniqueOrThrow({ where: { id } })).status).toBe('STALE');

    const asked = (await http().post('/data-rights/exports').set(her.auth).send({ scope: 'ALL', password: her.password }).expect(202)).body as { id: string };
    let status = 'REQUESTED';
    for (let i = 0; i < 300 && ['REQUESTED', 'RUNNING'].includes(status); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      status = (await http().get(`/data-rights/exports/${asked.id}`).set(her.auth).expect(200)).body.status as string;
    }
    expect(status).toBe('READY');
    const file = await http().post(`/data-rights/exports/${asked.id}/download`).set(her.auth).send({ password: her.password }).buffer(true)
      .parse((res, done) => { const chunks: Buffer[] = []; res.on('data', (chunk: Buffer) => chunks.push(chunk)); res.on('end', () => done(null, Buffer.concat(chunks))); });
    const folder = mkdtempSync(join(tmpdir(), 'femme-m116-'));
    try {
      writeFileSync(join(folder, 'e.zip'), file.body as Buffer);
      execFileSync('unzip', ['-q', join(folder, 'e.zip'), '-d', join(folder, 'out')]);
      const read = (name: string) => JSON.parse(readFileSync(join(folder, 'out', 'data', name), 'utf8')) as Array<{ analysisKey?: string; userId?: string }>;
      expect(read('Finding.json').filter((row) => row.analysisKey === 'pattern-discovery').length).toBeGreaterThan(0);
      expect(read('FindingEvidence.json').length).toBeGreaterThan(0);
      expect(read('Finding.json').every((row) => row.userId === her.id)).toBe(true);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }

    await http().put(BASE).set(her.auth).expect(200);
    const latest = (await run(her)).findingId!;
    await http().delete(`/health/findings/${latest}`).set(her.auth).send({ confirm: 'DELETE', password: her.password }).expect(200);
    expect([
      await prisma.finding.count({ where: { userId: her.id } }), await prisma.findingEvidence.count({ where: { userId: her.id } }), await prisma.findingInput.count({ where: { userId: her.id } }),
      (await prisma.exportRequest.findUniqueOrThrow({ where: { id: asked.id } })).status,
    ]).toEqual([0, 0, 0, 'CANCELLED']);
    // deleting is not switching off: the search is still on, and asking again makes a new one
    expect((await run(her)).status).toBe('UPDATED');
  }, 180_000);

  it('too little logging is kept as such, becomes out of date as she logs, and is worked out again', async () => {
    const her = await account();
    for (let at = 0; at < 364; at += 9) await symptom(her, 'Fatigue', at);
    await http().put(BASE).set(her.auth).expect(200);
    const thin = (await run(her)).findingId!;
    expect(await finding(her, thin)).toMatchObject({ outcome: 'INSUFFICIENT_DATA', insufficientReasons: ['DATA_QUALITY_TOO_LOW'] });
    await diary(her);
    expect((await prisma.finding.findUniqueOrThrow({ where: { id: thin } })).status).toBe('STALE');
    expect(await prisma.outboxEvent.count({ where: { type: 'finding.stale', dedupeKey: { contains: thin } } })).toBeGreaterThan(0);
    const again = await app.get(RecalculationService).recalculate(thin);
    if (again.status !== 'RECALCULATED') throw new Error(again.status);
    expect(await finding(her, again.findingId)).toMatchObject({ outcome: 'RESULT' });
  }, 180_000);
});
