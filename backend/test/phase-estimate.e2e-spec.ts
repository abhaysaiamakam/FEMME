import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { RuleRegistryService } from '../src/modules/governance/rules/rule-registry.service.js';
import { FERTILITY_RULE_KEY } from '../src/modules/reproductive-analysis/fertility-parameters.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';

/** The phase estimate (owner decision, 2026-12-24). Synthetic data only; the rule's numbers are stubbed, never approved here. */
describe('phase estimate (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  let policyId = '';
  let createdPolicy: string | null = null;
  let rule: unknown = null;
  const saved = process.env.FEMME_DEMO;
  const http = () => request(app.getHttpServer());
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const approved = { key: FERTILITY_RULE_KEY, version: 1, kind: 'CALCULATION_METHOD', parameters: {
    luteal_phase_days: 14, luteal_phase_spread_days: 2, fertile_days_before_ovulation: 5, fertile_days_after_ovulation: 1, bbt_baseline_days: 6, bbt_min_rise_celsius: 0.2,
    bbt_sustained_days: 3, bbt_ovulation_offset_days: 1, bbt_offset_spread_days: 1, bbt_min_readings_per_cycle: 10, lh_ovulation_offset_days: 1, lh_offset_spread_days: 1,
    max_interval_range_days_for_calendar: 7,
  } };

  async function woman(consented = true) {
    const user = await createVerifiedAccount(app, prisma);
    users.push(user.userId);
    const auth = { Authorization: `Bearer ${(await login(app, user)).accessToken}` };
    if (consented) await http().post('/consent/grant').set(auth).send({ policyId, accepted: true }).expect(201);
    return auth;
  }
  async function withCycle(start: number, length: number) {
    const auth = await woman();
    await http().post('/health/cycles').set(auth).send({ periodStart: ago(start) }).expect(201);
    await http().put('/health/profile/me/reproductive-history').set(auth).send({ usualCycleLengthDays: length }).expect(200);
    return auth;
  }
  const phase = async (auth: Record<string, string>) => (await http().get('/health/cycle-predictions/phase-estimate').set(auth).expect(200)).body;

  beforeAll(async () => {
    process.env.FEMME_DEMO = 'on';
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const rules = app.get(RuleRegistryService);
    rules.latestApproved = (async () => {
      if (!rule) throw new (await import('@nestjs/common')).NotFoundException();
      return rule;
    }) as never;
    const active = await prisma.consentPolicy.findFirst({ where: { purposeKey: 'CYCLE_PREDICTION', status: 'ACTIVE' } });
    const made = active ?? (await prisma.consentPolicy.create({
      data: { type: 'AI_PROCESSING', purposeKey: 'CYCLE_PREDICTION', version: `e2e-phase-${Date.now()}`, title: 'Test only', summary: 'Test only.', policyText: 'Test only.', status: 'ACTIVE', effectiveAt: new Date(Date.now() - 1000) },
    }));
    createdPolicy = active ? null : made.id;
    policyId = made.id;
  }, 180_000);
  afterAll(async () => {
    if (saved === undefined) delete process.env.FEMME_DEMO; else process.env.FEMME_DEMO = saved;
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    if (createdPolicy) await prisma.consentPolicy.delete({ where: { id: createdPolicy } });
    await app.close();
  });

  it('gives no phase without an approved rule', async () => {
    rule = null;
    expect(await phase(await withCycle(12, 28))).toMatchObject({ status: 'NO_METHOD', today: null, ranges: [] });
  });

  it('names today’s phase and the ranges of this cycle, with its limits', async () => {
    rule = approved;
    const body = await phase(await withCycle(12, 28));
    expect(body).toMatchObject({ status: 'ESTIMATE', today: 'OVULATORY', cycleDay: 13 });
    expect(body.ranges).toEqual([
      { phase: 'MENSTRUAL', from: ago(12), to: ago(8) },
      { phase: 'FOLLICULAR', from: ago(7), to: ago(1) },
      { phase: 'OVULATORY', from: ago(0), to: ago(-4) },
      { phase: 'LUTEAL', from: ago(-5), to: ago(-15) },
    ]);
    expect(body.message).toMatch(/guess.*not clinically reviewed.*contraception/);
    expect((await phase(await withCycle(1, 28))).today).toBe('MENSTRUAL');
    expect((await phase(await withCycle(22, 28))).today).toBe('LUTEAL');
  });

  it('gives nothing without consent, outside the demonstration, or once the dates have passed', async () => {
    rule = approved;
    expect(await phase(await woman(false))).toMatchObject({ status: 'CONSENT_NEEDED', today: null, ranges: [] });
    expect(await phase(await withCycle(60, 28))).toMatchObject({ status: 'DATE_PASSED', today: null });
    const her = await withCycle(5, 28);
    process.env.FEMME_DEMO = 'off';
    expect((await phase(her)).status).toBe('UNAVAILABLE');
    process.env.FEMME_DEMO = 'on';
  });
});
