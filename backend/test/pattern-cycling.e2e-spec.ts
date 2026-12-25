import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { ConsentPolicyStatus, StaffRole } from '../src/generated/prisma/client.js';
import { CONSENT_PURPOSES } from '../src/modules/consent/consent-purposes.js';
import { CrossConditionServiceClient } from '../src/modules/cross-condition/relationship/analysis-service-client.js';
import { AnalysisRecalculationProcessor } from '../src/modules/findings/analysis-recalculation.processor.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { addSymptoms } from './helpers/symptom-diary.js';
import { createTestApp } from './helpers/create-test-app.js';
import { removeTestStaff } from './helpers/staff-cleanup.js';
import { createStaff, staffBearer, type TestStaff } from './helpers/staff-flow.js';

/** M11.6 stage S2. The definition, its numbers and every record here are synthetic and state no clinical fact. */
describe('The search of a woman who records her periods (e2e, M11.6 amendment 3, stage S2)', () => {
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
  const account = async (options: { periods?: boolean; consent?: boolean; stopped?: boolean; noHormones?: boolean } = {}) => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    await prisma.userPreferences.updateMany({ where: { userId: created.userId }, data: { timeZone: 'UTC' } });
    const auth = { Authorization: `Bearer ${(await login(app, created)).accessToken}` };
    const post = async (path: string, body: object) => (await http().post(path).set(auth).send(body).expect(201)).body as { id: string };
    if (options.consent !== false) await post('/consent/grant', { policyId, accepted: true });
    if (options.stopped === true) await http().put('/health/periods-stopped').set(auth).send({ lastPeriodOn: '2020-06-01' }).expect(200);
    if (options.noHormones !== false) await http().put('/health/no-hormonal-medicines').set(auth).expect(200);
    if (options.periods !== false) for (let start = 5; start < 364; start += 28) await post('/health/cycles', { periodStart: day(start), periodEnd: day(start + 3) });
    return { id: created.userId, password: created.password, auth, post };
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

  const CYCLING = { smoothingWidth: 2, priorDays: 2, blockPriorEvents: 1, blockScaleLimit: 4, longestCycleDays: 45, reachDays: 20, minCompleteCycles: 6, daysAfterPregnancy: 30, hormonalMethods: ['COMBINED_PILL', 'HORMONAL_IUD'] };
  const definition = (changes: Record<string, unknown> = {}) => ({
    schema: 'cxi-discovery/1', pairs: [PAIR], firstOffset: 0, lastOffset: 1, episodeFreeDays: 1, alpha: 0.05, lookDays: 182, minSpanDays: 182,
    minLoggedShare: 0.4, minEvents: 8, minAnchorEvents: 8, minPeriodStarts: 4, cycleEdges: [-13, -6, -2, 4, 11], blockDays: 91, recentDays: 365, recentAlpha: 0.05,
    minDaysSinceLastPeriod: 30, modes: ['PAST_MENOPAUSE', 'CYCLING'], cycling: CYCLING, ...changes,
  });

  /** A new approved version of the definition, with the changes. */
  const newVersion = async (changes: Record<string, unknown>) => {
    const created = (await http().post(`/staff/governance/rules/${rule.id}/versions`).set(staffBearer(author.token)).send({
      healthDomains: ['general-womens-health'], analyticalPurpose: 'Synthetic search', requiredInputs: ['cycles', ...PAIR], method: 'Synthetic', rationale: 'Synthetic', limitations: 'Synthetic',
      evidenceSourceIds: [sourceId], reason, parameters: definition(changes),
    }).expect(201)).body as { id: string };
    await http().post(`/staff/governance/rules/${rule.id}/versions/${created.id}/submit`).set(staffBearer(author.token)).send({ reason }).expect(200);
    await http().post(`/staff/governance/rules/${rule.id}/versions/${created.id}/approve`).set(staffBearer(approver.token)).send({ reason, nextReviewDueOn: '2099-01-01' }).expect(200);
    return created.id;
  };
  const on = (her: Her) => http().put(BASE).set(her.auth).expect(200);
  const pill = (her: Her, from: number, to?: number) =>
    her.post('/health/profile/me/contraception', { method: 'COMBINED_PILL', startedOn: { value: day(from), precision: 'DAY' }, isCurrent: to === undefined, ...(to === undefined ? {} : { endedOn: { value: day(to), precision: 'DAY' } }) });
  const shown = async (her: Her, id: string) => (await http().get(`/health/findings/${id}`).set(her.auth)).status;
  type Found = {
    mode: string; patterns: Array<{ first: string; second: string; events: number; hits: number; days: number; windowDays: number; expected: number }>;
    profiles: Record<string, Array<[number, number]>>; spells: Record<string, string[]>; searchedDays: Array<[string, string]>; withinDays: { from: number; to: number };
  };
  const result = async (her: Her, id: string) => (await finding(her, id)).result as unknown as Found;

  it('searches a woman who records her periods, says what her own pattern expected, and adds up again from what it keeps', async () => {
    rule = (await http().post('/staff/governance/rules').set(staffBearer(author.token)).send({
      key: 'pattern-discovery', kind: 'CALCULATION_METHOD', healthDomains: ['general-womens-health'], analyticalPurpose: 'Synthetic search', requiredInputs: ['cycles', ...PAIR],
      method: 'Synthetic', rationale: 'Synthetic', limitations: 'Synthetic', evidenceSourceIds: [sourceId], reason, parameters: definition(),
    }).expect(201)).body;
    for (const [who, action, body] of [[author, 'submit', { reason }], [approver, 'approve', { reason, nextReviewDueOn: '2099-01-01' }]] as const) {
      await http().post(`/staff/governance/rules/${rule.id}/versions/${rule.versions[0].id}/${action}`).set(staffBearer(who.token)).send(body).expect(200);
    }
    const her = await account();
    await diary(her);
    await on(her);
    const outcome = await run(her);
    expect(outcome.status).toBe('UPDATED');
    const found = await result(her, outcome.findingId!);
    expect(found.mode).toBe('CYCLING');
    const [pattern] = found.patterns;
    expect([pattern.first, pattern.second, pattern.hits === pattern.events]).toEqual([PAIR[0], PAIR[1], true]);
    expect(pattern.expected).toBeLessThan(pattern.hits / 2);
    expect(Object.keys(found.profiles).sort()).toEqual([...PAIR].sort());
    expect(found.profiles[PAIR[0]].every(([offset, rate]) => Math.abs(offset) <= CYCLING.reachDays && rate >= 0 && rate <= 1)).toBe(true);
    // the days searched are those inside recorded cycles, and the numbers add up again from the spells and those days
    const next = (date: string, plus: number) => new Date(Date.parse(`${date}T00:00:00Z`) + plus * 86_400_000).toISOString().slice(0, 10);
    const searched = new Set<string>();
    for (const [first, last] of found.searchedDays) for (let date = first; date <= last; date = next(date, 1)) searched.add(date);
    expect(searched.has(day(2))).toBe(false);
    expect(searched.has(day(100))).toBe(true);
    const window = new Set(found.spells[pattern.first].flatMap((date) => Array.from({ length: found.withinDays.to - found.withinDays.from + 1 }, (_, i) => next(date, found.withinDays.from + i))).filter((date) => searched.has(date)));
    expect({ events: found.spells[pattern.second].length, hits: found.spells[pattern.second].filter((date) => window.has(date)).length, days: searched.size, windowDays: window.size })
      .toEqual({ events: pattern.events, hits: pattern.hits, days: pattern.days, windowDays: pattern.windowDays });
    const evidence = (await http().get(`/health/findings/${outcome.findingId}/evidence`).set(her.auth).expect(200)).body;
    expect(evidence.supportingRecords.counts[PAIR[1]]).toBeGreaterThan(0);
  }, 180_000);

  it('who is searched which way: never a woman who states her periods stopped, and no one the definition does not allow', async () => {
    const attempt = async (options: Parameters<typeof account>[0], extra?: (her: Her) => Promise<unknown>) => {
      const her = await account(options);
      await diary(her);
      await extra?.(her);
      await on(her);
      return run(her);
    };
    expect((await attempt({})).status).toBe('UPDATED');
    // no statement about hormonal medicines
    expect(await attempt({ noHormones: false })).toEqual({ status: 'NOT_ELIGIBLE', findingId: null });
    // she states her periods stopped, so she is never searched as one who records them: the periods she recorded contradict it
    expect(await attempt({ stopped: true })).toEqual({ status: 'NOT_ELIGIBLE', findingId: null });
    // a hormonal method now; a method that is not hormonal; one that ended
    expect(await attempt({}, (her) => pill(her, 100))).toEqual({ status: 'NOT_ELIGIBLE', findingId: null });
    expect((await attempt({}, (her) => her.post('/health/profile/me/contraception', { method: 'CONDOM', startedOn: { value: day(100), precision: 'DAY' }, isCurrent: true }))).status).toBe('UPDATED');
    expect((await attempt({}, (her) => pill(her, 100, 140))).status).toBe('UPDATED');
  }, 400_000);

  it('a definition that lists only past menopause leaves a woman with periods unsearched, and nothing of hers is sent', async () => {
    await newVersion({ modes: ['PAST_MENOPAUSE'], cycling: undefined });
    const her = await account();
    await diary(her);
    await on(her);
    const sent = vi.spyOn(app.get(CrossConditionServiceClient, { strict: false }), 'postJson');
    expect(await run(her)).toEqual({ status: 'NOT_ELIGIBLE', findingId: null });
    expect(sent).not.toHaveBeenCalled();
    sent.mockRestore();
    await newVersion({});
  }, 180_000);

  it('leaves out the days of a hormonal method and the days after a pregnancy, as the definition says', async () => {
    const whole = await account();
    await diary(whole);
    await on(whole);
    const base = (await result(whole, (await run(whole)).findingId!)).patterns[0].days;
    const logged = (her: Her, from: number, to: number) => prisma.symptomEntry.findMany({ where: { userId: her.id, startedOn: { gte: new Date(`${day(from)}T00:00:00Z`), lte: new Date(`${day(to)}T00:00:00Z`) } }, distinct: ['startedOn'], select: { id: true } });

    const withPill = await account();
    await diary(withPill);
    await pill(withPill, 100, 159);
    await on(withPill);
    expect(base - (await result(withPill, (await run(withPill)).findingId!)).patterns[0].days).toBe((await logged(withPill, 100, 159)).length);

    const after = await account();
    await diary(after);
    await after.post('/health/profile/me/pregnancies', { status: 'ENDED', outcome: 'MISCARRIAGE', startedOn: { value: day(100), precision: 'DAY' }, endedOn: { value: day(129), precision: 'DAY' } });
    await on(after);
    // the pregnancy's days and the thirty after it
    expect(base - (await result(after, (await run(after)).findingId!)).patterns[0].days).toBe((await logged(after, 100, 159)).length);
  }, 400_000);

  it('too few complete cycles is kept as too little to search', async () => {
    const her = await account({ periods: false });
    for (let start = 5; start < 130; start += 28) await her.post('/health/cycles', { periodStart: day(start), periodEnd: day(start + 3) });
    await diary(her);
    await on(her);
    expect(await finding(her, (await run(her)).findingId!)).toMatchObject({ outcome: 'INSUFFICIENT_DATA', insufficientReasons: ['NOT_ENOUGH_RECORDS'] });
  }, 180_000);

  it('is not shown once she is no longer searched this way: statement withdrawn, a hormonal method begun, or she states her periods stopped', async () => {
    const her = await account();
    await diary(her);
    await on(her);
    const id = (await run(her)).findingId!;
    const hidden = async () => {
      expect(await shown(her, id)).toBe(404);
      expect((await http().get(BASE).set(her.auth).expect(200)).body.findingId).toBeNull();
    };
    await http().delete('/health/no-hormonal-medicines').set(her.auth).expect(200);
    await hidden();
    await http().put('/health/no-hormonal-medicines').set(her.auth).expect(200);
    expect(await shown(her, id)).toBe(200);
    const method = await pill(her, 300);
    await hidden();
    await http().delete(`/health/profile/me/contraception/${method.id}`).set(her.auth).expect(200);
    expect(await shown(her, id)).toBe(200);
    await http().put('/health/periods-stopped').set(her.auth).send({ lastPeriodOn: '2020-06-01' }).expect(200);
    await hidden();
  }, 180_000);

  it('a result made one way is not shown once she is searched the other way', async () => {
    const her = await account({ periods: false, stopped: true, noHormones: false });
    await diary(her);
    await on(her);
    const id = (await run(her)).findingId!;
    expect((await result(her, id)).mode).toBe('PAST_MENOPAUSE');
    // she says instead that she has periods, and records them
    await http().delete('/health/periods-stopped').set(her.auth).expect(200);
    await http().put('/health/no-hormonal-medicines').set(her.auth).expect(200);
    for (let start = 5; start < 364; start += 28) await her.post('/health/cycles', { periodStart: day(start), periodEnd: day(start + 3) });
    expect(await shown(her, id)).toBe(404);
    const again = (await run(her)).findingId!;
    expect(again).not.toBe(id);
    expect((await result(her, again)).mode).toBe('CYCLING');
  }, 180_000);

  it('her statement is hers, can be withdrawn and is audited without saying what it is', async () => {
    const her = await account({ noHormones: false });
    const other = await account({ noHormones: false });
    const path = '/health/no-hormonal-medicines';
    expect((await http().get(path).set(her.auth).expect(200)).body).toEqual({ stated: false });
    await http().put(path).expect(401);
    await http().put(path).set(her.auth).expect(200);
    await http().put(path).set(her.auth).expect(200);
    expect(await prisma.noHormonalMedicinesStatement.count({ where: { userId: her.id } })).toBe(1);
    expect((await http().get(path).set(other.auth).expect(200)).body).toEqual({ stated: false });
    await http().delete(path).set(other.auth).expect(404);
    for (const role of [StaffRole.ADMIN, StaffRole.SECURITY, StaffRole.SUPPORT, StaffRole.CLINICAL_REVIEWER]) {
      const who = await createStaff(app, prisma, [role], `s2-${role.toLowerCase()}`);
      for (const call of [() => http().get(path), () => http().put(path), () => http().delete(path)]) expect((await call().set(staffBearer(who.token))).status).toBe(401);
    }
    await http().delete(path).set(her.auth).expect(200);
    const said = (await prisma.auditEvent.findMany({ where: { subjectId: her.id } })).map((row) => `${row.resourceType} ${(row.metadata as { operation?: string } | null)?.operation ?? ''}`);
    expect(said.filter((text) => text.startsWith('HEALTH_SETTING')).length).toBeGreaterThan(0);
    for (const text of said) expect(text).not.toMatch(/hormon|medicin|period|pattern/i);
  }, 180_000);
});
