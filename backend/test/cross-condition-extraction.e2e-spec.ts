import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AuditAction, ConsentPolicyStatus } from '../src/generated/prisma/client.js';
import { CONSENT_PURPOSES } from '../src/modules/consent/consent-purposes.js';
import { CrossConditionDataLayer } from '../src/modules/cross-condition/cross-condition-data-layer.service.js';
import { datasetProblems } from '../src/modules/cross-condition/dataset-validation.js';
import { READABLE_DOMAINS, UNAVAILABLE_DOMAINS } from '../src/modules/cross-condition/domain-registry.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { seedEveryTable } from './helpers/every-table.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';

/**
 * Cross-condition data layer, Stage A (M11.1): who is read, what is read, what is left out. Real database, real consent
 * and access decisions, every table seeded (the same seed the export test uses), free text planted where it must not travel.
 */
describe('Cross-condition data layer: extraction (e2e, M11.1 Stage A)', () => {
  const WINDOW = { from: '2026-01-01', to: '2026-12-31' };
  const TODAY = '2026-12-12';
  const SENTINEL = 'CXI-SENTINEL-NEVER-READ';

  let app: INestApplication;
  let prisma: PrismaService;
  let layer: CrossConditionDataLayer;
  const users: string[] = [];
  const policies: string[] = [];
  let her: { userId: string; token: string };
  let other: { userId: string; token: string };
  let seeded: Awaited<ReturnType<typeof seedEveryTable>>;
  let consentId: string;
  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const p = WORKFLOW_PROVENANCE.patientStructuredEntry;

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { userId: created.userId, token: (await login(app, created)).accessToken };
  };
  const audits = (action: AuditAction, subjectId: string) => prisma.auditEvent.count({ where: { action, subjectId, resourceType: 'CROSS_CONDITION_DATASET' } });
  const idsOfAllTables = async (userId: string) => {
    const tables = await prisma.$queryRawUnsafe<Array<{ table_name: string }>>(
      `SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'userId'
         AND table_name IN (SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'id')`,
    );
    const ids = new Set<string>();
    for (const { table_name } of tables) {
      for (const row of await prisma.$queryRawUnsafe<Array<{ id: string }>>(`SELECT "id"::text AS id FROM "${table_name}" WHERE "userId" = $1`, userId)) ids.add(row.id);
    }
    return ids;
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    layer = app.get(CrossConditionDataLayer);
    her = await account();
    other = await account();
    seeded = await seedEveryTable(app, prisma, her.userId, other.userId, `her-${randomUUID().slice(0, 8)}`);
    await seedEveryTable(app, prisma, other.userId, her.userId, `other-${randomUUID().slice(0, 8)}`);

    // Free text that must never travel, planted in the columns the registry does not list.
    const make = (model: string, data: object) => (prisma as unknown as Record<string, { create(args: { data: object }): Promise<{ id: string }> }>)[model].create({ data: { userId: her.userId, ...p, ...data } });
    await make('symptomEntry', { name: 'Headache', description: SENTINEL, impact: SENTINEL, bodyLocation: SENTINEL, startedOn: new Date('2026-04-01'), startedPrecision: 'DAY' });
    await make('healthEvent', { type: 'APPOINTMENT', title: SENTINEL, description: SENTINEL, clinicianName: SENTINEL, facilityName: SENTINEL, occurredOn: new Date('2026-05-01'), occurredPrecision: 'DAY' });
    await make('measurement', { type: 'WEIGHT', value: '61.5', unit: 'kg', unitCode: 'kg', unitMapping: 'EXACT', measuredOn: new Date('2026-05-02'), measuredPrecision: 'DAY', metadata: { note: SENTINEL } });
    await make('cycleRecord', { periodStart: new Date('2026-06-01'), cycleNotes: SENTINEL });
    await make('medicalCondition', { name: 'PCOS', description: SENTINEL, diagnosedOn: new Date('2020-01-01'), diagnosedPrecision: 'YEAR' });
    await make('medication', { name: 'Metformin', instructions: SENTINEL, reasonText: SENTINEL, prescribedBy: SENTINEL, brandName: SENTINEL, strength: SENTINEL, dosage: SENTINEL, frequency: SENTINEL, route: SENTINEL });
    await make('familyHistoryEntry', { relative: 'MOTHER', conditionText: 'Diabetes', notes: SENTINEL, relativeDetail: SENTINEL });

    for (const purpose of [CONSENT_PURPOSES.CROSS_CONDITION_INTELLIGENCE]) {
      const policy = await prisma.consentPolicy.create({
        data: {
          type: purpose.consentType, purposeKey: purpose.key, version: `e2e-${randomUUID()}`, title: `E2E ${purpose.title}`, summary: 'E2E policy.', policyText: 'E2E policy text.',
          status: ConsentPolicyStatus.ACTIVE, effectiveAt: new Date(Date.now() - 1_000),
        },
      });
      policies.push(policy.id);
    }
  }, 180_000);

  afterAll(async () => {
    try {
      if (prisma) {
        await prisma.user.deleteMany({ where: { id: { in: users } } });
        await prisma.consentPolicy.deleteMany({ where: { id: { in: policies } } });
        await removeTestStaff(prisma);
      }
    } finally {
      await app?.close();
    }
  });

  it('refuses everything without consent, after one audited decision, and reads nothing', async () => {
    const before = await audits(AuditAction.ACCESS_DENIED, her.userId);
    const result = await layer.extract(her.userId, WINDOW, TODAY);
    expect(result).toMatchObject({ status: 'NOT_AUTHORIZED' });
    if (result.status !== 'NOT_AUTHORIZED') throw new Error('unreachable');
    expect(['CONSENT_NOT_GRANTED', 'NO_ACTIVE_POLICY']).toContain(result.reason);
    expect(result.domains.filter((domain) => domain.status === 'DENIED')).toHaveLength(READABLE_DOMAINS.length);
    expect(JSON.stringify(result)).not.toContain(SENTINEL);
    expect(await audits(AuditAction.ACCESS_DENIED, her.userId)).toBe(before + 1);
  });

  it('with consent, reads her permitted records and only the columns the registry lists', async () => {
    const policyId = policies[0];
    const granted = await http().post('/consent/grant').set(bearer(her.token)).send({ policyId, accepted: true }).expect(201);
    consentId = granted.body.id as string;

    const before = await audits(AuditAction.ACCESS_GRANTED, her.userId);
    const result = await layer.extract(her.userId, WINDOW, TODAY);
    expect(await audits(AuditAction.ACCESS_GRANTED, her.userId)).toBe(before + 1);
    if (result.status !== 'OK') throw new Error(JSON.stringify(result));

    const read = result.domains.filter((domain) => domain.report.status === 'READ');
    // her sleep, activity and wellbeing records need her own separate choice (H1, ADR-117; see lifestyle-insights.e2e-spec.ts): not given here
    expect(read.map((domain) => domain.report.domain).sort()).toEqual(READABLE_DOMAINS.filter((domain) => !domain.purpose).map((domain) => domain.key).sort());
    const withRows = read.filter((domain) => domain.rows.length > 0);
    expect(withRows.length).toBeGreaterThanOrEqual(12);
    for (const domain of read) {
      const columns = new Set(READABLE_DOMAINS.find((entry) => entry.key === domain.report.domain)!.columns);
      for (const row of domain.rows) for (const key of Object.keys(row)) expect(columns.has(key), `${domain.report.domain}.${key}`).toBe(true);
      expect(domain.report.kept).toBe(domain.rows.length);
    }
  });

  it('normalises every kept row: one record each, same order, with her weight in grams and her names as wording (Stage B)', async () => {
    const result = await layer.extract(her.userId, WINDOW, TODAY);
    if (result.status !== 'OK') throw new Error('refused');
    for (const domain of result.domains) {
      expect(domain.records.length, domain.report.domain).toBe(domain.rows.length);
      domain.records.forEach((record, index) => {
        expect(record.source.id).toBe(domain.rows[index].id);
        expect(record.source.table).toBe(domain.report.table);
        expect(record.domain).toBe(domain.report.domain);
      });
    }
    const records = result.domains.flatMap((domain) => domain.records);
    const weight = records.find((record) => record.kind === 'measurement.weight' && record.quantity?.original.value === '61.5');
    expect(weight?.quantity).toEqual({ original: { value: '61.5', unit: 'kg' }, canonical: { value: '61500', unit: 'g' } });
    const pcos = records.find((record) => record.kind === 'condition' && record.label === 'PCOS');
    expect(pcos?.code).toBeNull();
    expect(pcos?.flags.some((flag) => flag === 'UNMAPPED_TERM' || flag === 'LEGACY_UNCHECKED_TERM')).toBe(true);
    // nothing carries a code unless the stored reading gave one
    for (const record of records) if (record.code) expect(record.flags).not.toContain('UNMAPPED_TERM');
    expect(JSON.stringify(records)).not.toContain(SENTINEL);
  });

  it('builds the aligned dataset from her real records: placed in time, sound, fingerprinted, the same twice (Stage C)', async () => {
    const first = await layer.build(her.userId, WINDOW, TODAY);
    const second = await layer.build(her.userId, WINDOW, TODAY);
    if (first.status !== 'OK' || second.status !== 'OK') throw new Error('refused');
    expect(datasetProblems(first.dataset)).toEqual([]);
    expect(first.dataset.header.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(second.dataset.header.fingerprint).toBe(first.dataset.header.fingerprint);
    expect(second.dataset).toEqual(first.dataset);

    const { observations, spans, quality } = first.dataset;
    // the planted weight, symptom and appointment are placed on their own days; the year-only condition stays a year
    expect(observations.find((item) => item.kind === 'measurement.weight' && item.quantity?.original.value === '61.5')?.time).toEqual({ precision: 'DAY', day: '2026-05-02' });
    expect(observations.find((item) => item.kind === 'symptom' && item.label === 'Headache')?.time).toEqual({ precision: 'DAY', day: '2026-04-01' });
    expect(observations.find((item) => item.kind === 'health-event.appointment' && item.time?.precision === 'DAY' && item.time.day === '2026-05-01')).toBeDefined();
    const pcos = spans.find((item) => item.label === 'PCOS');
    expect(pcos?.start).toEqual({ precision: 'YEAR', year: 2020 });
    expect(pcos?.start).not.toHaveProperty('day');
    expect(pcos?.flags).toContain('COARSE_DATE');
    // the cycle that began on 1 June has no end date: its end is not recorded, not guessed
    expect(spans.find((item) => item.domain === 'cycles' && item.start?.precision === 'DAY' && item.start.day === '2026-06-01')?.flags).toContain('END_NOT_RECORDED');
    // everything that describes an event lies in the window; what she is, is kept whatever the window
    for (const item of observations.filter((entry) => entry.time && entry.domain !== 'profile')) {
      expect(item.time!.precision === 'DAY' || item.time!.precision === 'DATETIME' ? (item.time as { day: string }).day >= WINDOW.from && (item.time as { day: string }).day <= WINDOW.to : true).toBe(true);
    }
    expect(quality.truncated).toBe(false);
    expect(Object.keys(quality.placement).sort()).toEqual(READABLE_DOMAINS.filter((domain) => !domain.purpose).map((domain) => domain.key).sort());
    expect(JSON.stringify(first.dataset)).not.toContain(SENTINEL);
  });

  it('changes the fingerprint when a record is added, and not for another person', async () => {
    const before = await layer.build(her.userId, WINDOW, TODAY);
    const strangers = await layer.build(other.userId, WINDOW, TODAY);
    if (before.status !== 'OK') throw new Error('refused');
    const added = await prisma.measurement.create({ data: { userId: her.userId, ...p, type: 'WEIGHT', value: '62.5', unit: 'kg', unitCode: 'kg', unitMapping: 'EXACT', measuredOn: new Date('2026-05-03'), measuredPrecision: 'DAY' } });
    const after = await layer.build(her.userId, WINDOW, TODAY);
    if (after.status !== 'OK') throw new Error('refused');
    expect(after.dataset.header.fingerprint).not.toBe(before.dataset.header.fingerprint);
    expect(after.dataset.observations.length).toBe(before.dataset.observations.length + 1);
    // her records never appear in another person's dataset, even when that person has no consent
    expect(strangers.status).toBe('NOT_AUTHORIZED');
    await prisma.measurement.delete({ where: { id: added.id } });
    const restored = await layer.build(her.userId, WINDOW, TODAY);
    if (restored.status !== 'OK') throw new Error('refused');
    expect(restored.dataset.header.fingerprint).toBe(before.dataset.header.fingerprint);
  });

  it('a narrower window leaves out what lies outside it, and says how many', async () => {
    const result = await layer.build(her.userId, { from: '2026-05-01', to: '2026-05-31' }, TODAY);
    if (result.status !== 'OK') throw new Error('refused');
    expect(datasetProblems(result.dataset)).toEqual([]);
    expect(result.dataset.quality.placement.symptoms.outsideWindow).toBeGreaterThanOrEqual(1);
    expect(result.dataset.observations.some((item) => item.kind === 'symptom' && item.label === 'Headache')).toBe(false);
    expect(result.dataset.observations.some((item) => item.kind === 'measurement.weight' && item.quantity?.original.value === '61.5')).toBe(true);
  });

  it('never carries free text from the columns it does not read', async () => {
    const result = await layer.extract(her.userId, WINDOW, TODAY);
    expect(result.status).toBe('OK');
    expect(JSON.stringify(result)).not.toContain(SENTINEL);
    // The short names she gave are labels and do travel.
    const names = JSON.stringify(result);
    expect(names).toContain('Headache');
    expect(names).toContain('PCOS');
    expect(names).toContain('Metformin');
  });

  it("never carries another person's records, or hers from a domain version 1 does not read", async () => {
    const result = await layer.extract(her.userId, WINDOW, TODAY);
    if (result.status !== 'OK') throw new Error('refused');
    const theirs = await idsOfAllTables(other.userId);
    const hers = await idsOfAllTables(her.userId);
    const returned = result.domains.flatMap((domain) => domain.rows.map((row) => row.id as string));
    expect(returned.length).toBeGreaterThan(15);
    for (const id of returned) {
      expect(theirs.has(id), `another person's record ${id}`).toBe(false);
      expect(hers.has(id), `${id} is hers`).toBe(true);
    }
    // Her sleep, activity, food, hydration, mood and journal rows exist (the seed wrote them) and are not read.
    const text = JSON.stringify(result);
    expect(text).not.toMatch(/activity her-|journal her-/);
    const withheld = result.domains.filter((domain) => domain.report.status === 'NOT_IN_VERSION_1');
    expect(withheld.map((domain) => domain.report.domain).sort()).toEqual(UNAVAILABLE_DOMAINS.map((domain) => domain.key).sort());
    for (const domain of withheld) expect(domain.rows).toEqual([]);
  });

  it('leaves out a record set aside as a duplicate', async () => {
    const result = await layer.extract(her.userId, WINDOW, TODAY);
    if (result.status !== 'OK') throw new Error('refused');
    const symptoms = result.domains.find((domain) => domain.report.domain === 'symptoms')!.rows.map((row) => row.id);
    expect(symptoms).toContain(seeded.keptId);
    expect(symptoms).not.toContain(seeded.asideId);
  });

  it('leaves out refuted allergies and lifestyle events, and counts them', async () => {
    const make = (model: string, data: object) => (prisma as unknown as Record<string, { create(args: { data: object }): Promise<{ id: string }> }>)[model].create({ data: { userId: her.userId, ...p, ...data } });
    const before = await layer.extract(her.userId, WINDOW, TODAY);
    if (before.status !== 'OK') throw new Error('refused');
    const count = (domain: string, reason?: string) => {
      const entry = before.domains.find((item) => item.report.domain === domain)!.report;
      return reason ? (entry.excluded as Record<string, number>)[reason] ?? 0 : entry.read;
    };
    const base = { lifestyle: count('health-events', 'LIFESTYLE_POLICY'), refuted: count('allergies', 'REFUTED') };

    const lifestyle = await make('healthEvent', { type: 'LIFESTYLE', title: 'x', occurredOn: new Date('2026-05-03'), occurredPrecision: 'DAY' });
    // A refuted allergy exists only through the assessment action (a database rule), so it is made the way she makes one.
    const created = await http().post('/health/profile/me/allergies').set(bearer(her.token)).set('Idempotency-Key', randomUUID()).send({ substance: 'Peanut', category: 'FOOD', assertion: 'SUSPECTED' }).expect(201);
    await http().post(`/health/profile/me/allergies/${created.body.id}/assessment`).set(bearer(her.token)).send({ assessment: 'REFUTED', assessedOn: { value: '2026-05-04', precision: 'DAY' } }).expect(201);
    const refuted = { id: created.body.id as string };

    const after = await layer.extract(her.userId, WINDOW, TODAY);
    if (after.status !== 'OK') throw new Error('refused');
    const report = (domain: string) => after.domains.find((item) => item.report.domain === domain)!;
    expect(report('health-events').report.excluded).toMatchObject({ LIFESTYLE_POLICY: base.lifestyle + 1 });
    expect(report('health-events').rows.map((row) => row.id)).not.toContain(lifestyle.id);
    expect(report('allergies').report.excluded).toMatchObject({ REFUTED: base.refuted + 1 });
    expect(report('allergies').rows.map((row) => row.id)).not.toContain(refuted.id);
    for (const domain of after.domains) {
      const excluded = Object.values(domain.report.excluded).reduce((sum, value) => sum + (value as number), 0);
      expect(domain.report.read, domain.report.domain).toBe(domain.report.kept + excluded);
    }
  });

  it('has no rejected or unconfirmed-extraction record to leave out, because the database never stores one (the filter is a second line)', async () => {
    const make = (data: object) => prisma.symptomEntry.create({ data: { userId: her.userId, name: 'Never stored', startedOn: new Date('2026-04-02'), startedPrecision: 'DAY', ...data } as never });
    await expect(make({ ...p, verification: 'REJECTED' })).rejects.toThrow(/provenance_valid/);
    await expect(make({ source: 'AI_EXTRACTED', verification: 'UNVERIFIED', inputChannel: 'DOCUMENT' })).rejects.toThrow(/provenance_valid/);
  });

  it("answers another person's consent separately: she has it, the other account does not", async () => {
    const result = await layer.extract(other.userId, WINDOW, TODAY);
    expect(result).toMatchObject({ status: 'NOT_AUTHORIZED' });
  });

  it('refuses again once she withdraws the consent, and again audits the refusal', async () => {
    await http().post(`/consent/${consentId}/withdraw`).set(bearer(her.token)).expect(201);
    const before = await audits(AuditAction.ACCESS_DENIED, her.userId);
    const result = await layer.extract(her.userId, WINDOW, TODAY);
    expect(result).toMatchObject({ status: 'NOT_AUTHORIZED' });
    expect(await audits(AuditAction.ACCESS_DENIED, her.userId)).toBe(before + 1);
  });

  it('refuses a malformed window without any decision', async () => {
    const before = await audits(AuditAction.ACCESS_DENIED, her.userId);
    expect(await layer.extract(her.userId, { from: '2026-12-31', to: '2026-01-01' }, TODAY)).toMatchObject({ status: 'NOT_AUTHORIZED', reason: 'INVALID_WINDOW' });
    expect(await audits(AuditAction.ACCESS_DENIED, her.userId)).toBe(before);
  });
});
