import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';

import { PrismaService } from '../database/prisma/prisma.service.js';
import { ConsentPolicyStatus } from '../generated/prisma/client.js';
import { CONSENT_PURPOSES } from '../modules/consent/consent-purposes.js';
import { ReportsService } from '../modules/reports/reports.service.js';
import { assertDemoDatabase } from '../modules/demo/demo-mode.js';
import { ProactiveEngine } from '../modules/proactive/engine.js';

/**
 * The demonstration woman (M14.4 stage G; the owner's decision on demonstration approvals, 2026-12-18). **Made-up data in a demonstration or
 * test database only**: this refuses to run anywhere else, creates one synthetic account through the real routes, gives her five things to be
 * pointed out and one finished report. Nothing here changes a rule, an approval or a status; every item and the report say what they are made of.
 */
const PURPOSES = ['PERSONALISATION', 'PERSONAL_HEALTH_MANAGEMENT', 'DOCUMENT_REVIEW', 'CROSS_CONDITION_INTELLIGENCE', 'CYCLE_PREDICTION'] as const;
const DAY = 86_400_000;
const day = (offset: number) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);

export { assertDemoDatabase };

export interface DemoResult {
  email: string;
  password: string;
  userId: string;
  items: Array<{ kind: string; id: string }>;
  reportId: string | null;
  artefactId: string | null;
}

export async function seedProactiveDemo(app: INestApplication, baseUrl: string, databaseUrl = process.env.DATABASE_URL): Promise<DemoResult> {
  assertDemoDatabase(databaseUrl);
  const prisma = app.get(PrismaService);
  const call = async <T = any>(method: string, path: string, body?: unknown, token?: string, expect = 200): Promise<T> => {
    const response = await fetch(`${baseUrl}${path}`, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    if (response.status >= 300 && response.status !== expect) throw new Error(`DEMO_STEP_FAILED: ${method} ${path} answered ${response.status} ${(await response.text()).slice(0, 160)}`);
    return (response.status === 204 ? undefined : await response.json()) as T;
  };

  const email = `demo.proactive.${randomUUID().slice(0, 8)}@femme.test`;
  const password = `Demo-${randomUUID()}!`;
  await call('POST', '/auth/register', { email, password }, undefined, 201);
  const user = await prisma.user.update({ where: { email }, data: { status: 'ACTIVE', emailVerifiedAt: new Date() }, select: { id: true } });
  const token = (await call<{ accessToken: string }>('POST', '/auth/login', { email, password })).accessToken;

  // consent through the real route; a plainly named demonstration policy is made only where the database has none
  for (const key of PURPOSES) {
    const purpose = CONSENT_PURPOSES[key];
    let policy = await prisma.consentPolicy.findFirst({ where: { purposeKey: purpose.key, status: ConsentPolicyStatus.ACTIVE, isLegacy: false, effectiveAt: { lte: new Date() }, OR: [{ retiredAt: null }, { retiredAt: { gt: new Date() } }] }, orderBy: { effectiveAt: 'desc' }, select: { id: true } });
    policy ??= await prisma.consentPolicy.create({ data: { type: purpose.consentType, purposeKey: purpose.key, version: `demo-${randomUUID()}`, title: `Demonstration: ${purpose.title}`, summary: 'Demonstration only, not legal text.', policyText: 'Demonstration only. Not legal text, not reviewed.', status: ConsentPolicyStatus.ACTIVE, effectiveAt: new Date(Date.now() - 1000) }, select: { id: true } });
    await call('POST', '/consent/grant', { policyId: policy.id, accepted: true }, token, 201);
  }

  // five things in her records that FEMME can notice (all made up)
  await call('POST', '/health/symptoms', { name: 'Demo headache', startedOn: { value: day(-6), precision: 'DAY' } }, token, 201);
  await call('POST', '/health/cycles', { periodStart: day(-20) }, token, 201);
  const medicine = await call<{ id: string }>('POST', '/health/medications', { name: 'Demo medicine' }, token, 201);
  await prisma.$executeRaw`UPDATE "Medication" SET "updatedAt" = now() - interval '100 days' WHERE "id" = ${medicine.id}`;
  await call('POST', '/health/events', { type: 'APPOINTMENT', title: 'Demo visit', occurredOn: { value: day(3), precision: 'DAY' } }, token, 201);
  await call('POST', '/life-stage/transitions', { stage: 'TRACKING', day: day(-2) }, token);

  // she switches the engine on and asks it to look: up to five items, in the app only, never a notification
  await call('PUT', '/personalisation/preferences/proactive.master', { value: 'ON' }, token);
  const counts = await app.get(ProactiveEngine).runForWoman(user.id, new Date(), { lookNow: true });
  const list = await call<{ items: Array<{ id: string; kind: string }> }>('GET', '/proactive/items', undefined, token);
  const items = list.items.map((item) => ({ kind: item.kind, id: item.id }));
  if (counts.created === 0 || items.length === 0) throw new Error('DEMO_STEP_FAILED: nothing was pointed out');

  // a real report, made from the appointment item exactly as she would: a draft, approved by her, rendered
  let reportId: string | null = null;
  let artefactId: string | null = null;
  const visit = items.find((item) => item.kind === 'APPOINTMENT_PREP');
  if (visit) {
    const prepared = await call<{ reportId: string }>('POST', `/proactive/items/${visit.id}/prepare-summary`, {}, token);
    const draft = await call<{ modelHash: string }>('GET', `/reports/${prepared.reportId}`, undefined, token);
    await call('POST', `/reports/${prepared.reportId}/approve`, { modelHash: draft.modelHash }, token);
    // approving queues the render; the worker usually has it done at once, and if it has not, it is done here
    let rendered = 'PENDING';
    for (let attempt = 0; attempt < 12 && rendered !== 'READY'; attempt += 1) {
      const status = (await call<{ status: string }>('GET', `/reports/${prepared.reportId}`, undefined, token)).status;
      if (status === 'READY') rendered = 'READY';
      else if (attempt >= 4 && status === 'APPROVED') rendered = await app.get(ReportsService).render(prepared.reportId);
      else await new Promise((resolve) => setTimeout(resolve, 250));
    }
    if (rendered === 'READY') {
      reportId = prepared.reportId;
      artefactId = (await call<{ reports: Array<{ id: string }> }>('GET', '/reports', undefined, token)).reports[0]?.id ?? null;
    }
  }
  return { email, password, userId: user.id, items, reportId, artefactId };
}
