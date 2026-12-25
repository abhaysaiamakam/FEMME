import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentPolicyStatus, StaffRole } from '../src/generated/prisma/client.js';
import { CONSENT_PURPOSES } from '../src/modules/consent/consent-purposes.js';
import { CrossConditionDataLayer } from '../src/modules/cross-condition/cross-condition-data-layer.service.js';
import { RelationshipFindingService } from '../src/modules/cross-condition/relationship/relationship-finding.service.js';
import { countsOf } from '../src/modules/findings/evidence/types.js';
import { FindingsDataRightsService } from '../src/modules/findings/findings-data-rights.service.js';
import { RELATIONSHIP_ANALYSIS_KEY } from '../src/modules/findings/findings.constants.js';
import { RecalculationService } from '../src/modules/findings/recalculation.service.js';
import { AnalysisRecalculationProcessor } from '../src/modules/findings/analysis-recalculation.processor.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { computingNow } from './helpers/computing-now.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/** M11.4 stage C, plan §4.3 and G1. Synthetic relationships only; the analysis service is the real one. */
describe('Relationship findings (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let findings: RelationshipFindingService;
  let compute: ReturnType<typeof computingNow>;
  let author: TestStaff;
  let approver: TestStaff;
  let policyId: string;
  const users: string[] = [];
  const run = randomUUID().slice(0, 8);
  const http = () => request(app.getHttpServer());
  const reason = 'M11.4 e2e synthetic fixture';
  const of = 'symptoms.headache';
  const today = new Date().toISOString().slice(0, 10);
  const slot = (key: string) => ({ findingType: 'relationship', subjectKey: key });

  const day = (start: string, plus: number) => new Date(Date.parse(`${start}T00:00:00Z`) + plus * 86_400_000).toISOString().slice(0, 10);
  const account = async (options: { consent: boolean; headaches: number }) => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const auth = { Authorization: `Bearer ${(await login(app, created)).accessToken}` };
    const post = (path: string, body: object) => http().post(path).set(auth).send(body).expect(201);
    const consent = options.consent ? ((await post('/consent/grant', { policyId, accepted: true })).body as { id: string }).id : '';
    const starts = ['2025-01-01', '2025-01-29', '2025-02-26', '2025-03-26', '2025-04-23', '2025-05-21'];
    for (const start of starts) await post('/health/cycles', { periodStart: start, periodEnd: day(start, 4) });
    for (const start of starts.slice(0, options.headaches)) await post('/health/symptoms', { name: 'Headache', startedOn: { value: day(start, 25), precision: 'DAY' } });
    return { id: created.userId, auth, consent, post };
  };

  /** A synthetic relationship, taken as far as `upTo`. */
  const relationship = async (name: string, upTo: 'DRAFT' | 'IN_REVIEW' | 'APPROVED', minimum: number | null = null, analyses?: unknown[]) => {
    const key = `e2e-m114-${name}-${run}`;
    const source = (await http().post('/staff/governance/evidence-sources').set(staffBearer(author.token)).send({
      type: 'CLINICAL_GUIDELINE', title: `Synthetic ${randomUUID()}`, publisher: 'Synthetic Publisher', publicationYear: 2024, reason,
      assessment: { reliability: 'HIGH', relevance: 'MODERATE', applicability: 'Synthetic', nextAssessmentDue: '2028-01-01' },
    }).expect(201)).body as { id: string };
    const rule = (await http().post('/staff/governance/rules').set(staffBearer(author.token)).send({
      key, kind: 'RELATIONSHIP', healthDomains: ['migraine'], analyticalPurpose: 'Synthetic analyses', requiredInputs: ['cycles', of], method: 'Synthetic', rationale: 'Synthetic',
      limitations: 'Synthetic', reason, evidenceSourceIds: [source.id],
      parameters: { schema: 'cxi-relationship/1', features: [{ type: 'cycle-position', of }], ...(minimum === null ? {} : { minimumEvents: minimum }), analyses: analyses ?? [{ type: 'frequency', of, per: 'cycle' }, { type: 'over-time', of, per: 'cycle', measure: 'count' }], ...(analyses ? { episodeFreeDays: 1 } : {}) },
    }).expect(201)).body as { id: string; versions: Array<{ id: string }> };
    const act = (who: TestStaff, action: string, body: object) => http().post(`/staff/governance/rules/${rule.id}/versions/${rule.versions[0].id}/${action}`).set(staffBearer(who.token)).send(body).expect(200);
    if (upTo !== 'DRAFT') await act(author, 'submit', { reason });
    if (upTo === 'APPROVED') await act(approver, 'approve', { reason, nextReviewDueOn: '2028-01-01' });
    return { key, sourceId: source.id, retire: () => act(approver, 'retire', { reason }) };
  };
  const stored = (userId: string, key: string) => prisma.finding.findMany({ where: { userId, analysisKey: RELATIONSHIP_ANALYSIS_KEY, subjectKey: key }, orderBy: { computedAt: 'asc' } });
  const written = async (her: { id: string }, key: string) => {
    const outcome = await compute.compute(her.id, RELATIONSHIP_ANALYSIS_KEY, slot(key));
    if (outcome.status !== 'WRITTEN') throw new Error(outcome.status);
    return outcome.findingId;
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    findings = app.get(RelationshipFindingService);
    compute = computingNow(app);
    await app.get(AnalysisRecalculationProcessor).worker.pause();
    const purpose = CONSENT_PURPOSES.CROSS_CONDITION_INTELLIGENCE;
    policyId = (await prisma.consentPolicy.create({
      data: { type: purpose.consentType, purposeKey: purpose.key, version: `e2e-${randomUUID()}`, title: `E2E ${purpose.title}`, summary: 'E2E policy.', policyText: 'E2E policy text.', status: ConsentPolicyStatus.ACTIVE, effectiveAt: new Date(Date.now() - 1_000) },
    })).id;
    author = await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'm114-author');
    approver = await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'm114-approver');
  }, 180_000);

  afterAll(async () => {
    void app.get(AnalysisRecalculationProcessor).worker.resume();
    // her findings pin the rule versions, so they go first
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await removeTestStaff(prisma);
    await prisma.consentPolicy.deleteMany({ where: { id: policyId } });
    await app.close();
  });

  it('writes nothing without an approved relationship, and gives no sign of one (G1)', async () => {
    const her = await account({ consent: true, headaches: 5 });
    const draft = await relationship('draft', 'DRAFT');
    const review = await relationship('review', 'IN_REVIEW');
    for (const key of [draft.key, review.key, 'no-such-relationship', '']) {
      expect(await compute.compute(her.id, RELATIONSHIP_ANALYSIS_KEY, slot(key))).toEqual({ status: 'NOT_APPLICABLE' });
    }
    const ran = await findings.refresh(her.id, today);
    expect(ran.map((item) => item.relationship)).not.toContain(draft.key);
    expect(ran.map((item) => item.relationship)).not.toContain(review.key);
    const listed = (await http().get('/health/findings?includeSuperseded=true').set(her.auth).expect(200)).body as Array<{ subjectKey: string }>;
    expect(JSON.stringify(listed)).not.toMatch(new RegExp(`e2e-m114-(draft|review)-${run}`));
  }, 120_000);

  it('writes nothing without her consent, without permission for an input, or below the relationship\'s minimum (G1)', async () => {
    const rule = await relationship('gates', 'APPROVED', 3);
    const without = await account({ consent: false, headaches: 5 });
    expect(await findings.refresh(without.id, today)).toEqual([]);
    expect((await compute.compute(without.id, RELATIONSHIP_ANALYSIS_KEY, slot(rule.key))).status).toBe('NOT_AUTHORIZED');

    const her = await account({ consent: true, headaches: 5 });
    const layer = app.get(CrossConditionDataLayer);
    const access = (await layer.permitted(her.id))!;
    const refused = vi.spyOn(layer, 'permitted').mockResolvedValue({
      domains: access.domains.filter((domain) => domain.key !== 'symptoms'),
      reports: access.reports.map((report) => (report.domain === 'symptoms' ? { ...report, status: 'DENIED' as const, reason: 'SCOPE_NOT_GRANTED' } : report)),
    });
    expect(await compute.compute(her.id, RELATIONSHIP_ANALYSIS_KEY, slot(rule.key))).toEqual({ status: 'NOT_APPLICABLE' });
    refused.mockRestore();

    const thin = await account({ consent: true, headaches: 2 });
    expect(await compute.compute(thin.id, RELATIONSHIP_ANALYSIS_KEY, slot(rule.key))).toEqual({ status: 'NOT_APPLICABLE' });
    for (const id of [without.id, her.id, thin.id]) expect(await stored(id, rule.key)).toEqual([]);
    // the same one with every gate met does write, so each refusal above came from its own gate
    await written(her, rule.key);
    await rule.retire();
  }, 180_000);

  it('stores the engine\'s own numbers with evidence that re-adds to them, and nothing about direction or cause (T1, R1)', async () => {
    const rule = await relationship('stored', 'APPROVED');
    const her = await account({ consent: true, headaches: 5 });
    // two entries she said are the same weight: nothing to do with headaches, so no part of this finding's evidence
    const weight = async () => ((await her.post('/health/measurements', { type: 'WEIGHT', value: 60, unit: 'kg', measuredOn: { value: '2025-02-01', precision: 'DAY' } })).body as { id: string }).id;
    const pair = [await weight(), await weight()];
    await her.post('/health/duplicates/decisions', { type: 'MEASUREMENT', recordIds: pair, choice: 'SAME_THING', keptId: pair[0] });
    expect(await findings.refresh(her.id, today)).toContainEqual({ relationship: rule.key, outcome: 'WRITTEN' });
    const [finding] = await stored(her.id, rule.key);
    const result = finding.result as { window: { from: string }; inputs: Array<{ name: string; inWindow: number }>; analyses: Array<{ status: string }> };
    expect(result.window.from).toBe('2025-01-01');
    expect(result.analyses.map((analysis) => analysis.status)).toEqual(['DONE', 'DONE']);
    expect(finding.consentPurpose).toBe('CROSS_CONDITION_INTELLIGENCE');
    const answer = (await http().get(`/health/findings/${finding.id}/evidence`).set(her.auth).expect(200)).body;
    expect(answer.supportingRecords.counts).toEqual({ [of]: 5 });
    expect(answer.supportingRecords.records.map((record: { table: string }) => record.table)).not.toContain('Measurement');
    expect(result.inputs.find((input) => input.name === of)!.inWindow).toBe(5);
    expect(countsOf(answer.supportingRecords.records.map((record: { role: 'COUNTED'; count: string; unit: number }) => record))).toEqual({ [of]: 5 });
    expect(answer.method.rules).toEqual([{ key: rule.key, kind: 'RELATIONSHIP', version: 1 }]);
    expect(answer.doesNotShow).toContain('NOT_A_CAUSE');
    expect(JSON.stringify(answer)).not.toMatch(/increas|decreas|improv|wors|caus(es|ed)|diagnos(ed|es)|p_value|interval_low/i);
    const other = await account({ consent: true, headaches: 0 });
    await http().get(`/health/findings/${finding.id}/evidence`).set(other.auth).expect(404);
    await rule.retire();
  }, 180_000);

  it('says nothing about a window of her cycle until she was logging away from it too (M11.5 R1, G4)', async () => {
    const gates = { coverage: { minOutsideShare: 0.05, minOutsideToInside: 0.25 }, halves: { minCycles: 2 } };
    const window = { daysBefore: 2, daysAfter: 2 };
    const rule = await relationship('gated', 'APPROVED', null, [
      { type: 'recurrence', of, window, atLeast: { cycles: 2, of: 3 }, ...gates },
      { type: 'exposure', of, window, alpha: 0.05, minEvents: 3, ...gates },
    ]);
    // headaches on the second day of each period and nothing else at all
    const her = await account({ consent: true, headaches: 0 });
    const starts = ['2025-01-29', '2025-02-26', '2025-03-26', '2025-04-23', '2025-05-21'];
    for (const start of starts) await her.post('/health/symptoms', { name: 'Headache', startedOn: { value: day(start, 1), precision: 'DAY' } });
    type Stored = { analyses: Array<{ status: string; reason?: string; result: Record<string, unknown> | null; limitations: string[] }> };
    const first = await written(her, rule.key);
    const before = await prisma.finding.findUniqueOrThrow({ where: { id: first } });
    expect((before.result as Stored).analyses.map((item) => [item.status, item.reason, item.result])).toEqual(Array(2).fill(['NOT_ENOUGH_DATA', 'LOGGING_NOT_SHOWN_OUTSIDE_WINDOW', null]));
    const answer = (await http().get(`/health/findings/${first}/evidence`).set(her.auth).expect(200)).body;
    expect(answer.missingInformation).toEqual(expect.arrayContaining([{ kind: 'NOTHING_RECORDED', code: 'LOGGING_NOT_SHOWN_OUTSIDE_WINDOW' }]));

    // she also records her weight through the rest of each cycle
    for (const start of starts) for (const offset of [9, 16]) await her.post('/health/measurements', { type: 'WEIGHT', value: 60, unit: 'kg', measuredOn: { value: day(start, offset), precision: 'DAY' } });
    const after = await prisma.finding.findUniqueOrThrow({ where: { id: await written(her, rule.key) } });
    const [count, test] = (after.result as Stored).analyses;
    expect(count).toMatchObject({ status: 'DONE', result: { kind: 'recurrence', cycles: 5, withEvent: 5, earlier: { cycles: 2, withEvent: 2 }, later: { cycles: 3, withEvent: 3 }, stated: true }, limitations: ['COUNTS_ONLY_WHAT_SHE_RECORDED', 'DESCRIBES_THE_PERIOD_ONLY', 'RULES_NOTHING_OUT'] });
    expect(test).toMatchObject({ status: 'DONE', result: { verdict: 'MORE_THAN_EXPECTED' } });
    expect(JSON.stringify(after.result)).not.toMatch(/diagnos|criteria|caus|effective/i);
    await rule.retire();
  }, 180_000);

  it('withdraws the verdict when only her later cycles show it, though the whole history does (M11.5 R7, G9)', async () => {
    const gates = { coverage: { minOutsideShare: 0.05, minOutsideToInside: 0.25 }, halves: { minCycles: 2 } };
    const window = { daysBefore: 2, daysAfter: 2 };
    const rule = await relationship('halves', 'APPROVED', null, [
      { type: 'recurrence', of, window, atLeast: { cycles: 2, of: 3 }, ...gates },
      { type: 'exposure', of, window, alpha: 0.05, minEvents: 2, ...gates },
    ]);
    const her = await account({ consent: true, headaches: 0 });
    const starts = ['2025-01-29', '2025-02-26', '2025-03-26', '2025-04-23', '2025-05-21'];
    for (const start of starts) for (const offset of [9, 16]) await her.post('/health/measurements', { type: 'WEIGHT', value: 60, unit: 'kg', measuredOn: { value: day(start, offset), precision: 'DAY' } });
    for (const start of starts.slice(2)) await her.post('/health/symptoms', { name: 'Headache', startedOn: { value: day(start, 1), precision: 'DAY' } });
    const finding = await prisma.finding.findUniqueOrThrow({ where: { id: await written(her, rule.key) } });
    const [count, test] = (finding.result as { analyses: Array<{ result: Record<string, unknown>; limitations: string[] }> }).analyses;
    expect(count.result).toMatchObject({ earlier: { cycles: 2, withEvent: 0 }, later: { cycles: 3, withEvent: 3 }, stated: false });
    expect(test.result).toMatchObject({ verdict: 'NOT_SEEN_IN_BOTH_HALVES' });
    expect(test.limitations).toContain('RULES_NOTHING_OUT');
    // both ran with enough to say and neither found a clear difference: shown as checked (M11.5 G12)
    expect([count, test].map((item) => (item as { checked?: string }).checked)).toEqual(['NO_CLEAR_DIFFERENCE', 'NO_CLEAR_DIFFERENCE']);
    await rule.retire();
  }, 180_000);

  it('makes a new version when her records change, and is removed with her derived results (H2, P2)', async () => {
    const rule = await relationship('history', 'APPROVED');
    const her = await account({ consent: true, headaches: 4 });
    const old = await written(her, rule.key);
    await her.post('/health/symptoms', { name: 'Headache', startedOn: { value: '2025-05-12', precision: 'DAY' } });
    expect((await prisma.finding.findUniqueOrThrow({ where: { id: old } })).status).toBe('STALE');
    expect((await app.get(RecalculationService).recalculate(old)).status).toBe('RECALCULATED');
    expect((await stored(her.id, rule.key)).map((row) => row.status)).toEqual(['SUPERSEDED', 'CURRENT']);
    await http().post(`/consent/${her.consent}/withdraw`).set(her.auth).expect(201);
    expect(await findings.refresh(her.id, today)).toEqual([]);
    await http().delete('/data-rights/derived/CROSS_CONDITION_INTELLIGENCE').set(her.auth).expect(200);
    expect([await prisma.finding.count({ where: { userId: her.id } }), await prisma.findingEvidence.count({ where: { userId: her.id } })]).toEqual([0, 0]);
    await rule.retire();
  }, 180_000);

  it('is no longer listed or answered for once the relationship is retired or its source is, and stays in her export (G1)', async () => {
    const retired = await relationship('retired', 'APPROVED');
    const sourced = await relationship('sourced', 'APPROVED');
    const her = await account({ consent: true, headaches: 5 });
    const ids = [await written(her, retired.key), await written(her, sourced.key)];
    const listed = async () => ((await http().get('/health/findings').set(her.auth).expect(200)).body as Array<{ id: string }>).map((row) => row.id);
    expect(await listed()).toEqual(expect.arrayContaining(ids));
    await retired.retire();
    await http().post(`/staff/governance/evidence-sources/${sourced.sourceId}/retire`).set(staffBearer(author.token)).send({ reason }).expect(200);
    expect((await listed()).filter((id) => ids.includes(id))).toEqual([]);
    for (const id of ids) {
      for (const path of ['', '/evidence', '/history']) await http().get(`/health/findings/${id}${path}`).set(her.auth).expect(404);
    }
    const exported = (await app.get(FindingsDataRightsService).exportFor(her.id)).findings.map((row) => row.id);
    expect(exported).toEqual(expect.arrayContaining(ids));
    for (const key of [retired.key, sourced.key]) expect(await compute.compute(her.id, RELATIONSHIP_ANALYSIS_KEY, slot(key))).toEqual({ status: 'NOT_APPLICABLE' });
    // and what she can no longer see listed she can still remove
    await http().post(`/consent/${her.consent}/withdraw`).set(her.auth).expect(201);
    await http().delete('/data-rights/derived/CROSS_CONDITION_INTELLIGENCE').set(her.auth).expect(200);
    expect(await prisma.finding.count({ where: { userId: her.id } })).toBe(0);
  }, 180_000);
});
