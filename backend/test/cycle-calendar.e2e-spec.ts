import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AccessControlService } from '../src/modules/access-control/access-control.service.js';
import { CycleCalendarService } from '../src/modules/cycle-calendar/cycle-calendar.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { FERTILITY_RULE_KEY } from '../src/modules/reproductive-analysis/fertility-parameters.js';
import { IntelligenceClient } from '../src/modules/reproductive-analysis/intelligence-client.js';
import { FertilityRegistrar } from '../src/modules/reproductive-analysis/reproductive-analysis.module.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { computingNow } from './helpers/computing-now.js';

/**
 * M7.3 stage D (REP-006 headless half, REP-042, REP-045): the calendar end to end. The fertility rule used here is a
 * SYNTHETIC test rule that exists only while its tests run; no clinical rule is authored, seeded or approved. Without
 * a reviewed rule the calendar has no ovulation, no fertile window and no estimated phase, and the first tests prove it.
 */
const DAY = 86_400_000;
const datesLength = (from: string, to: string) => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY + 1;
const SYNTHETIC = { luteal_phase_days: 14, luteal_phase_spread_days: 2, fertile_days_before_ovulation: 5, fertile_days_after_ovulation: 1, bbt_baseline_days: 6, bbt_min_rise_celsius: 0.2, bbt_sustained_days: 3, bbt_ovulation_offset_days: 1, bbt_offset_spread_days: 1, bbt_min_readings_per_cycle: 10, lh_ovulation_offset_days: 1, lh_offset_spread_days: 1, max_interval_range_days_for_calendar: 7 };

describe('Cycle calendar (e2e, M7.3 stage D)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let compute: ReturnType<typeof computingNow>;
  let client: IntelligenceClient;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const iso = (date: Date) => date.toISOString().slice(0, 10);
  const day = (offset: number) => new Date(new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`).getTime() + offset * DAY);
  const calendar = (token: string, from: number, to: number, extra = '') => http().get(`/health/calendar?from=${iso(day(from))}&to=${iso(day(to))}${extra}`).set(bearer(token));
  const entry = (body: { days: Array<{ date: string }> }, offset: number) => body.days.find((item) => item.date === iso(day(offset))) as any;

  const account = async () => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    return { userId: created.userId, token: (await login(app, created)).accessToken };
  };
  /** Cycle records with 5-day periods whose last one started `daysAgo` days ago. */
  const cycles = async (userId: string, intervals: number[], daysAgo = 5) => {
    let start = -daysAgo - intervals.reduce((sum, value) => sum + value, 0);
    const ids: string[] = [];
    for (let index = 0; index <= intervals.length; index += 1) {
      ids.push((await prisma.cycleRecord.create({ data: { ...WORKFLOW_PROVENANCE.patientStructuredEntry, userId, periodStart: day(start), periodEnd: day(start + 4), cycleNotes: 'SENTINEL-NOTE' } })).id);
      if (index < intervals.length) start += intervals[index];
    }
    return ids;
  };
  const consent = () => {
    const access = app.get(AccessControlService);
    const original = access.authorize.bind(access);
    return vi.spyOn(access, 'authorize').mockImplementation((tx, req) => (req.purpose === 'CYCLE_PREDICTION' ? Promise.resolve({ authorized: true, reason: 'RESOURCE_OWNER' }) : original(tx, req)));
  };
  const predict = async (userId: string) => {
    expect((await compute.compute(userId, 'cycle-prediction', { findingType: 'next-period' })).status).toBe('WRITTEN');
  };
  const approveFertilityRule = async () => {
    const tag = randomUUID().replace(/-/g, '').slice(0, 12);
    await prisma.$executeRawUnsafe(`
      INSERT INTO "StaffAccount" ("id","email","displayName","status","updatedAt") VALUES ('m72-author','m72-author@fertility.test','Synthetic','ACTIVE',NOW()),('m72-reviewer','m72-reviewer@fertility.test','Synthetic','ACTIVE',NOW()) ON CONFLICT DO NOTHING;
      INSERT INTO "EvidenceSource" ("id","type","title","publisher","publicationYear","createdById","updatedAt","reliability","relevance","applicability","assessedById","assessedAt","nextAssessmentDue")
        VALUES ('m72-src','CLINICAL_GUIDELINE','Synthetic source','Synthetic publisher',2024,'m72-reviewer',NOW(),'HIGH','MODERATE','Synthetic applicability','m72-reviewer',NOW(),CURRENT_DATE + 365) ON CONFLICT DO NOTHING;
      INSERT INTO "RuleDefinition" ("id","key","kind","createdById") VALUES ('m72-def','${FERTILITY_RULE_KEY}','CALCULATION_METHOD','m72-author') ON CONFLICT DO NOTHING;
    `);
    const [{ next }] = await prisma.$queryRawUnsafe<{ next: number }[]>(`SELECT COALESCE(MAX("number"),0)+1 AS next FROM "RuleVersion" WHERE "ruleDefinitionId"='m72-def'`);
    const id = `m72-ver-${tag}`;
    await prisma.$executeRawUnsafe(`
      INSERT INTO "RuleVersion" ("id","ruleDefinitionId","number","healthDomains","analyticalPurpose","requiredInputs","method","rationale","limitations","parameters","authorId","updatedAt")
        VALUES ('${id}','m72-def',${Number(next)},ARRAY['synthetic-domain']::text[],'Synthetic purpose',ARRAY['synthetic.input']::text[],'Synthetic method','Synthetic rationale','Synthetic limitations','${JSON.stringify(SYNTHETIC)}'::jsonb,'m72-author',NOW());
      INSERT INTO "RuleVersionEvidence" ("ruleVersionId","evidenceSourceId") VALUES ('${id}','m72-src');
      UPDATE "RuleVersion" SET "status"='IN_REVIEW' WHERE "id"='${id}';
      UPDATE "RuleVersion" SET "status"='APPROVED',"reviewerId"='m72-reviewer',"approvedAt"=NOW(),"effectiveFrom"=NOW(),"lastReviewedOn"=CURRENT_DATE,"nextReviewDueOn"=CURRENT_DATE + 180 WHERE "id"='${id}';
    `);
    return id;
  };
  const retire = (id: string) => prisma.$executeRawUnsafe(`UPDATE "RuleVersion" SET "status"='RETIRED',"retiredAt"=NOW(),"retiredReason"='Synthetic retirement' WHERE "id"='${id}'`);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    compute = computingNow(app);
    client = app.get(IntelligenceClient);
  }, 120_000);

  afterEach(() => {
    vi.restoreAllMocks();
    (client as unknown as { breaker: { succeed(): void } }).breaker.succeed();
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.outboxEvent.updateMany({ where: { type: 'analysis.requested', status: { in: ['PENDING', 'PROCESSING'] } }, data: { status: 'DEAD', lockedAt: null, lockToken: null } });
    await app.close();
  });

  describe('the request', () => {
    it('needs a signed-in woman and two real calendar dates, no more than 366 days apart, in order', async () => {
      const her = await account();
      await http().get(`/health/calendar?from=${iso(day(0))}&to=${iso(day(5))}`).expect(401);
      for (const query of ['', `?from=${iso(day(0))}`, `?to=${iso(day(5))}`, '?from=2026-02-30&to=2026-03-02', '?from=2026-03-01&to=garbage', '?from=0000-01-01&to=0000-02-01', '?from=1899-12-31&to=1900-01-02', '?from=2200-12-30&to=2201-01-02', '?from=9999-12-01&to=9999-12-31', `?from=${iso(day(5))}&to=${iso(day(0))}`, `?from=${iso(day(0))}&to=${iso(day(5))}&asOf=2026-13-01`]) {
        const response = await http().get(`/health/calendar${query}`).set(bearer(her.token)).expect(400);
        expect(JSON.stringify(response.body)).not.toContain('garbage');
      }
      expect((await calendar(her.token, 0, 365).expect(200)).body.days).toHaveLength(366);
      await calendar(her.token, 0, 366).expect(400);
      expect((await calendar(her.token, 0, 0).expect(200)).body.days).toHaveLength(1);
      await http().get('/health/calendar?from=1900-01-01&to=1900-01-03').set(bearer(her.token)).expect(200);
      await http().get('/health/calendar?from=2200-12-29&to=2200-12-31').set(bearer(her.token)).expect(200);
    });

    it('is owner only: another account sees none of her periods', async () => {
      const her = await account();
      const other = await account();
      await cycles(her.userId, [28, 29, 27]);
      expect((await calendar(other.token, -30, 0).expect(200)).body.days.flatMap((item: { recorded: unknown[] }) => item.recorded)).toEqual([]);
      expect((await calendar(her.token, -30, 0).expect(200)).body.days.flatMap((item: { recorded: unknown[] }) => item.recorded).length).toBeGreaterThan(0);
    });
  });

  describe('what she recorded', () => {
    it('shows her recorded periods and observations as recorded facts and never her notes', async () => {
      const her = await account();
      const ids = await cycles(her.userId, [28, 29]);
      await prisma.cycleRecord.create({ data: { ...WORKFLOW_PROVENANCE.patientStructuredEntry, userId: her.userId, periodStart: day(-45), periodEnd: day(-41) } });
      const observation = await prisma.reproductiveObservation.create({ data: { ...WORKFLOW_PROVENANCE.patientStructuredEntry, userId: her.userId, cycleRecordId: ids[2], type: 'SPOTTING', observedOn: day(-2), valueCode: 'PRESENT' } });
      const body = (await calendar(her.token, -8, 0).expect(200)).body;
      expect(JSON.stringify(body)).not.toContain('SENTINEL-NOTE');
      const periodDays = body.days.filter((item: { recorded: Array<{ labelCode: string }> }) => item.recorded.some((r) => r.labelCode === 'RECORDED_PERIOD')).map((item: { date: string }) => item.date);
      expect(periodDays).toEqual([-5, -4, -3, -2, -1].map((offset) => iso(day(offset))));
      expect(entry(body, -5).recorded[0]).toMatchObject({ kind: 'RECORDED', recordId: ids[2], dayOfPeriod: 1 });
      expect(entry(body, -2).recorded).toEqual(expect.arrayContaining([expect.objectContaining({ labelCode: 'RECORDED_OBSERVATION', recordId: observation.id, type: 'SPOTTING', valueCode: 'PRESENT' })]));
      expect(entry(body, -5).phase).toMatchObject({ label: 'MENSTRUAL', basis: 'RECORDED', labelCode: 'PHASE_MENSTRUAL_RECORDED' });
    });
  });

  describe('without a reviewed fertility rule (the production state)', () => {
    it('shows the next-period estimate as an estimate, and no ovulation, no fertile window, no estimated phase', async () => {
      const her = await account();
      await cycles(her.userId, [28, 29, 27, 30, 28, 29]);
      consent();
      await predict(her.userId);
      const body = (await calendar(her.token, -6, 40).expect(200)).body;
      const estimated = body.days.flatMap((item: { estimated: Array<{ type: string; position: string; labelCode: string; current: boolean; disclaimers: string[] }> }) => item.estimated);
      expect(new Set(estimated.map((item: { type: string }) => item.type))).toEqual(new Set(['NEXT_PERIOD']));
      expect(estimated.some((item: { position: string }) => item.position === 'ESTIMATE')).toBe(true);
      expect(estimated.every((item: { labelCode: string; current: boolean; disclaimers: string[] }) => item.labelCode === 'ESTIMATED_PERIOD' && item.current === true && item.disclaimers.includes('NOT_CONTRACEPTION'))).toBe(true);
      expect(body.days.filter((item: { phase: { basis: string | null } }) => item.phase.basis === 'ESTIMATED')).toEqual([]);
      expect(entry(body, 0).phase).toMatchObject({ label: 'UNKNOWN', reason: 'NO_CURRENT_OVULATION_ESTIMATE' });
      expect(body.staleEstimates).toEqual([]);
      expect(body.estimatesSuppressed).toBeNull();
      const row = await prisma.cyclePrediction.findFirstOrThrow({ where: { userId: her.userId, type: 'NEXT_PERIOD' } });
      const inner = (row.metadata as { intervals: Array<{ level: number; lower: string; upper: string }> }).intervals[0];
      const shown = body.days.filter((item: { estimated: unknown[] }) => item.estimated.length > 0).map((item: { date: string }) => item.date);
      expect([shown[0], shown[shown.length - 1]]).toEqual([inner.lower, inner.upper]);          // the band shown is the inner (first) interval
      expect(inner.level).toBe(0.8);
      const bands = estimated.filter((item: { position: string }) => item.position === 'BAND');
      expect(bands.length).toBeGreaterThanOrEqual(2);                                      // the band around the estimate is shown too
      const point = body.days.find((item: { estimated: Array<{ position: string }> }) => item.estimated.some((e) => e.position === 'ESTIMATE'));
      expect(body.days.indexOf(point)).toBeGreaterThan(0);
    });

    it('shows the band of the 80% interval around the estimate, not the wider 90% one', async () => {
      const her = await account();
      await cycles(her.userId, [24, 31, 27, 35, 26, 32, 28, 33, 27, 30]);                  // varied enough that the two intervals differ
      consent();
      await predict(her.userId);
      const row = await prisma.cyclePrediction.findFirstOrThrow({ where: { userId: her.userId, type: 'NEXT_PERIOD' } });
      const [eighty, ninety] = (row.metadata as { intervals: Array<{ level: number; lower: string; upper: string }> }).intervals;
      expect([eighty.level, ninety.level]).toEqual([0.8, 0.9]);
      expect(eighty.lower).not.toBe(ninety.lower);                                          // the two bands are different, so the test can tell them apart
      const body = (await calendar(her.token, -6, 70).expect(200)).body;
      const shown = body.days.filter((item: { estimated: unknown[] }) => item.estimated.length > 0).map((item: { date: string }) => item.date);
      expect([shown[0], shown[shown.length - 1]]).toEqual([eighty.lower, eighty.upper]);
      expect(shown).toHaveLength(datesLength(eighty.lower, eighty.upper));
    });

    it('labels a window that starts after her latest period using that period\'s recorded end', async () => {
      const her = await account();
      await cycles(her.userId, [28, 29, 27]);                                              // the latest period ended yesterday
      const body = (await calendar(her.token, 2, 6).expect(200)).body;
      expect(body.days.map((item: { phase: { label: string; reason: string | null } }) => [item.phase.label, item.phase.reason])).toEqual(Array(5).fill(['UNKNOWN', 'NO_CURRENT_OVULATION_ESTIMATE']));
    });

    it('lists a stale estimate as stale, with no date, and shows no future date for it', async () => {
      const her = await account();
      await cycles(her.userId, [28, 29, 27, 30, 28, 29]);
      consent();
      await predict(her.userId);
      await prisma.cycleRecord.create({ data: { ...WORKFLOW_PROVENANCE.patientStructuredEntry, userId: her.userId, periodStart: day(0) } });
      const body = (await calendar(her.token, -6, 60).expect(200)).body;
      expect(body.days.flatMap((item: { estimated: unknown[] }) => item.estimated)).toEqual([]);
      expect(body.staleEstimates).toEqual([expect.objectContaining({ type: 'NEXT_PERIOD', findingId: expect.any(String), staleSince: expect.any(String) })]);
      expect(Object.keys(body.staleEstimates[0]).sort()).toEqual(['findingId', 'staleSince', 'type']);
    });
  });

  describe('with a reviewed fertility rule (a synthetic one, retired when its tests end)', () => {
    it('adds the ovulation, the fertile window and estimated phases between the recorded period and the next estimated one', async () => {
      const ruleId = await approveFertilityRule();
      try {
        await app.get(FertilityRegistrar).refresh();
        const her = await account();
        await cycles(her.userId, [28, 29, 27, 30, 28, 29]);
        consent();
        await predict(her.userId);
        expect((await compute.compute(her.userId, 'fertility-estimate', { findingType: 'ovulation-estimate' })).status).toBe('WRITTEN');
        const body = (await calendar(her.token, -6, 35).expect(200)).body;
        const types = new Set(body.days.flatMap((item: { estimated: Array<{ type: string }> }) => item.estimated.map((e) => e.type)));
        expect(types).toEqual(new Set(['NEXT_PERIOD', 'OVULATION', 'FERTILE_WINDOW']));
        const labels = body.days.map((item: { phase: { label: string } }) => item.phase.label);
        expect(labels).toEqual(expect.arrayContaining(['MENSTRUAL', 'FOLLICULAR', 'OVULATORY', 'LUTEAL', 'UNKNOWN']));
        const ovulation = body.days.find((item: { phase: { label: string } }) => item.phase.label === 'OVULATORY');
        const ovulationBands = body.days.flatMap((item: { estimated: Array<{ type: string; position: string }> }) => item.estimated).filter((e: { type: string; position: string }) => e.type === 'OVULATION' && e.position === 'BAND');
        expect(ovulationBands.length).toBeGreaterThanOrEqual(2);
        expect(ovulation.phase).toMatchObject({ basis: 'ESTIMATED', labelCode: 'PHASE_OVULATORY_ESTIMATED', current: true, methodVersion: expect.stringMatching(/^cycle-phase-mapping-1\.0\.0\+reproductive-fertility-engine/) });
        expect(ovulation.estimated.some((e: { type: string; position: string }) => e.type === 'OVULATION' && e.position === 'ESTIMATE')).toBe(true);
        const ordered = body.days.map((item: { phase: { label: string } }) => item.phase.label).filter((label: string) => ['FOLLICULAR', 'OVULATORY', 'LUTEAL'].includes(label));
        expect(ordered).toEqual([...ordered].sort((a: string, b: string) => ['FOLLICULAR', 'OVULATORY', 'LUTEAL'].indexOf(a) - ['FOLLICULAR', 'OVULATORY', 'LUTEAL'].indexOf(b)));
        expect(body.days.filter((item: { phase: { basis: string | null; findingId: string | null } }) => item.phase.basis === 'ESTIMATED').every((item: { phase: { findingId: string | null } }) => item.phase.findingId !== null)).toBe(true);
        // a new record makes everything stale at once: nothing estimated remains on the calendar
        await prisma.cycleRecord.create({ data: { ...WORKFLOW_PROVENANCE.patientStructuredEntry, userId: her.userId, periodStart: day(0) } });
        const after = (await calendar(her.token, -6, 35).expect(200)).body;
        expect(after.days.filter((item: { estimated: unknown[]; phase: { basis: string | null } }) => item.estimated.length > 0 || item.phase.basis === 'ESTIMATED')).toEqual([]);
        expect(new Set(after.staleEstimates.map((s: { type: string }) => s.type))).toEqual(new Set(['NEXT_PERIOD', 'OVULATION', 'FERTILE_WINDOW_START', 'FERTILE_WINDOW_END']));
      } finally {
        await retire(ruleId);
      }
    });

    it('suppresses every estimate and estimated phase while a pregnancy is ongoing, and keeps her recorded days', async () => {
      const ruleId = await approveFertilityRule();
      try {
        await app.get(FertilityRegistrar).refresh();
        const her = await account();
        await cycles(her.userId, [28, 29, 27, 30, 28, 29]);
        consent();
        await predict(her.userId);
        await compute.compute(her.userId, 'fertility-estimate', { findingType: 'ovulation-estimate' });
        await prisma.pregnancy.create({ data: { ...WORKFLOW_PROVENANCE.patientStructuredEntry, userId: her.userId, status: 'ONGOING', startedOn: day(-20), startedPrecision: 'DAY' } });
        const body = (await calendar(her.token, -6, 35).expect(200)).body;
        expect(body.estimatesSuppressed).toBe('PREGNANCY_ONGOING');
        expect(body.days.flatMap((item: { estimated: unknown[] }) => item.estimated)).toEqual([]);
        expect(body.staleEstimates).toEqual([]);
        expect(body.days.filter((item: { phase: { basis: string | null } }) => item.phase.basis === 'ESTIMATED')).toEqual([]);
        expect(entry(body, -5).phase.label).toBe('MENSTRUAL');
        expect(entry(body, 0).phase).toMatchObject({ label: 'UNKNOWN', reason: 'PREGNANCY_ONGOING' });
      } finally {
        await retire(ruleId);
      }
    });
  });

  describe('today, in her own time zone', () => {
    it('uses the zone she has set, UTC when she has none, and an explicit asOf over both', async () => {
      const moment = new Date('2026-03-01T11:00:00Z');
      vi.spyOn(CycleCalendarService.prototype as unknown as { now(): Date }, 'now').mockReturnValue(moment);
      const ahead = await account();
      const behind = await account();
      const none = await account();
      await prisma.userPreferences.upsert({ where: { userId: ahead.userId }, update: { timeZone: 'Pacific/Kiritimati' }, create: { userId: ahead.userId, timeZone: 'Pacific/Kiritimati', language: 'en' } });
      await prisma.userPreferences.upsert({ where: { userId: behind.userId }, update: { timeZone: 'Pacific/Pago_Pago' }, create: { userId: behind.userId, timeZone: 'Pacific/Pago_Pago', language: 'en' } });
      const ask = (token: string, extra = '') => http().get(`/health/calendar?from=2026-02-27&to=2026-03-03${extra}`).set(bearer(token)).expect(200).then((response) => response.body);
      const today = (body: { days: Array<{ date: string; isToday: boolean }> }) => body.days.filter((item) => item.isToday).map((item) => item.date);
      expect(today(await ask(ahead.token))).toEqual(['2026-03-02']);
      expect(today(await ask(behind.token))).toEqual(['2026-03-01']);
      expect(today(await ask(none.token))).toEqual(['2026-03-01']);
      expect((await ask(none.token)).timeZone).toBe('UTC');
      expect(today(await ask(ahead.token, '&asOf=2026-02-28'))).toEqual(['2026-02-28']);
      expect((await ask(ahead.token)).timeZone).toBe('Pacific/Kiritimati');
      expect((await ask(ahead.token)).asOfSupplied).toBe(false);
      expect((await ask(ahead.token, '&asOf=2026-02-28')).asOfSupplied).toBe(true);
    });
  });
});
