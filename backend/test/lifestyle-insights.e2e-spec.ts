import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentPolicyStatus } from '../src/generated/prisma/client.js';
import { CONSENT_PURPOSES } from '../src/modules/consent/consent-purposes.js';
import { CrossConditionDataLayer } from '../src/modules/cross-condition/cross-condition-data-layer.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * H1 (ADR-117): her sleep, activity and wellbeing records reach the cross-condition engine only under her own, separate choice, as controlled
 * columns without notes. Real database, real consent and access decisions; synthetic data only.
 */
describe('Lifestyle records in the cross-condition engine (e2e, H1 stages A and B)', () => {
  const WINDOW = { from: '2026-01-01', to: '2026-12-31' };
  const TODAY = '2026-12-12';
  const SENTINEL = 'LIFESTYLE-SENTINEL-NEVER-READ';
  const p = WORKFLOW_PROVENANCE.patientStructuredEntry;

  let app: INestApplication;
  let prisma: PrismaService;
  let layer: CrossConditionDataLayer;
  let her: { userId: string; token: string };
  const users: string[] = [];
  const policies: Record<string, string> = {};
  const consents: Record<string, string> = {};
  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const grant = async (purpose: string) => {
    consents[purpose] = ((await http().post('/consent/grant').set(bearer(her.token)).send({ policyId: policies[purpose], accepted: true }).expect(201)).body as { id: string }).id;
  };
  const withdraw = async (purpose: string) => {
    await http().post(`/consent/${consents[purpose]}/withdraw`).set(bearer(her.token)).send({}).expect((response) => expect([200, 201]).toContain(response.status));
  };
  const lifestyleReports = async () => {
    const result = await layer.extract(her.userId, WINDOW, TODAY);
    if (result.status !== 'OK') throw new Error(JSON.stringify(result));
    return Object.fromEntries(result.domains.filter((domain) => ['sleep', 'activity', 'wellbeing-check-ins'].includes(domain.report.domain)).map((domain) => [domain.report.domain, domain]));
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    layer = app.get(CrossConditionDataLayer);
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    her = { userId: created.userId, token: (await login(app, created)).accessToken };
    for (const key of ['CROSS_CONDITION_INTELLIGENCE', 'LIFESTYLE_INSIGHTS'] as const) {
      const purpose = CONSENT_PURPOSES[key];
      const policy = await prisma.consentPolicy.create({
        data: {
          type: purpose.consentType, purposeKey: purpose.key, version: `e2e-${randomUUID()}`, title: `E2E ${purpose.title}`, summary: 'E2E policy.', policyText: 'E2E policy text.',
          status: ConsentPolicyStatus.ACTIVE, effectiveAt: new Date(Date.now() - 1_000),
        },
      });
      policies[key] = policy.id;
    }
    const make = (model: string, data: object) => (prisma as unknown as Record<string, { create(args: { data: object }): Promise<{ id: string }> }>)[model].create({ data: { userId: her.userId, ...p, ...data } });
    await make('sleepEntry', { startedOn: new Date('2026-03-01'), startedPrecision: 'DAY', durationMinutes: 330, quality: 'POOR', note: SENTINEL });
    await make('activityEntry', { name: SENTINEL, termMapping: 'UNMAPPED', startedOn: new Date('2026-03-02'), startedPrecision: 'DAY', durationMinutes: 40, effort: 'MODERATE', note: SENTINEL });
    await make('wellbeingCheckIn', { kind: 'STRESS', stressLevel: 'HIGH', occurredOn: new Date('2026-03-03'), occurredPrecision: 'DAY', note: SENTINEL });
    await make('wellbeingCheckIn', { kind: 'MOOD', rating: 2, occurredOn: new Date('2026-03-04'), occurredPrecision: 'DAY', note: SENTINEL });
  }, 120_000);

  afterAll(async () => {
    try {
      if (prisma) {
        await prisma.user.deleteMany({ where: { id: { in: users } } });
        await prisma.consentPolicy.deleteMany({ where: { id: { in: Object.values(policies) } } });
      }
    } finally {
      await app?.close();
    }
  });

  it('with only the cross-condition consent, names her lifestyle domains as refused and reads none of them', async () => {
    await grant('CROSS_CONDITION_INTELLIGENCE');
    const domains = await lifestyleReports();
    for (const key of ['sleep', 'activity', 'wellbeing-check-ins']) expect(domains[key].report, key).toMatchObject({ status: 'DENIED', read: 0, kept: 0 });
    expect(JSON.stringify(domains)).not.toContain(SENTINEL);
  });

  it('with her own separate choice, reads them as controlled columns only, and no note or name ever travels', async () => {
    await grant('LIFESTYLE_INSIGHTS');
    const domains = await lifestyleReports();
    expect(domains.sleep.report).toMatchObject({ status: 'READ', kept: 1 });
    expect(domains.activity.report).toMatchObject({ status: 'READ', kept: 1 });
    expect(domains['wellbeing-check-ins'].report).toMatchObject({ status: 'READ', kept: 2 });
    expect(JSON.stringify(domains)).not.toContain(SENTINEL);
    expect(domains.sleep.records[0]).toMatchObject({ kind: 'sleep.poor', quantity: { original: { value: '330' } } });
    expect(domains['wellbeing-check-ins'].records.map((record) => record.kind).sort()).toEqual(['wellbeing.mood', 'wellbeing.stress-high']);
    const built = await layer.build(her.userId, WINDOW, TODAY);
    if (built.status !== 'OK') throw new Error('refused');
    expect(JSON.stringify(built.dataset)).not.toContain(SENTINEL);
    expect(built.dataset.observations.filter((item) => ['sleep', 'activity', 'wellbeing-check-ins'].includes(item.domain))).toHaveLength(4);
  });

  it('stops reading them again as soon as she withdraws that one choice, and still reads the rest of her records', async () => {
    await withdraw('LIFESTYLE_INSIGHTS');
    const result = await layer.extract(her.userId, WINDOW, TODAY);
    if (result.status !== 'OK') throw new Error(JSON.stringify(result));
    for (const key of ['sleep', 'activity', 'wellbeing-check-ins']) expect(result.domains.find((domain) => domain.report.domain === key)!.report, key).toMatchObject({ status: 'DENIED', read: 0 });
    expect(result.domains.find((domain) => domain.report.domain === 'cycles')!.report.status).toBe('READ');
  });

  it('reads nothing at all, lifestyle included, when the cross-condition consent is withdrawn, even with her lifestyle choice in force', async () => {
    await grant('LIFESTYLE_INSIGHTS');
    await withdraw('CROSS_CONDITION_INTELLIGENCE');
    expect(await layer.extract(her.userId, WINDOW, TODAY)).toMatchObject({ status: 'NOT_AUTHORIZED' });
  });
});
