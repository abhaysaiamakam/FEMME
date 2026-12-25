import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentPolicyStatus, StaffRole } from '../src/generated/prisma/client.js';
import { CONSENT_PURPOSES } from '../src/modules/consent/consent-purposes.js';
import { CrossConditionServiceClient } from '../src/modules/cross-condition/relationship/analysis-service-client.js';
import { AnalysisRecalculationProcessor } from '../src/modules/findings/analysis-recalculation.processor.js';
import { deletionGeneration } from '../src/modules/findings/deletion-generation.js';
import { FindingsApiService } from '../src/modules/findings/findings-api.service.js';
import { FindingsComputeService } from '../src/modules/findings/findings-compute.service.js';
import { RecalculationService } from '../src/modules/findings/recalculation.service.js';
import { IntelligenceUnavailableError } from '../src/modules/reproductive-analysis/intelligence-client.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { addSymptom, addSymptoms } from './helpers/symptom-diary.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/** M11.6 stage C. The definition, its numbers and every record here are synthetic and state no clinical fact. */
describe('Her pattern search and what it keeps (e2e, M11.6 stage C)', () => {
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

  it('is off until she turns it on, and with no approved search there is nothing to run and nothing is read', async () => {
    const her = await account({ periods: false });
    await http().get(BASE).expect(401);
    expect((await http().get(BASE).set(her.auth).expect(200)).body).toEqual({ on: false, available: false, findingId: null });
    expect(await run(her)).toEqual({ status: 'OFF', findingId: null });
    expect((await http().put(BASE).set(her.auth).expect(200)).body).toEqual({ on: true, available: false, findingId: null });
    expect(await run(her)).toEqual({ status: 'NOT_AVAILABLE', findingId: null });
    expect(await prisma.auditEvent.count({ where: { subjectId: her.id, resourceType: 'CROSS_CONDITION_DATASET' } })).toBe(0);
    await approve();
    // approved today: it was not in effect before today, and today it is
    expect((await http().get(BASE).set(her.auth).expect(200)).body).toMatchObject({ available: true });
  });

  it('turned off, nothing of hers is read even when asked', async () => {
    const her = await account();
    expect(await run(her)).toEqual({ status: 'OFF', findingId: null });
    expect(await prisma.auditEvent.count({ where: { subjectId: her.id, resourceType: 'CROSS_CONDITION_DATASET' } })).toBe(0);
    expect(await prisma.finding.count({ where: { userId: her.id, analysisKey: 'pattern-discovery' } })).toBe(0);
  });

  it('keeps what it found with the records behind it, and asking again changes nothing', async () => {
    const her = await account();
    await diary(her);
    await http().put(BASE).set(her.auth).expect(200);
    const first = await run(her);
    expect(first.status).toBe('UPDATED');
    const found = await finding(her, first.findingId!);
    expect(found.outcome).toBe('RESULT');
    expect(found.result.patterns).toEqual([expect.objectContaining({ first: PAIR[0], second: PAIR[1], events: 19, hits: 19 })]);
    expect(found.result.searched).toEqual([PAIR]);
    expect(found.limitations).toContain('RECORDED_TOGETHER_IS_NOT_A_CAUSE');
    const evidence = (await http().get(`/health/findings/${first.findingId}/evidence`).set(her.auth).expect(200)).body;
    expect(evidence.supportingRecords.counts).toEqual(Object.fromEntries(found.result.inputs.map((item) => [item.name, item.inWindow])));
    expect(evidence.supportingRecords.counts).toEqual({ [PAIR[0]]: 19, [PAIR[1]]: 19 });
    expect(evidence.doesNotShow).toContain('NOT_MEDICAL_EVIDENCE');
    // worked out again from the same records it is the same, and it names no cause or direction
    const stored = () => prisma.finding.findUniqueOrThrow({ where: { id: first.findingId! } });
    const before = await stored();
    const generation = await deletionGeneration(prisma, her.id, 'pattern-discovery');
    const again = await app.get(FindingsComputeService).compute(her.id, 'pattern-discovery', { findingType: 'discovery' }, generation);
    if (again.status !== 'WRITTEN') throw new Error(again.status);
    const after = await prisma.finding.findUniqueOrThrow({ where: { id: again.findingId } });
    expect([after.inputHash, after.result]).toEqual([before.inputHash, before.result]);
    expect(JSON.stringify([found.result, found.limitations, evidence.method.howCalculated, evidence.missingInformation])).not.toMatch(/\bcaus(es|ed|ing)\b|improv|worsen|getting worse|increasing|decreasing|you have been diagnosed/i);
    first.findingId = again.findingId;
    expect(await run(her)).toEqual({ status: 'UNCHANGED', findingId: first.findingId });
    expect((await http().get(BASE).set(her.auth).expect(200)).body.findingId).toBe(first.findingId);
    // hers alone, and no part of what a report would share
    const other = await account({ periods: false });
    await http().get(`/health/findings/${first.findingId}`).set(other.auth).expect(404);
    expect(JSON.stringify(await app.get(FindingsApiService).evidenceSection(her.id))).not.toContain('pattern-discovery');
  }, 180_000);

  it('counts no record from a recorded pregnancy among those behind a pattern', async () => {
    const her = await account();
    await diary(her);
    await her.post('/health/profile/me/pregnancies', { status: 'ENDED', outcome: 'MISCARRIAGE', startedOn: { value: day(100), precision: 'DAY' }, endedOn: { value: day(159), precision: 'DAY' } });
    await http().put(BASE).set(her.auth).expect(200);
    const { findingId } = await run(her);
    const found = await finding(her, findingId!);
    // night sweats fall every 19th day from day 3; those on days 100 to 159 are in the pregnancy
    const inside = Array.from({ length: 19 }, (_, index) => 3 + index * 19).filter((at) => at >= 100 && at <= 159).length;
    expect(inside).toBeGreaterThan(0);
    expect(found.result.inputs.find((item) => item.name === PAIR[0])?.inWindow).toBe(19 - inside);
    const evidence = (await http().get(`/health/findings/${findingId}/evidence`).set(her.auth).expect(200)).body;
    expect(evidence.supportingRecords.counts[PAIR[0]]).toBe(19 - inside);
  }, 180_000);

  it('adds up again from what it keeps: the spells, the days searched and the records behind them', async () => {
    const her = await account();
    await diary(her);
    // a second day of each headache: one spell, two records
    for (let at = 3; at < 360; at += 19) await symptom(her, 'Headache', at + 2);
    await http().put(BASE).set(her.auth).expect(200);
    const id = (await run(her)).findingId!;
    const result = (await finding(her, id)).result as unknown as {
      patterns: Array<{ first: string; second: string; events: number; hits: number; days: number; windowDays: number }>;
      spells: Record<string, string[]>; searchedDays: Array<[string, string]>; withinDays: { from: number; to: number }; inputs: Array<{ name: string; inWindow: number }>;
    };
    const next = (date: string, plus: number) => new Date(Date.parse(`${date}T00:00:00Z`) + plus * 86_400_000).toISOString().slice(0, 10);
    const searched = new Set<string>();
    for (const [first, last] of result.searchedDays) for (let date = first; date <= last; date = next(date, 1)) searched.add(date);
    const [pattern] = result.patterns;
    const window = new Set(result.spells[pattern.first].flatMap((date) => Array.from({ length: result.withinDays.to - result.withinDays.from + 1 }, (_, i) => next(date, result.withinDays.from + i))).filter((date) => searched.has(date)));
    const second = result.spells[pattern.second];
    expect({ events: second.length, hits: second.filter((date) => window.has(date)).length, days: searched.size, windowDays: window.size })
      .toEqual({ events: pattern.events, hits: pattern.hits, days: pattern.days, windowDays: pattern.windowDays });
    // more records than spells, and every searched day rests on a record listed in the evidence
    expect(result.inputs.find((item) => item.name === pattern.second)!.inWindow).toBeGreaterThan(second.length);
    const listed: string[] = [];
    let after: string | null = null;
    do {
      const body: { supportingRecords: { records: Array<{ table: string; recordId: string; role: string }>; nextAfter: string | null } } =
        (await http().get(`/health/findings/${id}/evidence`).query(after ? { after } : {}).set(her.auth).expect(200)).body;
      listed.push(...body.supportingRecords.records.filter((record) => record.role === 'COUNTED' && record.table === 'SymptomEntry').map((record) => record.recordId));
      after = body.supportingRecords.nextAfter;
    } while (after);
    const behind = await prisma.symptomEntry.findMany({ where: { id: { in: listed } }, select: { startedOn: true } });
    const days = new Set(behind.map((row) => row.startedOn!.toISOString().slice(0, 10)));
    for (const date of searched) expect(days.has(date), date).toBe(true);
  }, 180_000);

  it('stores nothing when the numbers answered cannot be added up from what was counted', async () => {
    const her = await account();
    await diary(her);
    await http().put(BASE).set(her.auth).expect(200);
    const client = app.get(CrossConditionServiceClient, { strict: false });
    const real = client.postJson.bind(client);
    for (const field of ['events', 'hits', 'days', 'window_days']) {
      const spy = vi.spyOn(client, 'postJson').mockImplementation(async (call) => {
        const answer = (await real(call)) as { results: Array<Record<string, number>> };
        answer.results[0][field] -= 1;
        return answer;
      });
      await http().post(`${BASE}/search`).set(her.auth).expect(500);
      spy.mockRestore();
    }
    expect(await prisma.finding.count({ where: { userId: her.id } })).toBe(0);
  }, 180_000);

  it('is not shown once she is no longer one of those searched', async () => {
    const her = await account();
    await diary(her);
    await http().put(BASE).set(her.auth).expect(200);
    const id = (await run(her)).findingId!;
    const hidden = async () => {
      for (const path of [`/health/findings/${id}`, `/health/findings/${id}/evidence`, `/health/findings/${id}/history`]) await http().get(path).set(her.auth).expect(404);
      expect((await http().get(BASE).set(her.auth).expect(200)).body.findingId).toBeNull();
    };
    const say = () => http().put('/health/periods-stopped').set(her.auth).send({ lastPeriodOn: '2020-06-01' }).expect(200);
    await http().delete('/health/periods-stopped').set(her.auth).expect(200);
    await hidden();
    await say();
    await finding(her, id);
    const period = await her.post('/health/cycles', { periodStart: day(300), periodEnd: day(303) });
    await hidden();
    await http().delete(`/health/cycles/${period.id}`).set(her.auth).expect(200);
    await finding(her, id);
    await her.post('/health/profile/me/pregnancies', { status: 'ONGOING' });
    await hidden();
    // it is kept, and hers to delete
    expect(await prisma.finding.count({ where: { userId: her.id } })).toBe(1);
  }, 180_000);

  it('lists nothing that did not pass, and says that rules nothing out', async () => {
    const her = await account();
    await diary(her, false);
    await http().put(BASE).set(her.auth).expect(200);
    const found = await finding(her, (await run(her)).findingId!);
    expect(found.result.patterns).toEqual([]);
    expect(found.result.inputs).toEqual([]);
    expect(found.limitations).toContain('NOTHING_FOUND_RULES_NOTHING_OUT');
    expect(JSON.stringify(found)).not.toContain('NOT_BEYOND_CHANCE');
  }, 180_000);

  it('turned off it is hidden, and on again it is shown; deleting it is hers', async () => {
    const her = await account();
    await diary(her);
    await http().put(BASE).set(her.auth).expect(200);
    const { findingId } = await run(her);
    expect((await http().delete(BASE).set(her.auth).expect(200)).body).toEqual({ on: false, available: true, findingId: null });
    await http().get(`/health/findings/${findingId}`).set(her.auth).expect(404);
    await http().get(`/health/findings/${findingId}/evidence`).set(her.auth).expect(404);
    expect(JSON.stringify((await http().get('/health/findings').set(her.auth).expect(200)).body)).not.toContain('pattern-discovery');
    await http().put(BASE).set(her.auth).expect(200);
    await finding(her, findingId!);
    await http().delete(`/health/findings/${findingId}`).set(her.auth).send({ confirm: 'DELETE', password: her.password }).expect(200);
    expect(await prisma.finding.count({ where: { userId: her.id, analysisKey: 'pattern-discovery' } })).toBe(0);
  }, 180_000);

  it('a change to her records or her statement makes it out of date, and it is worked out again', async () => {
    const her = await account({ stated: false });
    await diary(her);
    await http().put(BASE).set(her.auth).expect(200);
    expect(await run(her)).toEqual({ status: 'NOT_ELIGIBLE', findingId: null });
    const say = (lastPeriodOn: string) => http().put('/health/periods-stopped').set(her.auth).send({ lastPeriodOn }).expect(200);
    await say('2020-06-01');
    const first = (await run(her)).findingId!;
    const recalculate = async (id: string) => {
      expect((await prisma.finding.findUniqueOrThrow({ where: { id } })).status).toBe('STALE');
      return app.get(RecalculationService).recalculate(id);
    };
    await say('2020-07-01');
    const corrected = await recalculate(first);
    if (corrected.status !== 'RECALCULATED') throw new Error(corrected.status);
    await http().delete('/health/periods-stopped').set(her.auth).expect(200);
    // she is no longer one of those searched: nothing new is worked out, and the old result is not shown
    expect(await recalculate(corrected.findingId)).toMatchObject({ status: 'NOT_APPLICABLE' });
    await http().get(`/health/findings/${corrected.findingId}`).set(her.auth).expect(404);
    await symptom(her, 'Headache', 1);
    expect(await run(her)).toEqual({ status: 'NOT_ELIGIBLE', findingId: null });
  }, 180_000);

  it('a woman with periods is not searched, nor one with a later period, or a pregnancy without a start date', async () => {
    const sent = vi.spyOn(app.get(CrossConditionServiceClient, { strict: false }), 'postJson');
    for (const options of [{ stated: false, periods: true }, { periods: true }]) {
      const her = await account(options);
      await diary(her);
      await http().put(BASE).set(her.auth).expect(200);
      // the second states a date before the periods she records: the two disagree
      expect(await run(her)).toEqual({ status: 'NOT_ELIGIBLE', findingId: null });
    }
    const her = await account();
    await diary(her);
    await her.post('/health/profile/me/pregnancies', { status: 'ONGOING' });
    await http().put(BASE).set(her.auth).expect(200);
    expect(await run(her)).toEqual({ status: 'NOT_ELIGIBLE', findingId: null });
    expect(sent).not.toHaveBeenCalled();
    sent.mockRestore();
  }, 180_000);

  it('is hidden while her consent is withdrawn, and shown again when it is given', async () => {
    const her = await account();
    await diary(her);
    await http().put(BASE).set(her.auth).expect(200);
    const id = (await run(her)).findingId!;
    const consent = await prisma.healthConsent.findFirstOrThrow({ where: { userId: her.id } });
    await http().post(`/consent/${consent.id}/withdraw`).set(her.auth).send({}).expect((response) => expect([200, 201]).toContain(response.status));
    for (const path of [`/health/findings/${id}`, `/health/findings/${id}/evidence`, `/health/findings/${id}/history`]) await http().get(path).set(her.auth).expect(404);
    expect(JSON.stringify((await http().get('/health/findings').set(her.auth).expect(200)).body)).not.toContain('pattern-discovery');
    expect((await http().get(BASE).set(her.auth).expect(200)).body).toMatchObject({ on: true, findingId: null });
    await her.post('/consent/grant', { policyId, accepted: true });
    await finding(her, id);
  }, 180_000);

  it('writes nothing to the audit record that says what she stated or turned on', async () => {
    const her = await account();
    await http().put(BASE).set(her.auth).expect(200);
    await http().delete(BASE).set(her.auth).expect(200);
    await http().delete('/health/periods-stopped').set(her.auth).expect(200);
    const rows = await prisma.auditEvent.findMany({ where: { subjectId: her.id } });
    const said = rows.map((row) => `${row.resourceType} ${(row.metadata as { operation?: string } | null)?.operation ?? ''}`);
    expect(said.filter((text) => text.startsWith('HEALTH_SETTING')).length).toBeGreaterThan(0);
    for (const text of said) expect(text).not.toMatch(/period|menopaus|pattern/i);
  }, 180_000);

  it('without her consent nothing is searched, and a service that is down is said, not guessed', async () => {
    const her = await account({ consent: false });
    await http().put(BASE).set(her.auth).expect(200);
    expect(await run(her)).toEqual({ status: 'NOT_PERMITTED', findingId: null });
    await her.post('/consent/grant', { policyId, accepted: true });
    const down = vi.spyOn(app.get(CrossConditionServiceClient, { strict: false }), 'postJson').mockRejectedValue(new IntelligenceUnavailableError('NETWORK'));
    const answer = await http().post(`${BASE}/search`).set(her.auth).expect(503);
    down.mockRestore();
    expect(answer.body.error).toBe('PATTERN_SEARCH_UNAVAILABLE');
    expect(await prisma.finding.count({ where: { userId: her.id } })).toBe(0);
  }, 180_000);

  it('turned off while the search is running, nothing is kept', async () => {
    const her = await account();
    await diary(her);
    await http().put(BASE).set(her.auth).expect(200);
    const client = app.get(CrossConditionServiceClient, { strict: false });
    const real = client.postJson.bind(client);
    const spy = vi.spyOn(client, 'postJson').mockImplementation(async (call) => {
      const answer = await real(call);
      await http().delete(BASE).set(her.auth).expect(200);
      return answer;
    });
    expect(await run(her)).toEqual({ status: 'OFF', findingId: null });
    spy.mockRestore();
    expect(await prisma.finding.count({ where: { userId: her.id } })).toBe(0);
  }, 180_000);

  it('says which recent stretch a pattern was also seen in', async () => {
    const her = await account();
    await diary(her);
    await http().put(BASE).set(her.auth).expect(200);
    const found = (await finding(her, (await run(her)).findingId!)).result as unknown as { window: { from: string; to: string }; recent: { from: string; to: string } };
    expect(found.recent.to).toBe(found.window.to);
    expect(found.recent.from >= found.window.from).toBe(true);
  }, 180_000);

  it('a retired source or definition hides what was found', async () => {
    const her = await account();
    await diary(her);
    await http().put(BASE).set(her.auth).expect(200);
    const { findingId } = await run(her);
    await http().post(`/staff/governance/evidence-sources/${sourceId}/retire`).set(staffBearer(approver.token)).send({ reason }).expect(200);
    await http().get(`/health/findings/${findingId}`).set(her.auth).expect(404);
    expect(await run(her)).toEqual({ status: 'NOT_AVAILABLE', findingId: null });
    await http().post(`/staff/governance/rules/${rule.id}/versions/${rule.versions[0].id}/retire`).set(staffBearer(approver.token)).send({ reason }).expect(200);
    await http().get(`/health/findings/${findingId}`).set(her.auth).expect(404);
  }, 180_000);
});
