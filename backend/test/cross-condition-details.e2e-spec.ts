import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentPolicyStatus, StaffRole } from '../src/generated/prisma/client.js';
import { CONSENT_PURPOSES } from '../src/modules/consent/consent-purposes.js';
import { AnalysisRecalculationProcessor } from '../src/modules/findings/analysis-recalculation.processor.js';
import { RELATIONSHIP_ANALYSIS_KEY } from '../src/modules/findings/findings.constants.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { computingNow } from './helpers/computing-now.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/** M11.5 stage C (G5, D5). Synthetic relationships and records. */
describe('Marked migraine episodes and pain details in relationships (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let compute: ReturnType<typeof computingNow>;
  let author: TestStaff;
  let approver: TestStaff;
  let policyId: string;
  const users: string[] = [];
  const run = randomUUID().slice(0, 8);
  const http = () => request(app.getHttpServer());
  const reason = 'M11.5 e2e synthetic fixture';
  const patient = WORKFLOW_PROVENANCE.patientStructuredEntry;
  const day = (start: string, plus: number) => new Date(Date.parse(`${start}T00:00:00Z`) + plus * 86_400_000).toISOString().slice(0, 10);
  const STARTS = ['2025-01-01', '2025-01-29', '2025-02-26', '2025-03-26', '2025-04-23', '2025-05-21', '2025-06-18'];

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const auth = { Authorization: `Bearer ${(await login(app, created)).accessToken}` };
    const post = async (path: string, body: object) => (await http().post(path).set(auth).send(body).expect(201)).body as { id: string };
    await post('/consent/grant', { policyId, accepted: true });
    for (const start of STARTS) await post('/health/cycles', { periodStart: start, periodEnd: day(start, 4) });
    for (const start of STARTS.slice(0, 6)) for (const offset of [9, 16]) await post('/health/measurements', { type: 'WEIGHT', value: 60, unit: 'kg', measuredOn: { value: day(start, offset), precision: 'DAY' } });
    return { id: created.userId, auth, post };
  };

  const relationship = async (name: string, input: string) => {
    const key = `e2e-g5-${name}-${run}`;
    const source = (await http().post('/staff/governance/evidence-sources').set(staffBearer(author.token)).send({
      type: 'CLINICAL_GUIDELINE', title: `Synthetic ${randomUUID()}`, publisher: 'Synthetic Publisher', publicationYear: 2024, reason,
      assessment: { reliability: 'HIGH', relevance: 'MODERATE', applicability: 'Synthetic', nextAssessmentDue: '2028-01-01' },
    }).expect(201)).body as { id: string };
    const rule = (await http().post('/staff/governance/rules').set(staffBearer(author.token)).send({
      key, kind: 'RELATIONSHIP', healthDomains: ['migraine'], analyticalPurpose: 'Synthetic', requiredInputs: ['cycles', input], method: 'Synthetic', rationale: 'Synthetic', limitations: 'Synthetic', reason, evidenceSourceIds: [source.id],
      parameters: { schema: 'cxi-relationship/1', features: [{ type: 'cycle-position', of: input }], recordedWithinDays: 1, analyses: [{ type: 'recurrence', of: input, window: { daysBefore: 2, daysAfter: 2 }, atLeast: { cycles: 2, of: 3 }, coverage: { minOutsideShare: 0.05, minOutsideToInside: 0.25 }, halves: { minCycles: 2 } }] },
    }).expect(201)).body as { id: string; versions: Array<{ id: string }> };
    for (const [who, action, body] of [[author, 'submit', { reason }], [approver, 'approve', { reason, nextReviewDueOn: '2028-01-01' }]] as const) {
      await http().post(`/staff/governance/rules/${rule.id}/versions/${rule.versions[0].id}/${action}`).set(staffBearer(who.token)).send(body).expect(200);
    }
    return key;
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    compute = computingNow(app);
    await app.get(AnalysisRecalculationProcessor).worker.pause();
    const purpose = CONSENT_PURPOSES.CROSS_CONDITION_INTELLIGENCE;
    policyId = (await prisma.consentPolicy.create({
      data: { type: purpose.consentType, purposeKey: purpose.key, version: `e2e-${randomUUID()}`, title: `E2E ${purpose.title}`, summary: 'E2E policy.', policyText: 'E2E policy text.', status: ConsentPolicyStatus.ACTIVE, effectiveAt: new Date(Date.now() - 1_000) },
    })).id;
    author = await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'g5-author');
    approver = await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'g5-approver');
  }, 180_000);

  afterAll(async () => {
    void app.get(AnalysisRecalculationProcessor).worker.resume();
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await removeTestStaff(prisma);
    await prisma.consentPolicy.deleteMany({ where: { id: policyId } });
    await app.close();
  });

  const read = async (userId: string, key: string) => {
    const outcome = await compute.compute(userId, RELATIONSHIP_ANALYSIS_KEY, { findingType: 'relationship', subjectKey: key });
    if (outcome.status !== 'WRITTEN') throw new Error(outcome.status);
    const finding = await prisma.finding.findUniqueOrThrow({ where: { id: outcome.findingId } });
    return { id: finding.id, result: finding.result as { analyses: Array<{ result: { cycles: number; withEvent: number } }>; recordedOnTime: unknown }, raw: JSON.stringify(finding.result) };
  };

  it('counts the headaches she marked as migraine, not every headache, and never reads her notes', async () => {
    const her = await account();
    const key = await relationship('migraine', 'migraine-episodes');
    // a headache the day before each of six periods; she marked four of them as migraine
    const headaches = [];
    for (const start of STARTS.slice(1)) headaches.push(await her.post('/health/symptoms', { name: 'Headache', startedOn: { value: day(start, -1), precision: 'DAY' } }));
    for (const headache of headaches.slice(0, 4)) await prisma.migraineEpisode.create({ data: { userId: her.id, symptomEntryId: headache.id, listsVersion: 1, triggerNote: 'SENTINEL-NOTE', ...patient } });
    const first = await read(her.id, key);
    expect(first.result.analyses[0].result).toMatchObject({ cycles: 6, withEvent: 4 });
    expect(first.result.recordedOnTime).toEqual([{ name: 'migraine-episodes', counted: 4, onTime: 0, unknown: 0 }]);
    const answer = (await http().get(`/health/findings/${first.id}/evidence`).set(her.auth).expect(200)).body;
    expect(answer.supportingRecords.counts).toEqual({ 'migraine-episodes': 4 });
    expect(answer.supportingRecords.records.filter((record: { table: string }) => record.table === 'MigraineEpisode')).toHaveLength(4);
    expect(first.raw + JSON.stringify(answer)).not.toContain('SENTINEL');

    // she says two entries of one of those headaches are the same: the episode on the one set aside goes with it
    const twin = await her.post('/health/symptoms', { name: 'Headache', startedOn: { value: day(STARTS[1], -1), precision: 'DAY' } });
    await her.post('/health/duplicates/decisions', { type: 'SYMPTOM', recordIds: [headaches[0].id, twin.id], choice: 'SAME_THING', keptId: twin.id });
    expect((await read(her.id, key)).result.analyses[0].result).toMatchObject({ withEvent: 3 });
  }, 180_000);

  it('can be narrowed to one pain she added detail to', async () => {
    const her = await account();
    const key = await relationship('pain', 'pain-details.pelvic_pain');
    for (const [index, start] of STARTS.slice(1).entries()) {
      const name = index < 5 ? 'Pelvic pain' : 'Cramps';
      const entry = await her.post('/health/symptoms', { name, startedOn: { value: day(start, 1), precision: 'DAY' } });
      await prisma.painDetail.create({ data: { userId: her.id, symptomEntryId: entry.id, listsVersion: 1, ...patient } });
    }
    // and one pelvic pain with no detail, which this relationship does not count
    await her.post('/health/symptoms', { name: 'Pelvic pain', startedOn: { value: day(STARTS[6], 0), precision: 'DAY' } });
    const found = await read(her.id, key);
    expect(found.result.analyses[0].result).toMatchObject({ cycles: 6, withEvent: 5 });
  }, 180_000);
});
