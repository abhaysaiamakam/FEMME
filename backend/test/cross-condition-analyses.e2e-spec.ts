import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentPolicyStatus, StaffRole } from '../src/generated/prisma/client.js';
import { CONSENT_PURPOSES } from '../src/modules/consent/consent-purposes.js';
import { CrossConditionServiceClient } from '../src/modules/cross-condition/relationship/analysis-service-client.js';
import { IntelligenceClient } from '../src/modules/reproductive-analysis/intelligence-client.js';
import { ReproductiveAnalysisModule } from '../src/modules/reproductive-analysis/reproductive-analysis.module.js';
import { CrossConditionFeatureEngine, type AnalysisResult, type FeatureRun } from '../src/modules/cross-condition/relationship/feature-engine.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/**
 * M11.3 Stage C from end to end: her records, a **synthetic** relationship approved by two staff that declares its analyses,
 * real consent, and the real intelligence service. No number here is clinical.
 */
describe('Cross-condition analyses with the intelligence service (e2e, M11.3 Stage C)', () => {
  const WINDOW = { from: '2025-01-01', to: '2025-06-30' };
  const TODAY = new Date().toISOString().slice(0, 10);
  const run = randomUUID().slice(0, 8);
  const key = `e2e-m113-${run}`;
  const reason = 'M11.3 e2e synthetic fixture';
  const SENTINEL = 'CXI-SENTINEL-WORDING';

  let app: INestApplication;
  let prisma: PrismaService;
  let engine: CrossConditionFeatureEngine;
  let userId: string;
  let policyId: string;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    engine = app.get(CrossConditionFeatureEngine);
    const purpose = CONSENT_PURPOSES.CROSS_CONDITION_INTELLIGENCE;
    policyId = (await prisma.consentPolicy.create({
      data: {
        type: purpose.consentType, purposeKey: purpose.key, version: `e2e-${randomUUID()}`, title: `E2E ${purpose.title}`, summary: 'E2E policy.', policyText: 'E2E policy text.',
        status: ConsentPolicyStatus.ACTIVE, effectiveAt: new Date(Date.now() - 1_000),
      },
    })).id;
    const created = await createVerifiedAccount(app, prisma);
    userId = created.userId;
    const auth = { Authorization: `Bearer ${(await login(app, created)).accessToken}` };
    await http().post('/consent/grant').set(auth).send({ policyId, accepted: true }).expect(201);
    const post = (path: string, body: object) => http().post(path).set(auth).send(body).expect(201);
    // five whole cycles of 28 days from 1 January 2025, the sixth open
    const starts = ['2025-01-01', '2025-01-29', '2025-02-26', '2025-03-26', '2025-04-23', '2025-05-21'];
    const plus = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    for (const start of starts) await post('/health/cycles', { periodStart: start, periodEnd: plus(start, 4) });
    // in each of the five whole cycles, one two-day headache in the last days before the next period
    for (const start of starts.slice(0, 5)) {
      for (const offset of [25, 26]) await post('/health/symptoms', { name: 'Headache', description: SENTINEL, startedOn: { value: plus(start, offset), precision: 'DAY' } });
    }
    const medicine = (await post('/health/medications', { name: `Medicine ${SENTINEL}`, status: 'ACTIVE', startedOn: { value: '2025-01-01', precision: 'DAY' } })).body as { id: string };
    // one, two, three, four and five doses in the five cycles
    for (const [index, start] of starts.slice(0, 5).entries()) {
      for (let dose = 0; dose <= index; dose += 1) await post(`/health/medications/${medicine.id}/doses`, { status: 'TAKEN', takenAt: `${plus(start, 2 + 2 * dose)}T09:00:00Z` });
    }

    const author: TestStaff = await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'm113-author');
    const approver: TestStaff = await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'm113-approver');
    const source = (await http().post('/staff/governance/evidence-sources').set(staffBearer(author.token)).send({
      type: 'CLINICAL_GUIDELINE', title: `Synthetic ${randomUUID()}`, publisher: 'Synthetic Publisher', publicationYear: 2024, reason,
      assessment: { reliability: 'HIGH', relevance: 'MODERATE', applicability: 'Synthetic', nextAssessmentDue: '2028-01-01' },
    }).expect(201)).body as { id: string };
    const of = 'symptoms.headache';
    const rule = (await http().post('/staff/governance/rules').set(staffBearer(author.token)).send({
      key, kind: 'RELATIONSHIP', healthDomains: ['migraine'], analyticalPurpose: 'Synthetic analyses', requiredInputs: ['cycles', of, 'medication-doses'], method: 'Synthetic', rationale: 'Synthetic',
      limitations: 'Synthetic', reason, evidenceSourceIds: [source.id],
      parameters: { schema: 'cxi-relationship/1', features: [{ type: 'cycle-position', of }], episodeFreeDays: 1, analyses: [
        { type: 'exposure', of, window: { phase: 'LUTEAL', lutealDays: 7 }, alpha: 0.05, minEvents: 3, coverage: { minOutsideShare: 0.05, minOutsideToInside: 0.25 }, halves: { minCycles: 2 } },
        { type: 'frequency', of, per: 'cycle' },
        { type: 'over-time', of, per: 'cycle', measure: 'count' },
        { type: 'together', first: of, second: 'medication-doses', per: 'cycle', minPairs: 3 },
        { type: 'baseline', of: 'medication-doses', per: 'cycle', measure: 'count', recentPeriods: 1, spreadMultiple: 1, minSpread: 0, minHistory: 3, minRecent: 1 },
      ] },
    }).expect(201)).body as { id: string; versions: Array<{ id: string }> };
    const act = (who: TestStaff, action: string, body: object) => http().post(`/staff/governance/rules/${rule.id}/versions/${rule.versions[0].id}/${action}`).set(staffBearer(who.token)).send(body);
    await act(author, 'submit', { reason }).expect(200);
    await act(approver, 'approve', { reason, nextReviewDueOn: '2028-01-01' }).expect(200);
  }, 180_000);

  afterAll(async () => {
    try {
      if (prisma) {
        await removeTestStaff(prisma);
        await prisma.user.deleteMany({ where: { id: userId } });
        await prisma.consentPolicy.deleteMany({ where: { id: policyId } });
      }
    } finally {
      await app?.close();
    }
  });

  const mine = (result: FeatureRun) => {
    if (result.status !== 'OK') throw new Error(JSON.stringify(result));
    const item = result.results.find((entry) => entry.relationship.key === key)!;
    if (item.status !== 'RAN') throw new Error(JSON.stringify(item));
    return item;
  };
  const byType = (analyses: AnalysisResult[]) => Object.fromEntries(analyses.map((item) => [item.analysis.type, item]));

  it('the service answers every declared analysis; only the window test states a verdict', async () => {
    const result = await engine.compute(userId, WINDOW, TODAY);
    const found = byType(mine(result).analyses);
    expect(Object.values(found).map((item) => item.status)).toEqual(['DONE', 'DONE', 'DONE', 'DONE', 'DONE']);

    // five runs (one per cycle), all in the last 7 days before the next start: 35 of 140 days
    expect(found.exposure.result).toMatchObject({ verdict: 'MORE_THAN_EXPECTED', observed: 1, expected: 0.25 });
    expect(found.exposure).toMatchObject({ periods: 5, excludedCycles: 0, limitations: ['COUNTS_ONLY_WHAT_SHE_RECORDED', 'ASSUMES_SEPARATE_EPISODES'] });
    // the sample sizes travel with the verdict, and every result names the rule that declared it
    expect(found.exposure.sample).toEqual({ eventDays: 5, eventDaysInside: 5, days: 140, daysInside: 35 });
    for (const item of Object.values(found)) expect(item.rule).toEqual({ key, version: 1 });
    expect(found.frequency.sample).toBeNull();
    // plain counts are of days: a two-day headache is two days
    expect(found.frequency).toMatchObject({ unit: 'DAYS', result: { periods: 5, total: 10, mean: 2 } });
    expect(found['over-time'].result).toMatchObject({ points: 5, first: 2, last: 2, earlier_median: 2, later_median: 2 });
    expect(found.exposure.unit).toBe('EPISODES');
    // doses every other day are separate runs: earlier cycles 1,2,3,4 (median 2.5, spread 1), the fifth 5: above
    expect(found.baseline.result).toMatchObject({ usual: 2.5, spread: 1, positions: ['ABOVE_HER_USUAL'] });
    // headaches per cycle never vary, so there is no relationship to state
    expect(found.together.result).toEqual({ kind: 'pair', status: 'NOT_ENOUGH_DATA', pairs: 5, tau: null });
    for (const type of ['frequency', 'over-time', 'baseline', 'together']) {
      expect(found[type].limitations).toEqual(['COUNTS_ONLY_WHAT_SHE_RECORDED', 'DESCRIBES_THE_PERIOD_ONLY']);
      for (const field of ['verdict', 'p_value', 'interval_low', 'interval_high']) expect(found[type].result).not.toHaveProperty(field);
    }
    expect(JSON.stringify(result)).not.toContain(SENTINEL);
  });

  it('has its own client: the one M7.2 and M7.3 ask for by name is not it, and does not share its circuit', () => {
    const shared = app.get(IntelligenceClient, { strict: false });
    const own = app.get(CrossConditionServiceClient, { strict: false });
    expect(own).not.toBe(shared);
    expect(shared).not.toBeInstanceOf(CrossConditionServiceClient);
    expect(app.select(ReproductiveAnalysisModule).get(IntelligenceClient, { strict: true })).toBe(shared);
  });

  it('when the service cannot be reached, the analyses say unavailable and the features stand (D9)', async () => {
    const whole = mine(await engine.compute(userId, WINDOW, TODAY));
    const url = process.env.FEMME_INTELLIGENCE_URL;
    process.env.FEMME_INTELLIGENCE_URL = 'http://127.0.0.1:9';
    try {
      const without = mine(await engine.compute(userId, WINDOW, TODAY));
      expect(without.analyses.map((item) => [item.status, item.result])).toEqual(without.analyses.map(() => ['UNAVAILABLE', null]));
      expect(without.features).toEqual(whole.features);
    } finally {
      process.env.FEMME_INTELLIGENCE_URL = url;
    }
  }, 60_000);
});
