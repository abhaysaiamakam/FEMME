import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CyclePredictionsService } from '../src/modules/cycle-predictions/cycle-predictions.service.js';
import { FindingsProvider } from '../src/modules/proactive/providers/findings.provider.js';
import { ReadinessProvider } from '../src/modules/proactive/providers/readiness.provider.js';

import { loadDemoFoundation } from '../src/cli/demo-loader.js';
import { seedDemoWomen, seedPostpartumWoman, type DemoWoman } from '../src/cli/demo-women.js';
import { RelationshipFindingService } from '../src/modules/cross-condition/relationship/relationship-finding.service.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createScratchDatabase, migrateDeploy, type ScratchDatabase } from './helpers/scratch-database.js';

/**
 * H2 stage A and B: the demonstration women, written through the application's own services into a scratch database, and what the engine
 * finds in them. The patterns are planted as probabilities in the generator; the findings are the engine's own. Synthetic data only.
 */
describe('The demonstration women (e2e, H2)', () => {
  let db: ScratchDatabase;
  let app: INestApplication;
  let women: DemoWoman[];
  const saved: Record<string, string | undefined> = {};
  let kavya: DemoWoman | null = null;
  const LAST = '2026-12-15';
  // the rules were approved today, so a finding is evaluated from today
  const TODAY = new Date().toISOString().slice(0, 10);

  beforeAll(async () => {
    db = await createScratchDatabase('femme_demo');
    expect(migrateDeploy(db.url).ok).toBe(true);
    const env = { DATABASE_URL: db.url, FEMME_DEMO: 'on', NODE_ENV: 'test', FEMME_CONTENT_PUBLISHING: 'enabled', FEMME_CONTENT_SERVING: 'enabled', FEMME_CONDITION_MODULES: 'preview' };
    for (const [key, value] of Object.entries(env)) { saved[key] = process.env[key]; process.env[key] = value; }
    app = await createTestApp();
    await loadDemoFoundation(app);
    await app.listen(0, '127.0.0.1');
    women = await seedDemoWomen(app, (await app.getUrl()).replace('[::1]', '127.0.0.1'), { lastDay: LAST });
    kavya = await seedPostpartumWoman(app, (await app.getUrl()).replace('[::1]', '127.0.0.1'), { lastDay: LAST });
  }, 900_000);
  afterAll(async () => {
    await app?.close();
    for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    await db?.drop();
  });

  const finding = async (who: string, key: string) => {
    const woman = women.find((item) => item.key === who)!;
    const login = await request(app.getHttpServer()).post('/auth/login').send({ email: woman.email, password: woman.password });
    const auth = { Authorization: `Bearer ${login.body.accessToken as string}` };
    const rows = (await request(app.getHttpServer()).get('/health/findings').set(auth).expect(200)).body as Array<{ subjectKey: string; outcome: string; current: boolean }>;
    return rows.find((item) => item.subjectKey === key);
  };

  it('made four women with long, believable histories and ordinary-looking accounts', async () => {
    expect(women.map((w) => w.key).sort()).toEqual(['asha', 'lakshmi', 'meera', 'priya']);
    for (const w of women) {
      expect(w.email).not.toMatch(/demo/i);
      expect(w.records.cycles).toBeGreaterThanOrEqual(8);
      expect(w.records.sleep).toBeGreaterThan(150);
    }
  });

  it('gave Priya a pregnancy with her visits, kick counts, bag list and birth plan, written through the real routes and readable by nobody else (H3)', async () => {
    const as = async (who: string) => {
      const woman = women.find((item) => item.key === who)!;
      const login = await request(app.getHttpServer()).post('/auth/login').send({ email: woman.email, password: woman.password });
      return { Authorization: `Bearer ${login.body.accessToken as string}` };
    };
    const priya = await as('priya');
    const http = () => request(app.getHttpServer());
    const pregnancies = (await http().get('/health/profile/me/pregnancies').set(priya).expect(200)).body.items as Array<{ id: string }>;
    expect(pregnancies).toHaveLength(1);
    const pregnancyId = pregnancies[0].id;
    const appointments = (await http().get('/health/appointments').set(priya).expect(200)).body.data as Array<{ status: string; kind: string }>;
    expect(appointments).toHaveLength(6);
    expect(appointments.filter((item) => item.status === 'ATTENDED')).toHaveLength(4);
    expect(appointments.filter((item) => item.status === 'PLANNED')).toHaveLength(2);
    const sessions = (await http().get(`/health/pregnancy/${pregnancyId}/movement-sessions`).set(priya).expect(200)).body.data as Array<{ worried: boolean; guidance: unknown }>;
    expect(sessions).toHaveLength(7);
    for (const session of sessions) expect(session).toMatchObject({ worried: false, guidance: null });
    const plan = (await http().get(`/health/pregnancy/${pregnancyId}/plan-items`).set(priya).expect(200)).body.data as Array<{ kind: string; done: boolean }>;
    expect(plan.filter((item) => item.kind === 'BIRTH_PLAN')).toHaveLength(3);
    expect(plan.filter((item) => item.kind === 'CHECKLIST' && item.done)).toHaveLength(4);
    await http().get(`/health/pregnancy/${pregnancyId}/overview`).set(priya).expect(200);
    await http().get(`/health/pregnancy/${pregnancyId}/calendar`).set(priya).expect(200);
    // nobody else reads her pregnancy, and an account that has none is told only "not found"
    await http().get(`/health/pregnancy/${pregnancyId}/movement-sessions`).set(await as('asha')).expect(404);
    expect(((await http().get('/health/appointments').set(await as('asha')).expect(200)).body.data as unknown[]).length).toBe(0);
  });

  it('runs the same twice: the generator is deterministic', async () => {
    const { generateLife } = await import('../src/cli/demo-data/life-generator.js');
    expect(generateLife('asha', LAST)).toEqual(generateLife('asha', LAST));
    expect(generateLife('asha', LAST)).not.toEqual(generateLife('meera', LAST));
  });

  it('finds, in Asha\'s own records, that her headaches gather around her period, and says only what was recorded', async () => {
    const asha = women.find((w) => w.key === 'asha')!;
    const done = await app.get(RelationshipFindingService).refresh(asha.userId, TODAY);
    expect(done.map((item) => `${item.relationship}:${item.outcome}`).sort()).toContain('cycle-headache:WRITTEN');
    const row = (await finding('asha', 'cycle-headache')) as unknown as { outcome: string; current: boolean; result: { analyses: Array<{ status: string; checked?: string; result?: { kind?: string } | null }> } };
    expect(row).toMatchObject({ outcome: 'RESULT', current: true });
    // the engine, not the generator, says her headaches gather around her period
    expect(row.result.analyses.map((item) => `${item.status}`)).toEqual(expect.not.arrayContaining(['NOT_ENOUGH_DATA']));
  });

  it('gave Kavya a recorded birth, her feeding log and postnatal visits, and the postpartum safety rule answers her (H3 stage C)', async () => {
    expect(kavya).not.toBeNull();
    expect(await seedPostpartumWoman(app, (await app.getUrl()).replace('[::1]', '127.0.0.1'), { lastDay: LAST })).toBeNull(); // left alone when she exists
    const login = await request(app.getHttpServer()).post('/auth/login').send({ email: kavya!.email, password: kavya!.password });
    const auth = { Authorization: `Bearer ${login.body.accessToken as string}` };
    const view = (await request(app.getHttpServer()).get('/health/postpartum/overview').set(auth).expect(200)).body;
    expect(view.birth).toMatchObject({ outcome: 'LIVE_BIRTH', deliveryMode: 'VAGINAL', gestationWeeksAtEnd: 39 });
    expect(view.appointments).toHaveLength(2);
    expect(view.recovery.symptoms.length).toBeGreaterThanOrEqual(4);
    expect(kavya!.records.feeds).toBe(14 * 5 + 1);
    const concern = (await request(app.getHttpServer()).get('/health/feeding').set(auth).expect(200)).body.data.find((row: { concern: boolean }) => row.concern);
    expect(concern.guidance).toMatchObject({ source: 'APPROVED_CONTENT', key: 'safety-feeding-concern' });
    // the demonstration's approved postpartum rule answers a heavy-bleeding day inside its days after the birth
    const day = (await request(app.getHttpServer()).post('/health/bleeding-days').set(auth).send({ day: LAST, intensity: 'HEAVY' }).expect(201)).body;
    expect(day.safety).toMatchObject({ state: 'MATCHED', level: 'EMERGENCY_NOW' });
    expect(day.safety.matches.map((m: { ruleKey: string }) => m.ruleKey)).toContain('postpartum-heavy-bleeding');
    // fever, chest pain and a very low mood answer her too, from the demonstration's approved rules and texts
    const post = (path: string, body: object) => request(app.getHttpServer()).post(path).set(auth).send(body).expect(201);
    const at = new Date(Date.now() - 3_600_000).toISOString();
    expect((await post('/health/symptoms', { name: 'Fever', termCode: 'FEVER', severity: 'MODERATE', startedAt: at })).body.safety).toMatchObject({ state: 'MATCHED', level: 'SAME_DAY', matches: [{ ruleKey: 'postpartum-fever' }] });
    expect((await post('/health/symptoms', { name: 'Chest pain', termCode: 'CHEST_PAIN', severity: 'MILD', startedAt: at })).body.safety).toMatchObject({ level: 'EMERGENCY_NOW' });
    expect((await post('/health/check-ins', { kind: 'MOOD', rating: 1, occurredAt: at })).body.safety).toMatchObject({ state: 'MATCHED', level: 'SAME_DAY', matches: [{ ruleKey: 'postpartum-very-low-mood-check-in', guidanceContentKey: 'safety-postpartum-mood' }] });
    expect((await post('/health/check-ins', { kind: 'MOOD', rating: 3, occurredAt: at })).body.safety.state).not.toBe('MATCHED');
  });

  it('finds links that need her sleep and stress records, only because she turned that choice on', async () => {
    const asha = women.find((w) => w.key === 'asha')!;
    const done = await app.get(RelationshipFindingService).refresh(asha.userId, TODAY);
    const written = done.filter((item) => item.outcome === 'WRITTEN').map((item) => item.relationship);
    expect(written, JSON.stringify(done)).toEqual(expect.arrayContaining(['headache-short-sleep', 'headache-poor-sleep-quality', 'headache-low-fluid-intake', 'headache-against-her-usual', 'headache-period-with-sleep-and-water']));
  });

  it('raises the two follow-ups from her own findings: a heads-up just before her period, and nothing that asks for more symptoms', async () => {
    const asha = women.find((w) => w.key === 'asha')!;
    const ctx = (now: Date) => ({ userId: asha.userId, now, timeZone: 'UTC', language: 'en', cfg: {} as never, kinds: new Set(['PATTERN_HEADS_UP', 'MORE_NEEDED'] as const) });
    const predictions = (await app.get(CyclePredictionsService).listMyPredictions(asha.userId)) as unknown as Array<{ type?: string; predictedDate: unknown; current?: boolean }>;
    const next = predictions.find((row) => row.type === 'NEXT_PERIOD' && row.current !== false);
    process.stdout.write(`\nNEXT_PERIOD ${JSON.stringify(next ?? null)}\n`);
    const more = await app.get(ReadinessProvider).detect(ctx(new Date()));
    process.stdout.write(`\nMORE_NEEDED ${JSON.stringify(more.map((c) => [c.subjectKey, c.params]))}\n`);
    for (const item of more) expect(['SLEEP', 'WATER', 'ACTIVITY', 'MOOD', 'CYCLE']).toContain(item.params.topic);
    expect(next).toBeDefined();
    const provider = app.get(FindingsProvider);
    const day = Date.parse(String(next!.predictedDate).slice(0, 10) + 'T00:00:00.000Z');
    const soon = await provider.detect(ctx(new Date(day - 3 * 86_400_000)));
    const headsUp = soon.find((c) => c.subjectKey === 'headsup:cycle-headache');
    expect(headsUp).toMatchObject({ kind: 'PATTERN_HEADS_UP', params: { topic: 'HEADACHE' } });
    expect((await provider.states(asha.userId, headsUp!.support)).size).toBe(2);
    expect((await provider.detect(ctx(new Date(day - 30 * 86_400_000)))).filter((c) => c.kind === 'PATTERN_HEADS_UP')).toEqual([]);
  });

  it('gives Asha a year to look back on, from her own records', async () => {
    const asha = women.find((w) => w.key === 'asha')!;
    const signedIn = await request(app.getHttpServer()).post('/auth/login').send({ email: asha.email, password: asha.password });
    const wrap = (await request(app.getHttpServer()).get('/health/wrap').set({ Authorization: `Bearer ${signedIn.body.accessToken as string}` }).expect(200)).body;
    process.stdout.write(`\nWRAP ${JSON.stringify(wrap)}\n`);
    expect(wrap.short).toBe(false);
    expect(wrap.cards.map((c: { key: string }) => c.key)).toEqual(expect.arrayContaining(['SHOWING_UP', 'WHAT_EASED', 'RHYTHM', 'FOUND_OUT', 'NEXT_YEAR']));
    expect(wrap.garden.map((g: { plant: string }) => g.plant)).toEqual(expect.arrayContaining(['NIGHT_FLOWERS', 'POND', 'HERBS']));
  });

  it('writes what each woman\'s records can support, for every one of the twenty-seven relationships (printed for the demonstration notes)', async () => {
    const lines: string[] = [];
    for (const woman of women) {
      const done = await app.get(RelationshipFindingService).refresh(woman.userId, TODAY);
      const login = await request(app.getHttpServer()).post('/auth/login').send({ email: woman.email, password: woman.password });
      const auth = { Authorization: `Bearer ${login.body.accessToken as string}` };
      const rows = (await request(app.getHttpServer()).get('/health/findings').set(auth).expect(200)).body as Array<{ subjectKey: string; outcome: string; current: boolean }>;
      lines.push(`${woman.key}: ` + done.map((item) => `${item.relationship}=${item.outcome}/${rows.find((row) => row.subjectKey === item.relationship)?.outcome ?? '-'}`).join(' '));
    }
    process.stdout.write(`\nMATRIX\n${lines.join('\n')}\n`);
    expect(lines.length).toBe(4);
  });
});
