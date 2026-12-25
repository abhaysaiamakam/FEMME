import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentPolicyStatus } from '../src/generated/prisma/client.js';
import { CONSENT_PURPOSES } from '../src/modules/consent/consent-purposes.js';
import { CrossConditionDataLayer } from '../src/modules/cross-condition/cross-condition-data-layer.service.js';
import { datasetProblems } from '../src/modules/cross-condition/dataset-validation.js';
import type { CxiDataset, Observation, Span, TimePoint } from '../src/modules/cross-condition/dataset.types.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { codeLabTest } from '../src/modules/laboratory-results/lab-test-coding.js';
import { codeUnit } from '../src/modules/units/unit-coding.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';

/**
 * The golden scenarios of M11.1 (plan §5, CXI-002, CXI-020, CXI-021, TML-019): records made through the application's own
 * writers (the laboratory rows as confirming a document makes them), then the whole dataset compared with a file written
 * by hand. It also checks that two consenting people never see each other's records. Nothing here analyses anything:
 * whether migraines cluster in a cycle window is M11.2 and later.
 */
describe('Cross-condition data layer: golden scenarios (e2e, M11.1 Stage D)', () => {
  const WINDOW = { from: '2026-01-01', to: '2026-06-30' };
  const expected = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/cross-condition-golden.json'), 'utf8')) as Record<string, { observations: string[]; spans: string[] }>;

  let app: INestApplication;
  let prisma: PrismaService;
  let layer: CrossConditionDataLayer;
  const users: string[] = [];
  let policyId: string;
  type Her = { userId: string; auth: { Authorization: string } };
  let first: Her;
  let second: Her;

  const http = () => request(app.getHttpServer());
  const post = async (her: Her, path: string, body: object) => (await http().post(path).set(her.auth).send(body).expect(201)).body as { id: string };
  const day = (value: string) => ({ value, precision: 'DAY' });
  const at = (value: string) => ({ value, precision: 'DATETIME', timeZone: 'Asia/Kolkata' });

  const account = async (): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const her = { userId: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
    await http().post('/consent/grant').set(her.auth).send({ policyId, accepted: true }).expect(201);
    return her;
  };

  const lab = (her: Her, testName: string, value: string, unit: string, range: string | null, dates: object) =>
    prisma.laboratoryResult.create({
      data: {
        userId: her.userId, ...WORKFLOW_PROVENANCE.patientStructuredEntry, testName, ...codeLabTest(testName), value, unit, ...codeUnit(unit), referenceRange: range, ...dates,
      },
    });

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

    // Scenario 1: PCOS and migraine, cycles, a medication, measurements, laboratory results, and sleep (which is not read).
    first = await account();
    const pcos = await post(first, '/health/conditions', { name: 'PCOS', status: 'ACTIVE', diagnosedOn: { value: '2021', precision: 'YEAR' } });
    const migraine = await post(first, '/health/conditions', { name: 'Migraine', status: 'ACTIVE', diagnosedOn: { value: '2023-06', precision: 'MONTH' } });
    await post(first, '/health/cycles', { periodStart: '2026-01-03', periodEnd: '2026-01-07', bleedingIntensity: 'MEDIUM' });
    await post(first, '/health/cycles', { periodStart: '2026-02-05', periodEnd: '2026-02-09', bleedingIntensity: 'MEDIUM' });
    await post(first, '/health/cycles', { periodStart: '2026-03-12' });
    await post(first, '/health/symptoms', { name: 'Headache', severity: 'SEVERE', painScore: 7, conditionId: migraine.id, startedOn: at('2026-01-02T18:30:00+05:30') });
    await post(first, '/health/symptoms', { name: 'headaches', severity: 'MODERATE', painScore: 5, conditionId: migraine.id, startedOn: day('2026-02-04') });
    // half past midnight in India is still the previous day in UTC: her civil day is the 10th
    await post(first, '/health/symptoms', { name: 'Headache', conditionId: migraine.id, startedOn: at('2026-03-10T00:30:00+05:30') });
    await post(first, '/health/symptoms', { name: 'period cramps', startedOn: day('2026-02-05') });
    const metformin = await post(first, '/health/medications', { name: 'Metformin', doseAmount: '500', doseUnit: 'mg', routeCode: 'ORAL', conditionId: pcos.id, status: 'ACTIVE', startedOn: day('2025-11-01') });
    await post(first, `/health/medications/${metformin.id}/doses`, { status: 'TAKEN', takenAt: '2026-02-04T08:00:00+05:30' });
    await post(first, '/health/measurements', { type: 'WEIGHT', value: 150, unit: 'lbs', measuredOn: day('2026-02-01') });
    await post(first, '/health/measurements', { type: 'BLOOD_GLUCOSE', value: 99, unit: 'mg/dL', measuredAt: '2026-02-01T03:00:00.000Z' });
    await post(first, '/health/reproductive-observations', { type: 'BASAL_BODY_TEMPERATURE', observedOn: '2026-02-20', numericValue: 36.5, temperatureUnit: 'CELSIUS', measurementMethod: 'ORAL' });
    await post(first, '/health/sleep', { startedAt: '2026-01-01T17:00:00.000Z', endedAt: '2026-01-01T22:00:00.000Z' });
    const collected = { collectedOn: new Date('2026-02-10'), collectedPrecision: 'DAY' };
    await lab(first, 'TSH', '2.4', 'mIU/L', '0.4 - 4.0', collected);
    await lab(first, 'Fasting glucose', '99', 'mg/dL', null, collected);
    await lab(first, 'T3', '1.2', 'ng/mL', null, { collectedPrecision: 'UNKNOWN', reportedOn: new Date('2026-02-12'), reportedPrecision: 'DAY' });

    // Scenario 2: partial and unknown dates, and words no vocabulary holds.
    second = await account();
    await post(second, '/health/conditions', { name: 'Something unusual', status: 'ACTIVE', diagnosedOn: { value: null, precision: 'UNKNOWN' } });
    await post(second, '/health/conditions', { name: 'thyroid', status: 'RESOLVED', diagnosedOn: { value: '2019', precision: 'YEAR' } });
    await post(second, '/health/symptoms', { name: 'odd pulling feeling', startedOn: { value: '2026-02', precision: 'MONTH' } });
    await post(second, '/health/symptoms', { name: 'clustering attacks', startedOn: { value: null, precision: 'UNKNOWN' } });
    await post(second, '/health/measurements', { type: 'OTHER', value: 3, unit: 'stone', measuredOn: { value: '2026-04', precision: 'MONTH' } });
    await post(second, '/health/profile/me/allergies', { substance: 'Latex', category: 'LATEX', assertion: 'SUSPECTED' });
    await post(second, '/health/profile/me/family-history', { relative: 'MOTHER', conditionText: 'diabetes' });
  }, 120_000);

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.consentPolicy.deleteMany({ where: { id: policyId } });
    await app.close();
  });

  const when = (time: TimePoint | null | undefined): string => {
    if (!time) return '-';
    if (time.precision === 'DATETIME') return `${time.day}@${time.zone}`;
    return String(time.day ?? time.month ?? time.year);
  };
  const head = (item: Observation | Span) => `${item.domain} ${item.kind} "${item.label}" code=${item.code ? `${item.code.code}${item.code.external ? `/${item.code.external.code}` : ''}` : '-'}`;
  const tail = (item: Observation | Span) => `{${Object.entries(item.qualifiers).map(([key, value]) => `${key}=${value}`).join(',')}} [${item.flags.join(',')}]`;
  const quantity = (item: Observation) => {
    if (!item.quantity) return '-';
    const { original, canonical } = item.quantity;
    return `${original.value} ${original.unit} = ${canonical ? `${canonical.value} ${canonical.unit}` : '-'}`;
  };
  const shown = (dataset: CxiDataset) => ({
    observations: dataset.observations.map((item) => `${head(item)} q=${quantity(item)} c=${item.category ?? '-'} t=${when(item.time)} ${tail(item)}`).sort(),
    spans: dataset.spans.map((item) => `${head(item)} c=${item.category ?? '-'} ${when(item.start)}..${when(item.end)} ${tail(item)}`).sort(),
  });
  const build = async (her: Her, evaluationDate: string) => {
    const result = await layer.build(her.userId, WINDOW, evaluationDate);
    if (result.status !== 'OK') throw new Error(JSON.stringify(result));
    expect(datasetProblems(result.dataset)).toEqual([]);
    return result.dataset;
  };

  it('PCOS with migraine: the whole dataset is the one written by hand', async () => {
    const dataset = await build(first, '2026-07-01');
    expect(shown(dataset)).toEqual(expected.pcosMigraine);
    // the links that a later analysis will follow are kept: every headache points at the migraine condition
    const migraine = dataset.spans.find((item) => item.label === 'Migraine')!;
    for (const item of dataset.observations.filter((entry) => entry.label === 'Headache')) expect(item.links.conditionId).toBe(migraine.source.id);
  });

  it('sleep she recorded is not read, and the dataset says so', async () => {
    const dataset = await build(first, '2026-07-01');
    expect(dataset.quality.domains.find((item) => item.domain === 'sleep')).toMatchObject({ status: 'DENIED', read: 0 });
    expect(JSON.stringify(dataset)).not.toContain('2026-01-01T17');
  });

  it('partial dates and unmapped words: nothing is given a day or a code it does not have', async () => {
    // evaluated on the last day of the window, so an ongoing condition with no date can be said to be there
    const dataset = await build(second, '2026-06-30');
    expect(shown(dataset)).toEqual(expected.partialAndUnmapped);
    expect(dataset.quality.placement.symptoms.unusableDate).toBe(1);
    expect(dataset.quality.placement.conditions).toMatchObject({ included: 1, outsideWindow: 1 });
  });

  it('two consenting people never see each other: no record, identifier or word crosses over', async () => {
    const a = await build(first, '2026-07-01');
    const b = await build(second, '2026-06-30');
    const idsOf = (dataset: CxiDataset) => new Set([...dataset.observations, ...dataset.spans].map((item) => item.source.id));
    for (const id of idsOf(a)) expect(idsOf(b).has(id)).toBe(false);
    expect(JSON.stringify(a)).not.toMatch(/Latex|diabetes|odd pulling|Something unusual|stone/);
    // "MigraineEpisode" is the name of a table every dataset reports reading (M11.5 G5), not a word of the other person's
    expect(JSON.stringify(b)).not.toMatch(/Metformin|Migraine(?!Episode)|PCOS|Headache|TSH/);
  });
});
