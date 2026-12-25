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
 * The cost of one dataset (M11.1 plan D10, D14): a synthetic ten-year history of about 20,000 records, built through the real
 * database. The bounds are generous, so that only a change of an order of magnitude fails; the measured figures are printed
 * and recorded in the stage record.
 */
describe('Cross-condition data layer: cost of a long history (e2e, M11.1 Stage D)', () => {
  const WINDOW = { from: '2016-07-01', to: '2026-06-30' };
  const START = Date.UTC(2016, 6, 1);
  const DAY = 86_400_000;
  const DAYS = 3650;

  let app: INestApplication;
  let prisma: PrismaService;
  let layer: CrossConditionDataLayer;
  let userId: string;
  let policyId: string;
  let total = 0;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    layer = app.get(CrossConditionDataLayer);
    const purpose = CONSENT_PURPOSES.CROSS_CONDITION_INTELLIGENCE;
    policyId = (await prisma.consentPolicy.create({
      data: {
        type: purpose.consentType, purposeKey: purpose.key, version: `e2e-${randomUUID()}`, title: `E2E ${purpose.title}`, summary: 'E2E policy.', policyText: 'E2E policy text.',
        status: ConsentPolicyStatus.ACTIVE, effectiveAt: new Date(Date.now() - 1_000),
      },
    })).id;
    const created = await createVerifiedAccount(app, prisma);
    userId = created.userId;
    const token = (await login(app, created)).accessToken;
    await request(app.getHttpServer()).post('/consent/grant').set({ Authorization: `Bearer ${token}` }).send({ policyId, accepted: true }).expect(201);

    const p = { userId, ...WORKFLOW_PROVENANCE.patientStructuredEntry };
    const onDay = (i: number) => new Date(START + i * DAY);
    const instant = (i: number) => new Date(START + i * DAY + 9 * 3_600_000);
    const medication = await prisma.medication.create({ data: { ...p, name: 'Synthetic medication', startedOn: onDay(0), startedPrecision: 'DAY' } });
    const insert = async (count: number, make: (i: number) => object, model: 'measurement' | 'symptomEntry' | 'medicationDoseLog' | 'reproductiveObservation' | 'healthEvent' | 'cycleRecord') => {
      const delegate = prisma[model] as unknown as { createMany(args: { data: object[] }): Promise<{ count: number }> };
      for (let from = 0; from < count; from += 1000) {
        total += (await delegate.createMany({ data: Array.from({ length: Math.min(1000, count - from) }, (_, k) => make(from + k)) })).count;
      }
    };
    await insert(7300, (i) => ({ ...p, type: 'WEIGHT', value: `${55 + (i % 20)}.5`, unit: 'kg', unitCode: 'kg', unitMapping: 'EXACT', measuredAt: instant(i % DAYS), measuredPrecision: 'DATETIME', measuredTimeZone: 'Asia/Kolkata', measuredTimeZoneSource: 'REQUEST' }), 'measurement');
    await insert(5500, (i) => ({ ...p, name: 'Headache', termVocabulary: 'symptom', termCode: 'HEADACHE', termDisplay: 'Headache', termVersion: 1, termMapping: 'MAPPED', startedOn: onDay(i % DAYS), startedPrecision: 'DAY' }), 'symptomEntry');
    await insert(5000, (i) => ({ ...p, medicationId: medication.id, status: 'TAKEN', takenAt: instant(i % DAYS), recordedAt: instant(i % DAYS) }), 'medicationDoseLog');
    await insert(1800, (i) => ({ ...p, type: 'BASAL_BODY_TEMPERATURE', observedOn: onDay(i * 2), numericValue: '36.5', temperatureUnit: 'CELSIUS' }), 'reproductiveObservation');
    await insert(300, (i) => ({ ...p, type: 'APPOINTMENT', title: 'Synthetic', occurredOn: onDay(i * 12), occurredPrecision: 'DAY' }), 'healthEvent');
    await insert(125, (i) => ({ ...p, periodStart: onDay(i * 29), periodEnd: onDay(i * 29 + 4) }), 'cycleRecord');
  }, 300_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.consentPolicy.deleteMany({ where: { id: policyId } });
    await app.close();
  }, 120_000);

  it('builds a ten-year dataset of about 20,000 records in seconds, without cutting it', async () => {
    const timings: number[] = [];
    let size = 0;
    let entries = 0;
    let heapGrowth = 0;
    for (let run = 0; run < 3; run += 1) {
      const heapBefore = process.memoryUsage().heapUsed;
      const started = performance.now();
      const result = await layer.build(userId, WINDOW, '2026-07-01');
      timings.push(performance.now() - started);
      heapGrowth = Math.max(heapGrowth, process.memoryUsage().heapUsed - heapBefore);
      if (result.status !== 'OK') throw new Error('refused');
      expect(result.dataset.quality.truncated).toBe(false);
      entries = result.dataset.observations.length + result.dataset.spans.length;
      size = JSON.stringify(result.dataset).length;
    }
    expect(total).toBe(20_025);
    expect(entries).toBe(total + 1); // and the medication course
    process.stdout.write(`CXI-PERF records=${total} entries=${entries} build_ms=${timings.map(Math.round).join('/')} dataset_mb=${(size / 1e6).toFixed(1)} heap_growth_mb=${Math.round(heapGrowth / 1e6)}\n`);
    expect(Math.min(...timings)).toBeLessThan(10_000);
  }, 120_000);
});
