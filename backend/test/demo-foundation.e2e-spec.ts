import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { loadDemoFoundation, REVIEWERS, type LoadReport } from '../src/cli/demo-loader.js';
import { assertDemoRuntime, DEMO_HEADER, DEMO_HEADER_VALUE } from '../src/modules/demo/demo-mode.js';
import { RuleRegistryService } from '../src/modules/governance/rules/rule-registry.service.js';
import { HelpResourcesService } from '../src/modules/safety/help-resources.service.js';
import { checkDemoReadiness, allOpen } from '../src/cli/demo-check.js';
import { adminUrl, runDemoDb } from '../src/cli/demo-db.js';
import { RelationshipFindingService } from '../src/modules/cross-condition/relationship/relationship-finding.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createScratchDatabase, migrateDeploy, type ScratchDatabase } from './helpers/scratch-database.js';

/**
 * H0 stages A to C: demonstration mode and the governed foundation of a demonstration database, on a scratch database (never femme_test, whose
 * other suites expect no approved rule). Real governance services, made-up reviewers, synthetic data only.
 */
describe('Demonstration foundation (e2e, H0)', () => {
  let db: ScratchDatabase;
  let app: INestApplication;
  let prisma: PrismaService;
  let first: LoadReport;
  let beforeLoad: { relationships: number; safety: number };
  const saved: Record<string, string | undefined> = {};
  const env = () => ({ FEMME_DEMO: 'on', NODE_ENV: 'test', FEMME_CONTENT_PUBLISHING: 'enabled', FEMME_CONTENT_SERVING: 'enabled', FEMME_CONDITION_MODULES: 'preview' });

  beforeAll(async () => {
    db = await createScratchDatabase('femme_demo');
    const migrated = migrateDeploy(db.url);
    expect(migrated.ok, migrated.output).toBe(true);
    for (const [key, value] of Object.entries({ DATABASE_URL: db.url, ...env() })) { saved[key] = process.env[key]; process.env[key] = value; }
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const registry = app.get(RuleRegistryService);
    beforeLoad = { relationships: (await registry.approvedRelationships()).length, safety: (await registry.approvedSafetyRules()).length };
    first = await loadDemoFoundation(app);
  }, 300_000);
  afterAll(async () => {
    await app?.close();
    for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    await db?.drop();
  });

  describe('demonstration mode (D1)', () => {
    it('says so on every response, including a refusal', async () => {
      for (const path of ['/health', '/proactive/items']) {
        const response = await request(app.getHttpServer()).get(path);
        expect(response.headers[DEMO_HEADER.toLowerCase()], path).toBe(DEMO_HEADER_VALUE);
      }
    });

    it('tells a signed-in screen that this is a demonstration, and a signed-out one nothing', async () => {
      await request(app.getHttpServer()).get('/demo/status').expect(401);
      const account = await createVerifiedAccount(app, prisma);
      const token = (await login(app, account)).accessToken;
      const body = (await request(app.getHttpServer()).get('/demo/status').set({ Authorization: `Bearer ${token}` }).expect(200)).body;
      expect(body).toMatchObject({ demonstration: true, clinicallyReviewed: false });
      expect(body.notice).toContain('made-up reviewers');
    });

    it.each([
      ['production', { NODE_ENV: 'production', FEMME_DEMO: 'on', DATABASE_URL: 'postgresql://u:p@h:5434/femme_demo' }],
      ['the development database', { NODE_ENV: 'development', FEMME_DEMO: 'on', DATABASE_URL: 'postgresql://u:p@h:5433/femme' }],
      ['an unnamed database', { NODE_ENV: 'development', FEMME_DEMO: 'on' }],
      ['a staging name', { NODE_ENV: 'development', FEMME_DEMO: 'on', DATABASE_URL: 'postgresql://u:p@h:5434/femme_staging' }],
    ])('refuses to start in %s', (_, environment) => {
      expect(() => assertDemoRuntime(environment)).toThrow('DEMO_REFUSED');
    });

    it('does nothing when it is off, and starts for a demonstration, test or scratch database', () => {
      expect(() => assertDemoRuntime({ NODE_ENV: 'production' })).not.toThrow();
      expect(() => assertDemoRuntime({ NODE_ENV: 'development', FEMME_DEMO: 'on', DATABASE_URL: 'postgresql://u:p@h:5434/femme_demo' })).not.toThrow();
    });
  });

  describe('the loader (D2 to D6)', () => {
    it('created three made-up reviewers, named as such, who are clinical reviewers and nothing else', async () => {
      const accounts = await prisma.staffAccount.findMany({ where: { email: { in: REVIEWERS.map((r) => r.email) } }, include: { roles: true } });
      expect(accounts.map((a) => a.displayName).sort()).toEqual(REVIEWERS.map((r) => r.displayName).sort());
      for (const account of accounts) { expect(account.displayName).toContain('not a clinician'); expect(account.roles.map((r) => r.role)).toEqual(['CLINICAL_REVIEWER']); expect(account.passwordHash).toBeNull(); expect(account.mfaEnabledAt).toBeNull(); }
    });

    it('approved every governed rule through the real services: twenty-five relationships, fifteen safety rules, four parameter rules', async () => {
      expect(first.rules.created).toBe(46);
      const registry = app.get(RuleRegistryService);
      expect((await registry.approvedRelationships()).length).toBe(27);
      expect((await registry.approvedSafetyRules()).length).toBe(15);
      for (const key of ['fertility-method-parameters', 'cycle-variability-threshold', 'pattern-discovery', 'contraction-guidance-threshold']) expect((await registry.latestApproved(key)).key).toBe(key);
    });

    it('never let a rule be approved by its author, and kept the audit', async () => {
      const versions = await prisma.ruleVersion.findMany({ where: { status: 'APPROVED' }, select: { authorId: true, reviewerId: true } });
      expect(versions.length).toBe(46);
      for (const version of versions) expect(version.authorId).not.toBe(version.reviewerId);
      const approvals = await prisma.auditEvent.findMany({ where: { metadata: { path: ['operation'], equals: 'rule_version_approved' } } });
      expect(approvals).toHaveLength(46);
      const names = await prisma.staffAccount.findMany({ where: { id: { in: approvals.map((event) => event.staffActorId ?? '') } }, select: { displayName: true } });
      expect(new Set(names.map((n) => n.displayName))).toEqual(new Set(['Demo reviewer 1 (not a clinician)']));
    });

    it('assessed every evidence source, saying it is a demonstration assessment', async () => {
      const sources = await prisma.evidenceSource.findMany();
      expect(sources.length).toBeGreaterThan(10);
      for (const source of sources) { expect(source.reliability).not.toBe('NOT_ASSESSED'); expect(source.applicability).toContain('Demonstration'); }
    });

    it('published the five guidance texts (three safety, two pregnancy tools), the 96 pregnancy items and a help listing that is plainly not a real service', async () => {
      expect(first.content.published).toBe(150);
      const answer = await app.get(HelpResourcesService).answer('in', 'en');
      expect(answer.state).toBe('VERIFIED');
      expect(answer.resources[0]).toMatchObject({ service: 'Demonstration helpline, not a real service' });
      expect(answer.resources[0]?.contact).toBe('This is a demonstration; no number is listed');
    });

    it('activated consent policies only as the development bootstrap does, still marked not legally reviewed', async () => {
      expect(first.consentPolicies).toBe('BOOTSTRAPPED');
      const active = await prisma.consentPolicy.findMany({ where: { status: 'ACTIVE' } });
      expect(active.length).toBeGreaterThan(5);
      for (const policy of active) expect(policy.reviewStatus).toBe('NOT_LEGALLY_REVIEWED');
    });

    it('changes nothing when run again', async () => {
      const counts = async () => ({ rules: await prisma.ruleVersion.count(), sources: await prisma.evidenceSource.count(), content: await prisma.contentVersion.count(), staff: await prisma.staffAccount.count(), policies: await prisma.consentPolicy.count() });
      const before = await counts();
      const again = await loadDemoFoundation(app);
      expect(await counts()).toEqual(before);
      expect(again).toMatchObject({ consentPolicies: 'ALREADY_ACTIVE', rules: { created: 0, approved: 0, alreadyApproved: 46 }, content: { published: 0, alreadyPublished: 150 } });
    });

    it('refuses to run when demonstration mode is off, or the database is not a demonstration one', async () => {
      process.env.FEMME_DEMO = 'off';
      await expect(loadDemoFoundation(app)).rejects.toThrow('DEMO_REFUSED');
      process.env.FEMME_DEMO = 'on';
      const url = process.env.DATABASE_URL;
      process.env.DATABASE_URL = 'postgresql://u:p@localhost:5433/femme';
      await expect(loadDemoFoundation(app)).rejects.toThrow('DEMO_REFUSED');
      process.env.DATABASE_URL = url;
    });
  });

  describe('the readiness check and the database commands (D5, D6)', () => {
    it('shows every gate open after the loader, and names the ones that are not', async () => {
      const gates = await checkDemoReadiness(app, { ...process.env, ...env(), DATABASE_URL: db.url, FEMME_INTELLIGENCE_URL: 'http://intelligence.test' }, async () => true);
      expect(allOpen(gates), JSON.stringify(gates.filter((g) => !g.ok))).toBe(true);
      expect(gates.map((g) => g.name)).toEqual(expect.arrayContaining(['Relationships approved', 'Safety rules approved', 'A help listing is verified', 'Intelligence service answers']));
      const closed = await checkDemoReadiness(app, { ...process.env, ...env(), DATABASE_URL: db.url, FEMME_CONTENT_SERVING: undefined, FEMME_INTELLIGENCE_URL: 'http://intelligence.test' }, async () => false);
      expect(allOpen(closed)).toBe(false);
      expect(closed.filter((g) => !g.ok).map((g) => g.name)).toEqual(expect.arrayContaining(['FEMME_CONTENT_SERVING is enabled', 'Intelligence service answers']));
    });

    it('never prints an AI key', async () => {
      const gates = await checkDemoReadiness(app, { ...process.env, ...env(), DATABASE_URL: db.url, FEMME_AI_PROVIDER: 'claude', FEMME_AI_API_KEY: 'sk-secret-value' }, async () => true);
      expect(JSON.stringify(gates)).not.toContain('sk-secret-value');
      expect(gates.find((g) => g.name === 'FEMME AI provider')?.detail).toBe('claude, key set');
    });

    it('makes and removes a demonstration database by its name only, and never touches femme_test or the development database', async () => {
      const name = `femme_demo_h0${Math.random().toString(16).slice(2, 8)}`;
      const url = new URL(db.url); url.pathname = `/${name}`;
      const environment = { FEMME_DEMO: 'on', DATABASE_URL: url.toString(), DEMO_ADMIN_DATABASE_URL: db.url };
      const lines: string[] = [];
      await runDemoDb('create', environment, (line) => lines.push(line));
      await runDemoDb('create', environment, (line) => lines.push(line));
      expect(lines[0]).toContain('created');
      expect(lines[1]).toContain('already exists');
      expect(await db.query('SELECT 1 FROM pg_database WHERE datname = $1', [name])).toHaveLength(1);
      await runDemoDb('drop', environment, (line) => lines.push(line));
      expect(await db.query('SELECT 1 FROM pg_database WHERE datname = $1', [name])).toHaveLength(0);
      for (const refused of ['femme_test', 'femme', 'femme_scratch', 'postgres']) {
        const u = new URL(db.url); u.pathname = `/${refused}`;
        await expect(runDemoDb('drop', { FEMME_DEMO: 'on', DATABASE_URL: u.toString() }, () => undefined), refused).rejects.toThrow('DEMO_REFUSED');
      }
      await expect(runDemoDb('create', { DATABASE_URL: url.toString() }, () => undefined)).rejects.toThrow('DEMO_REFUSED');
      await expect(runDemoDb('truncate', environment, () => undefined)).rejects.toThrow('Usage');
      expect(adminUrl('postgresql://u:p@h:5434/femme_demo?schema=public', undefined)).toBe('postgresql://u:p@h:5434/postgres');
    });
  });

  describe('the proof: with the foundation loaded a woman gets a real cross-condition finding (D7)', () => {
    it('had no approved relationship or safety rule before the loader, so nothing could run', () => {
      expect(beforeLoad).toEqual({ relationships: 0, safety: 0 });
    });

    it('gets a current finding, from an approved relationship, with its rule, its records and its limits', async () => {
      const account = await createVerifiedAccount(app, prisma);
      const auth = { Authorization: `Bearer ${(await login(app, account)).accessToken}` };
      const policy = await prisma.consentPolicy.findFirstOrThrow({ where: { purposeKey: 'CROSS_CONDITION_INTELLIGENCE', status: 'ACTIVE' } });
      await request(app.getHttpServer()).post('/consent/grant').set(auth).send({ policyId: policy.id, accepted: true }).expect(201);
      const DAY = 86_400_000;
      const d = (n: number) => new Date(Date.now() - n * DAY).toISOString().slice(0, 10);
      const post = (path: string, body: object) => request(app.getHttpServer()).post(path).set(auth).send(body).expect(201);
      for (let cycle = 8; cycle >= 1; cycle -= 1) {
        const start = cycle * 28 + 3;
        await post('/health/cycles', { periodStart: d(start), periodEnd: d(start - 4) });
        if (cycle !== 4) await post('/health/symptoms', { name: 'Headache', startedOn: { value: d(start - (cycle % 2 === 0 ? 1 : 0)), precision: 'DAY' } });
        await post('/health/symptoms', { name: 'Headache', startedOn: { value: d(start - 12), precision: 'DAY' } });
        await post('/health/symptoms', { name: 'Nausea', startedOn: { value: d(start - 16), precision: 'DAY' } });
        await post('/health/symptoms', { name: 'Fatigue', startedOn: { value: d(start - 20), precision: 'DAY' } });
      }
      const done = await app.get(RelationshipFindingService).refresh(account.userId, d(0));
      expect(done.find((item) => item.relationship === 'cycle-headache')).toEqual({ relationship: 'cycle-headache', outcome: 'WRITTEN' });
      const findings = (await request(app.getHttpServer()).get('/health/findings').set(auth).expect(200)).body as Array<{ subjectKey: string; outcome: string; current: boolean; rules: Array<{ key: string }>; limitations: string[]; inputs: unknown[]; consentPurpose: string }>;
      const finding = findings.find((item) => item.subjectKey === 'cycle-headache')!;
      expect(finding).toMatchObject({ outcome: 'RESULT', current: true, consentPurpose: 'CROSS_CONDITION_INTELLIGENCE' });
      expect(finding.rules).toEqual([expect.objectContaining({ key: 'cycle-headache' })]);
      expect(finding.inputs.length).toBeGreaterThan(5);
      expect(finding.limitations.join(' ')).toContain('COUNTS_ONLY_WHAT_SHE_RECORDED');
    });
  });
  describe('H3 stage B: pregnancy education is served after the loader, as demonstration content', () => {
    it('serves a week, a trimester and a medicines item from the published, approved texts, and every one of the 96 is published', async () => {
      const account = await createVerifiedAccount(app, prisma);
      const auth = { Authorization: `Bearer ${(await login(app, account)).accessToken}` };
      const http = () => request(app.getHttpServer());
      const week = (await http().get('/content/pregnancy-week-28?language=en').set(auth).expect(200)).body;
      expect(JSON.stringify(week)).toMatch(/moving less than usual/);
      expect(JSON.stringify(week)).toMatch(/not been clinically reviewed/);
      expect(JSON.stringify((await http().get('/content/pregnancy-trimester-3?language=en').set(auth).expect(200)).body)).toMatch(/maternity unit/);
      const medicines = JSON.stringify((await http().get('/content/pregnancy-topic-medication-safety-general?language=en').set(auth).expect(200)).body);
      expect(medicines).toMatch(/Do not stop a prescribed medicine on your own/);
      expect(medicines).not.toMatch(/\b(is safe|are safe|normal)\b/i);
      await http().get('/content/pregnancy-week-03?language=en').set(auth).expect(404);
      const published = await prisma.contentItem.count({ where: { key: { startsWith: 'pregnancy-' }, versions: { some: { status: 'PUBLISHED' } } } });
      expect(published).toBe(96);
      await prisma.user.delete({ where: { id: account.userId } });
    });
  });

  describe('H4 stage B: wellness content is served after the loader, as demonstration content', () => {
    it('serves a breathing item, a cycle-phase item, a pregnancy movement item and a mental wellbeing item, each with its notices, and all 42 are published', async () => {
      const account = await createVerifiedAccount(app, prisma);
      const auth = { Authorization: `Bearer ${(await login(app, account)).accessToken}` };
      const http = () => request(app.getHttpServer());
      const get = async (key: string) => JSON.stringify((await http().get(`/content/${key}?language=en`).set(auth).expect(200)).body);
      for (const key of ['wellness-breathing-slow', 'wellness-nutrition-phase-luteal', 'wellness-pregnancy-movement-general', 'wellness-mental-low-mood']) {
        const body = await get(key);
        expect(body, key).toMatch(/not medical or mental healthcare/);
        expect(body, key).toMatch(/not been clinically reviewed/);
      }
      expect(await get('wellness-pregnancy-movement-stop-signs')).toMatch(/moving less than usual/);
      expect(await get('wellness-mental-low-mood')).toMatch(/help listings for your region/);
      expect(await get('wellness-nutrition-phase-luteal')).toMatch(/estimate from your own records/);
      await http().get('/content/wellness-weight-loss?language=en').set(auth).expect(404);
      const published = await prisma.contentItem.count({ where: { key: { startsWith: 'wellness-' }, versions: { some: { status: 'PUBLISHED' } } } });
      expect(published).toBe(42);
      await prisma.user.delete({ where: { id: account.userId } });
    });
  });

  describe('H3: the urgent pregnancy tools use the approved rule and wording, and say nothing is normal', () => {
    it('reaches the contraction limit from the approved rule and serves the approved wording for both tools', async () => {
      const account = await createVerifiedAccount(app, prisma);
      await prisma.userPreferences.create({ data: { userId: account.userId, timeZone: 'UTC', language: 'en' } });
      const auth = { Authorization: `Bearer ${(await login(app, account)).accessToken}` };
      const http = () => request(app.getHttpServer());
      const startedOn = new Date(Date.now() - 120 * 86_400_000).toISOString().slice(0, 10);
      const pregnancyId = (await http().post('/health/profile/me/pregnancies').set(auth).send({ status: 'ONGOING', startedOn: { value: startedOn, precision: 'DAY' } }).expect(201)).body.id as string;
      const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
      const contractions = `/health/pregnancy/${pregnancyId}/contractions`;
      // fourteen contractions, five minutes apart and 65 seconds long, over sixty-five minutes
      for (let n = 0; n < 14; n += 1) await http().post(contractions).set(auth).send({ startedAt: at(70 - n * 5), endedAt: new Date(Date.parse(at(70 - n * 5)) + 65_000).toISOString() }).expect(201);
      const view = (await http().get(contractions).set(auth).expect(200)).body;
      expect(view.rule).toMatchObject({ key: 'contraction-guidance-threshold' });
      expect(view.patternReachesLimit).toBe(true);
      expect(view.guidance).toMatchObject({ source: 'APPROVED_CONTENT', key: 'safety-contractions-pattern' });
      expect(view.guidance.body).toMatch(/contact your maternity unit now/i);
      const worried = (await http().post(`/health/pregnancy/${pregnancyId}/movement-sessions`).set(auth).send({ startedAt: at(30), endedAt: at(10), movements: 3, worried: true }).expect(201)).body;
      expect(worried.guidance).toMatchObject({ source: 'APPROVED_CONTENT', key: 'safety-reduced-movements' });
      for (const text of [view.guidance.body, worried.guidance.body]) expect(text).not.toMatch(/\b(normal|nothing to worry|you can wait|safe to wait)\b/i);
      await prisma.user.delete({ where: { id: account.userId } });
    });
  });
});
