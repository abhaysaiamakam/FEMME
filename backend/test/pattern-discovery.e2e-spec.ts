import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentPolicyStatus, StaffRole } from '../src/generated/prisma/client.js';
import { CONSENT_PURPOSES } from '../src/modules/consent/consent-purposes.js';
import { CrossConditionServiceClient } from '../src/modules/cross-condition/relationship/analysis-service-client.js';
import { PatternDiscoveryService, type SearchOutcome } from '../src/modules/pattern-discovery/pattern-discovery.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { addSymptoms } from './helpers/symptom-diary.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/** M11.6 stage B. The definition, its numbers and every record here are synthetic and state no clinical fact. */
describe('Pattern discovery over her own records (e2e, M11.6 stage B)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let discovery: PatternDiscoveryService;
  let author: TestStaff;
  let approver: TestStaff;
  let policyId: string;
  let sourceId: string;
  let rule: { id: string; versions: Array<{ id: string }> };
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const reason = 'M11.6 e2e synthetic fixture';
  const day = (plus: number) => new Date(Date.parse('2025-01-01T00:00:00Z') + plus * 86_400_000).toISOString().slice(0, 10);
  const AS_OF = day(363);
  const PAIR = ['symptoms.night_sweats', 'symptoms.headache'];

  /** Past menopause by her own statement unless said otherwise; `periods` records a cycle every four weeks. */
  const account = async (options: { consent?: boolean; periods?: boolean; stated?: boolean } = {}) => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    await prisma.userPreferences.updateMany({ where: { userId: created.userId }, data: { timeZone: 'UTC' } });
    const auth = { Authorization: `Bearer ${(await login(app, created)).accessToken}` };
    const post = async (path: string, body: object) => (await http().post(path).set(auth).send(body).expect(201)).body as { id: string };
    if (options.consent !== false) await post('/consent/grant', { policyId, accepted: true });
    if (options.stated !== false) await http().put('/health/periods-stopped').set(auth).send({ lastPeriodOn: '2020-06-01' }).expect(200);
    if (options.periods === true) for (let start = 5; start < 364; start += 28) await post('/health/cycles', { periodStart: day(start), periodEnd: day(start + 3) });
    return { id: created.userId, auth, post };
  };
  type Her = Awaited<ReturnType<typeof account>>;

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
  const search = (userId: string) => discovery.search(userId, AS_OF);
  const searched = (outcome: SearchOutcome) => {
    if (!('results' in outcome)) throw new Error(outcome.status);
    return outcome;
  };

  const definition = (changes: Record<string, unknown> = {}) => ({
    schema: 'cxi-discovery/1', pairs: [PAIR], firstOffset: 0, lastOffset: 1, episodeFreeDays: 1, alpha: 0.05, lookDays: 182, minSpanDays: 182,
    minLoggedShare: 0.4, minEvents: 8, minAnchorEvents: 8, minPeriodStarts: 4, cycleEdges: [-13, -6, -2, 4, 11], blockDays: 91, recentDays: 365, recentAlpha: 0.05, minDaysSinceLastPeriod: 30, modes: ['PAST_MENOPAUSE'], ...changes,
  });
  const act = (who: TestStaff, action: string, body: object = { reason }) =>
    http().post(`/staff/governance/rules/${rule.id}/versions/${rule.versions[0].id}/${action}`).set(staffBearer(who.token)).send(body).expect(200);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    discovery = app.get(PatternDiscoveryService);
    const purpose = CONSENT_PURPOSES.CROSS_CONDITION_INTELLIGENCE;
    policyId = (await prisma.consentPolicy.create({
      data: { type: purpose.consentType, purposeKey: purpose.key, version: `e2e-${randomUUID()}`, title: `E2E ${purpose.title}`, summary: 'E2E policy.', policyText: 'E2E policy text.', status: ConsentPolicyStatus.ACTIVE, effectiveAt: new Date(Date.now() - 1_000) },
    })).id;
    author = await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'm116-author');
    approver = await createStaff(app, prisma, [StaffRole.CLINICAL_REVIEWER], 'm116-approver');
    sourceId = ((await http().post('/staff/governance/evidence-sources').set(staffBearer(author.token)).send({
      type: 'PEER_REVIEWED_LITERATURE', title: `Synthetic ${randomUUID()}`, publisher: 'Synthetic Publisher', publicationYear: 2024, reason,
      assessment: { reliability: 'HIGH', relevance: 'MODERATE', applicability: 'Synthetic', nextAssessmentDue: '2099-01-01' },
    }).expect(201)).body as { id: string }).id;
  }, 180_000);

  afterAll(async () => {
    try {
      await prisma.user.deleteMany({ where: { id: { in: users } } });
      await removeTestStaff(prisma);
      await prisma.consentPolicy.deleteMany({ where: { id: policyId } });
    } finally {
      await app.close();
    }
  });

  it('without an approved definition nothing of hers is read: not absent, not a draft, not one in review', async () => {
    const her = await account({ periods: false });
    const read = () => prisma.auditEvent.count({ where: { subjectId: her.id, resourceType: 'CROSS_CONDITION_DATASET' } });
    const none = async () => {
      expect(await search(her.id)).toEqual({ status: 'NO_APPROVED_SEARCH' });
      expect(await read()).toBe(0);
    };
    await none();
    rule = (await http().post('/staff/governance/rules').set(staffBearer(author.token)).send({
      key: 'pattern-discovery', kind: 'CALCULATION_METHOD', healthDomains: ['general-womens-health'], analyticalPurpose: 'Synthetic search', requiredInputs: ['cycles', ...PAIR],
      method: 'Synthetic', rationale: 'Synthetic', limitations: 'Synthetic', parameters: definition(), evidenceSourceIds: [sourceId], reason,
    }).expect(201)).body;
    await none();
    await act(author, 'submit');
    await none();
    await act(approver, 'approve', { reason, nextReviewDueOn: '2099-01-01' });
    // approved today: it was not in effect before today
    expect(await search(her.id)).toEqual({ status: 'NO_APPROVED_SEARCH' });
    await prisma.$executeRawUnsafe(`ALTER TABLE "RuleVersion" DISABLE TRIGGER USER`);
    await prisma.ruleVersion.update({ where: { id: rule.versions[0].id }, data: { effectiveFrom: new Date('2020-01-01T00:00:00Z') } });
    await prisma.$executeRawUnsafe(`ALTER TABLE "RuleVersion" ENABLE TRIGGER USER`);
    expect((await search(her.id)).status).not.toBe('NO_APPROVED_SEARCH');
    expect(await read()).toBeGreaterThan(0);
  });

  it('finds the pair in her records, sends no name or date to the service and stores nothing', async () => {
    const her = await account();
    await diary(her);
    const client = app.get(CrossConditionServiceClient, { strict: false });
    const sent = vi.spyOn(client, 'postJson');
    const before = await Promise.all([prisma.finding.count(), prisma.outboxEvent.count({ where: { type: { startsWith: 'finding' } } })]);
    const outcome = searched(await search(her.id));
    const bodies = sent.mock.calls.map((call) => call[0].body.toString('utf8'));
    sent.mockRestore();
    expect(outcome).toMatchObject({ status: 'SEARCHED', look: 2, pairsSearched: 1, ruleVersionId: rule.versions[0].id });
    expect(outcome.results).toEqual([expect.objectContaining({ first: PAIR[0], second: PAIR[1], code: 'STATED', events: 19, hits: 19 })]);
    expect(bodies).toHaveLength(1);
    for (const text of ['night', 'headache', 'symptom', 'fatigue', '2025-', her.id]) expect(bodies[0].toLowerCase()).not.toContain(text);
    expect(await Promise.all([prisma.finding.count(), prisma.outboxEvent.count({ where: { type: { startsWith: 'finding' } } })])).toEqual(before);
  }, 180_000);

  it('leaves out the days of a recorded pregnancy', async () => {
    const her = await account();
    await diary(her);
    const whole = searched(await search(her.id)).results[0];
    await her.post('/health/profile/me/pregnancies', { status: 'ENDED', outcome: 'MISCARRIAGE', startedOn: { value: day(100), precision: 'DAY' }, endedOn: { value: day(159), precision: 'DAY' } });
    const without = searched(await search(her.id)).results[0];
    const logged = await prisma.symptomEntry.findMany({ where: { userId: her.id, startedOn: { gte: new Date(`${day(100)}T00:00:00Z`), lte: new Date(`${day(159)}T00:00:00Z`) } }, distinct: ['startedOn'], select: { id: true } });
    expect(logged.length).toBeGreaterThan(0);
    expect(without.days).toBe(whole.days - logged.length);
    expect(without.events).toBeLessThan(whole.events);
  }, 180_000);

  it('refuses without her consent, and after she withdraws it', async () => {
    const her = await account({ consent: false, periods: false });
    expect(await search(her.id)).toEqual({ status: 'NOT_PERMITTED' });
    await her.post('/consent/grant', { policyId, accepted: true });
    expect((await search(her.id)).status).toBe('NOT_YET_DUE');
    const consent = await prisma.healthConsent.findFirstOrThrow({ where: { userId: her.id } });
    await http().post(`/consent/${consent.id}/withdraw`).set(her.auth).send({}).expect((response) => expect([200, 201]).toContain(response.status));
    expect(await search(her.id)).toEqual({ status: 'NOT_PERMITTED' });
  });

  it('her statement is hers, can be corrected and withdrawn, and only real past days are taken', async () => {
    const her = await account({ stated: false });
    const other = await account({ stated: false });
    const path = '/health/periods-stopped';
    expect((await http().get(path).set(her.auth).expect(200)).body).toEqual({ stated: false });
    for (const lastPeriodOn of ['2024-02-30', '1899-12-31', '2999-01-01', 'soon', undefined]) await http().put(path).set(her.auth).send({ lastPeriodOn }).expect(400);
    await http().put(path).send({ lastPeriodOn: '2024-01-01' }).expect(401);
    await http().put(path).set(her.auth).send({ lastPeriodOn: '2024-01-01' }).expect(200);
    expect((await http().put(path).set(her.auth).send({ lastPeriodOn: '2023-11-05' }).expect(200)).body).toMatchObject({ stated: true, lastPeriodOn: '2023-11-05' });
    expect((await http().get(path).set(other.auth).expect(200)).body).toEqual({ stated: false });
    await http().delete(path).set(other.auth).expect(404);
    const audit = await prisma.auditEvent.findMany({ where: { subjectId: her.id, resourceType: 'HEALTH_SETTING' } });
    expect(audit.length).toBeGreaterThan(0);
    expect(JSON.stringify(audit)).not.toContain('2023-11-05');
    expect((await http().delete(path).set(her.auth).expect(200)).body).toEqual({ stated: false });
    expect(await prisma.periodsStoppedStatement.count({ where: { userId: her.id } })).toBe(0);
  });

  it('searches only a woman who has said her periods stopped, long enough ago, with no period since', async () => {
    const her = await account({ stated: false, periods: true });
    await diary(her);
    expect(await search(her.id)).toEqual({ status: 'NOT_ELIGIBLE' });
    const say = (lastPeriodOn: string) => http().put('/health/periods-stopped').set(her.auth).send({ lastPeriodOn }).expect(200);
    // she states a date before the periods she has recorded: the two disagree
    await say('2023-06-01');
    expect(await search(her.id)).toEqual({ status: 'NOT_ELIGIBLE' });
    const quiet = await account({ stated: false });
    await diary(quiet);
    await http().put('/health/periods-stopped').set(quiet.auth).send({ lastPeriodOn: day(350) }).expect(200);
    expect(await search(quiet.id)).toEqual({ status: 'NOT_ELIGIBLE' });
    await http().put('/health/periods-stopped').set(quiet.auth).send({ lastPeriodOn: '2023-06-01' }).expect(200);
    expect(searched(await search(quiet.id)).results[0]).toMatchObject({ code: 'STATED' });
    await quiet.post('/health/profile/me/pregnancies', { status: 'ONGOING' });
    expect(await search(quiet.id)).toEqual({ status: 'NOT_ELIGIBLE' });
  }, 180_000);

  it('a retired source stops it, and a retired definition stops it', async () => {
    const her = await account({ periods: false });
    await http().post(`/staff/governance/evidence-sources/${sourceId}/retire`).set(staffBearer(approver.token)).send({ reason }).expect(200);
    expect(await search(her.id)).toEqual({ status: 'EVIDENCE_RETIRED' });
    await act(approver, 'retire');
    expect(await search(her.id)).toEqual({ status: 'NO_APPROVED_SEARCH' });
  });
});
