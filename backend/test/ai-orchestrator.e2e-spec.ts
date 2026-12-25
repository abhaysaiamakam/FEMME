import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AI_CONTRIBUTORS } from '../src/modules/ai-orchestrator/ai-contributor.js';
import { AiOrchestrator } from '../src/modules/ai-orchestrator/ai-orchestrator.service.js';
import { AiRetrievalService } from '../src/modules/ai-orchestrator/ai-retrieval.service.js';
import { AI_GATEWAY_GUARD } from './helpers/gateway-guard.js';
import { AiConversationsService } from '../src/modules/ai-platform/ai-conversations.service.js';
import { AiRetentionService } from '../src/modules/ai-platform/ai-retention.service.js';
import { AiSettingsService } from '../src/modules/ai-platform/ai-settings.service.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { FindingInputReader } from '../src/modules/findings/finding-input-reader.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { ago } from './helpers/her-day.js';

/**
 * M13.2 stage C, against the frozen plan and amendment 1 (AC1, AC2, AC5, AC6, AC7, AC9; D9, D10, D12, D14, D16): the orchestrator, its
 * trace and audit event, and the context preview. Consent decisions are stood in for. No model is called. Synthetic data only.
 */
describe('The orchestrator and the context preview (e2e, M13.2 stage C)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let orchestrator: AiOrchestrator;
  let settings: AiSettingsService;
  const users: string[] = [];
  const decisions = new Map<string, boolean>();
  const p = WORKFLOW_PROVENANCE.patientStructuredEntry;
  const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
  type Create = { create(args: { data: object }): Promise<Record<string, any>> };
  const db = () => prisma as unknown as Record<string, Create>;
  const http = () => request(app.getHttpServer());

  type Her = { userId: string; tag: string; auth: { Authorization: string } };
  const woman = async (tag: string, options: { consent?: boolean; condition?: string; medicine?: string } = {}): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const userId = created.userId;
    const make = (model: string, data: object) => db()[model].create({ data: { userId, ...p, ...data } });
    const condition = await make('medicalCondition', { name: options.condition ?? `Condition ${tag}`, diagnosedOn: day('2024-05-01'), diagnosedPrecision: 'MONTH' });
    const medication = await make('medication', { name: options.medicine ?? `Medicine ${tag}`, conditionId: condition.id });
    await make('medicationDoseLog', { medicationId: medication.id, status: 'TAKEN', takenAt: new Date(Date.now() - 86_400_000) });
    await make('symptomEntry', { name: `Symptom ${tag}`, conditionId: condition.id, startedOn: day(ago(10)), startedPrecision: 'DAY' });
    await make('allergy', { substance: `Allergen ${tag}`, category: 'FOOD', assertion: 'SUSPECTED' });
    for (const offset of [60, 32, 4]) await make('cycleRecord', { periodStart: day(ago(offset)), periodEnd: day(ago(offset - 4)) });
    if (options.consent !== false) for (const purpose of ['AI_HEALTH_ASSISTANCE', 'AI_CATEGORY_ACCESS']) decisions.set(`${userId}|${purpose}`, true);
    return { userId, tag, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  const prepare = (her: Her, question: string, conversationId?: string) => orchestrator.prepare(her.userId, her.userId, { question, ...(conversationId ? { conversationId } : {}) });
  const traceOf = (requestId: string) => prisma.aiTrace.findUniqueOrThrow({ where: { requestId } });
  const owner = async (table: string, id: string) => (await prisma.$queryRawUnsafe<Array<{ userId: string }>>(`SELECT "userId" FROM "${table}" WHERE "id" = $1`, id))[0]?.userId;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    orchestrator = app.get(AiOrchestrator);
    settings = app.get(AiSettingsService);
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockImplementation(async (userId: string, _type: string, purposeKey: string) => ({ authorized: decisions.get(`${userId}|${purposeKey}`) === true }) as never);
  }, 180_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    delete process.env.FEMME_AI_RETRIEVAL_BUDGET_MS;
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('records what it did without the question or a word of any record, and one audit event of counts', async () => {
    const her = await woman(`T${randomUUID().slice(0, 6)}`);
    const question = `Tell me secretly about SENTINEL${randomUUID().slice(0, 8)} and my medicine`;
    const out = await prepare(her, question);
    const trace = await traceOf(out.requestId);
    expect(trace).toMatchObject({ userId: her.userId, intent: out.needs.intent, requestId: out.requestId });
    // the intent and the rule versions are recorded as they were, not as a default
    const visit = await prepare(her, 'What should I discuss with my gynaecologist?');
    expect((await traceOf(visit.requestId)).intent).toBe('PREPARE_VISIT');
    expect((await traceOf(visit.requestId)).rules).toContain('cycle-phase-mapping-1.0.0');
    const stored = JSON.stringify(trace);
    for (const hidden of [question, 'SENTINEL', `Condition ${her.tag}`, `Medicine ${her.tag}`, `Allergen ${her.tag}`, her.tag]) expect(stored, hidden).not.toContain(hidden);
    expect(trace.factRefs).toHaveLength(out.facts.length);
    for (const ref of trace.factRefs as Array<{ table: string; id: string }>) expect(await owner(ref.table, ref.id)).toBe(her.userId);
    expect((trace.steps as Array<{ step: string }>).map((entry) => entry.step)).toEqual(expect.arrayContaining(['safety-precheck', 'names', 'understand', 'retrieve', 'findings', 'hierarchy', 'turns']));
    const audits = await prisma.auditEvent.findMany({ where: { subjectId: her.userId, resourceType: 'AI_RETRIEVAL' } });
    expect(audits).toHaveLength(2); // this request, and the visit request just above
    expect(Object.keys(audits[0].metadata as object).sort()).toEqual(['facts', 'intent', 'leftOut', 'outcome', 'used']);
    expect(JSON.stringify(audits)).not.toMatch(/SENTINEL|Medicine|Condition/);
  });

  it('refuses to prepare anyone else\'s records, and writes nothing', async () => {
    const her = await woman(`A${randomUUID().slice(0, 6)}`);
    const other = await woman(`B${randomUUID().slice(0, 6)}`);
    const before = await prisma.aiTrace.count();
    await expect(orchestrator.prepare(her.userId, other.userId, { question: 'Tell me about their medicine' })).rejects.toMatchObject({ status: 403 });
    expect(await prisma.aiTrace.count()).toBe(before);
  });

  it('calls no model and no module but the orchestrator builds this context', async () => {
    const her = await woman(`M${randomUUID().slice(0, 6)}`);
    const { AiGateway } = await import('../src/modules/ai-platform/ai-gateway.service.js');
    const gateway = app.get(AiGateway);
    const spy = vi.spyOn(gateway, 'complete');
    await prepare(her, 'Tell me about my medicine');
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
    expect(AI_GATEWAY_GUARD).toBe(true);
  });

  it('understands her own names: a question that names her condition is about it, its medicines and its results, and what she named comes first', async () => {
    const her = await woman(`N${randomUUID().slice(0, 6)}`, { condition: 'Hypothyroidism', medicine: 'Levothyroxine' });
    const out = await prepare(her, 'How is my hypothyroidism doing?');
    expect(out.needs.subjects).toEqual([{ kind: 'condition', label: 'Hypothyroidism' }]);
    expect([...out.categories.used].sort()).toEqual(['CONDITIONS', 'LABS_AND_DOCUMENTS', 'MEDICATIONS']);
    expect(out.facts[0].text).toContain('Hypothyroidism');
    const generic = await prepare(her, 'How is my gout doing?');
    expect(generic.needs.subjects).toEqual([]);
  });

  it('shapes retrieval by what is asked: the period she names, the longer window of a history, and what a visit needs', async () => {
    const her = await woman(`W${randomUUID().slice(0, 6)}`);
    const days = (window: { from: string; to: string }) => Math.round((Date.parse(window.to) - Date.parse(window.from)) / 86_400_000);
    expect(days((await prepare(her, 'What changed over the last 3 months?')).window)).toBe(90);
    expect(days((await prepare(her, 'How is my medicine?')).window)).toBe(180);
    expect(days((await prepare(her, 'Summarise my medicine history')).window)).toBe(365);
    const old = await prepare(her, 'What changed since 2019?');
    expect(days(old.window)).toBe(730);
    expect(old.limits.join(' ')).toMatch(/only the last 730 days are used/);
    const visit = await prepare(her, 'What should I discuss with my gynaecologist?');
    expect(visit.needs.intent).toBe('PREPARE_VISIT');
    expect(visit.categories.used).toEqual(expect.arrayContaining(['CONDITIONS', 'MEDICATIONS', 'PROFILE', 'LABS_AND_DOCUMENTS', 'REPRODUCTIVE']));
  });

  it('links a dose to its medicine and a symptom to its condition by the tokens of this request', async () => {
    const her = await woman(`L${randomUUID().slice(0, 6)}`);
    const out = await prepare(her, 'Tell me about my medicines and my conditions');
    const medicine = out.facts.find((fact) => fact.text.includes(`Medicine ${her.tag}`))!;
    const dose = out.facts.find((fact) => fact.domain === 'medication-doses')!;
    expect(dose.linkedTo).toContain(medicine.token);
    expect(dose.text).toContain(`medication ${medicine.token}`);
    const condition = out.facts.find((fact) => fact.text.startsWith(`Condition: 'Condition ${her.tag}'`))!;
    const symptom = out.facts.find((fact) => fact.domain === 'symptoms')!;
    expect(symptom.text).toContain(`condition ${condition.token}`);
    expect(medicine.linkedTo ?? []).not.toContain(dose.token);
  });

  it('says what was empty, what was old, what was not allowed and what is withheld', async () => {
    const her = await woman(`C${randomUUID().slice(0, 6)}`);
    await prisma.cycleRecord.deleteMany({ where: { userId: her.userId } });
    await db().cycleRecord.create({ data: { userId: her.userId, ...p, periodStart: day(ago(300)), periodEnd: day(ago(296)) } });
    await settings.update(her.userId, { categories: ['CONDITIONS', 'MEDICATIONS', 'PROFILE', 'REPRODUCTIVE', 'LABS_AND_DOCUMENTS'] });
    const out = await prepare(her, 'Summarise my labs, my cycle and my weight history');
    const by = (category: string) => out.coverage.find((entry) => entry.category === category)!;
    expect(by('LABS_AND_DOCUMENTS')).toMatchObject({ state: 'READ_EMPTY', records: 0 });
    expect(by('MEASUREMENTS')).toMatchObject({ state: 'NOT_READ', reason: 'NOT_ALLOWED_BY_HER' });
    expect(by('JOURNAL')).toMatchObject({ state: 'WITHHELD' });
    expect(by('CONDITIONS')).toMatchObject({ state: 'READ', records: 2 });
    expect(out.limits).toEqual(expect.arrayContaining(['No laboratory results are recorded.']));
    expect(out.limits.join(' ')).toMatch(/Some kinds of records the question needs are not ones she has allowed/);
  });

  it('says that no relationship was available when she asks why, and gives no link it cannot support', async () => {
    const her = await woman(`P${randomUUID().slice(0, 6)}`);
    const out = await prepare(her, 'Why do I get headaches around my period?');
    expect(out.needs.intent).toBe('FIND_PATTERN');
    expect(out.limits.join(' ')).toMatch(/No approved relationship between her records was available/);
    expect(out.facts.some((fact) => fact.origin === 'FINDING')).toBe(false);
  });

  it('leaves out a kind that does not finish in time, says so, and goes on with the rest', async () => {
    const her = await woman(`D${randomUUID().slice(0, 6)}`);
    process.env.FEMME_AI_RETRIEVAL_BUDGET_MS = '150';
    const reader = app.get(FindingInputReader);
    const real = reader.readTable.bind(reader);
    const readTables: string[] = [];
    const spy = vi.spyOn(reader, 'readTable').mockImplementation(async (userId, table, columns) => {
      readTables.push(table);
      if (table === 'Medication') await new Promise((resolve) => setTimeout(resolve, 600));
      return real(userId, table, columns);
    });
    try {
      const out = await prepare(her, 'Tell me about my medicines, my conditions and my allergies');
      // the request has moved on: the rest of the abandoned kind is not read, even after the slow read finishes
      await new Promise((resolve) => setTimeout(resolve, 900));
      expect(readTables).toContain('Medication');
      for (const later of ['MedicationSchedule', 'MedicationDoseLog', 'MedicationReaction']) expect(readTables, later).not.toContain(later);
      expect(out.categories.leftOut).toContainEqual({ category: 'MEDICATIONS', reason: 'TIME_BUDGET' });
      expect(out.facts.some((fact) => fact.text.includes(`Condition ${her.tag}`))).toBe(true);
      expect(out.facts.some((fact) => fact.text.includes(`Medicine ${her.tag}`))).toBe(false);
      expect(out.limits.join(' ')).toMatch(/medications could not be read in time/);
      expect((await traceOf(out.requestId)).steps).toEqual(expect.arrayContaining([expect.objectContaining({ step: 'retrieve', outcome: 'PARTIAL' })]));
    } finally {
      spy.mockRestore();
      delete process.env.FEMME_AI_RETRIEVAL_BUDGET_MS;
    }
  });

  it('leaves out a kind that cannot be read, and never says why in the error\'s own words', async () => {
    const her = await woman(`F${randomUUID().slice(0, 6)}`);
    const reader = app.get(FindingInputReader);
    const real = reader.readTable.bind(reader);
    const spy = vi.spyOn(reader, 'readTable').mockImplementation(async (userId, table, columns) => {
      if (table === 'Allergy') throw new Error(`boom ${her.tag} secret details`);
      return real(userId, table, columns);
    });
    try {
      const out = await prepare(her, 'Tell me about my allergies and my medicines');
      expect(out.categories.leftOut).toContainEqual({ category: 'PROFILE', reason: 'READ_FAILED' });
      expect(out.facts.some((fact) => fact.text.includes(`Medicine ${her.tag}`))).toBe(true);
      expect(JSON.stringify(await traceOf(out.requestId))).not.toContain(her.tag);
    } finally {
      spy.mockRestore();
    }
  });

  it('goes on without a contributor that fails, and says so', async () => {
    const her = await woman(`G${randomUUID().slice(0, 6)}`);
    const contributors = app.get<Array<{ id: string; contribute: () => Promise<unknown> }>>(AI_CONTRIBUTORS);
    const series = contributors.find((contributor) => contributor.id === 'series')!;
    const spy = vi.spyOn(series, 'contribute').mockRejectedValue(new Error(`oops ${her.tag}`));
    try {
      const out = await prepare(her, 'How has my cycle changed?');
      expect(out.limits.join(' ')).toMatch(/Part of the context \(series\) could not be prepared/);
      expect(out.facts.some((fact) => fact.kind === 'CYCLE_POSITION')).toBe(true);
      expect(JSON.stringify(await traceOf(out.requestId))).not.toContain(her.tag);
    } finally {
      spy.mockRestore();
    }
  });

  it('calls a contributor only when a kind it depends on is in use, and accepts only what it declared', async () => {
    const her = await woman(`H${randomUUID().slice(0, 6)}`);
    await settings.update(her.userId, { categories: ['CONDITIONS'] });
    const contributors = app.get<Array<{ id: string; contribute: (input: unknown) => Promise<unknown> }>>(AI_CONTRIBUTORS);
    const series = contributors.find((contributor) => contributor.id === 'series')!;
    const position = contributors.find((contributor) => contributor.id === 'cycle-position')!;
    const calls = vi.spyOn(series, 'contribute');
    // a contributor that hands back something it did not declare: a finding, and a record of a kind it does not serve
    const stray = (origin: string, category: string | null) => ({ category, origin, domain: 'x', kind: 'y', text: `Stray ${her.tag} ${origin}`, when: null, ref: { table: 'Finding', id: 'stray', revision: null }, provenance: { source: 'SYSTEM', verification: 'UNVERIFIED', inputChannel: 'SYSTEM' }, flags: [] });
    const spy = vi.spyOn(position, 'contribute').mockResolvedValue({ facts: [stray('FINDING', 'REPRODUCTIVE'), stray('DERIVED', 'MEDICATIONS'), stray('DERIVED', null)] });
    try {
      const out = await prepare(her, 'Tell me about my conditions');
      expect(calls).not.toHaveBeenCalled(); // no kind it depends on was in use
      expect(spy).not.toHaveBeenCalled();
      const both = await prepare(her, 'Tell me about my cycle'); // the cycle kind is not allowed either
      expect(spy).not.toHaveBeenCalled();
      expect(JSON.stringify([out, both])).not.toContain('Stray');
      await settings.update(her.userId, { categories: ['REPRODUCTIVE'] });
      const ran = await prepare(her, 'Tell me about my cycle');
      expect(spy).toHaveBeenCalled();
      expect(JSON.stringify(ran)).not.toContain('Stray');
    } finally {
      calls.mockRestore();
      spy.mockRestore();
    }
  });

  describe('the preview route', () => {
    it('shows what FEMME AI would be given, to her alone, never cached, and never the question', async () => {
      await http().post('/ai/context-preview').send({ question: 'hello' }).expect(401);
      const her = await woman(`R${randomUUID().slice(0, 6)}`);
      const other = await woman(`S${randomUUID().slice(0, 6)}`);
      const question = `What about my medicine, SENTINEL${randomUUID().slice(0, 6)}?`;
      const res = await http().post('/ai/context-preview').set(her.auth).send({ question }).expect(200);
      expect(res.headers['cache-control']).toContain('no-store');
      expect(res.body.notice).toBe('This is what FEMME AI would be given for this question. Nothing was sent to any model.');
      expect(res.body.facts.some((fact: { text: string }) => fact.text.includes(`Medicine ${her.tag}`))).toBe(true);
      const text = JSON.stringify(res.body);
      expect(text).not.toContain('SENTINEL');
      expect(text).not.toContain(other.tag);
      expect(res.body).toHaveProperty('coverage');
      expect(res.body).toHaveProperty('limits');
      expect(res.body.safety).toEqual({ state: 'NOT_ASSESSED', reason: 'FREE_TEXT_CHECK_NOT_AVAILABLE' });
      for (const fact of res.body.facts as Array<{ ref: { table: string; id: string } }>) expect(await owner(fact.ref.table, fact.ref.id)).toBe(her.userId);
    });
    it('gives nothing, and says so, without her consent, and follows a withdrawal on the very next call', async () => {
      const none = await woman(`U${randomUUID().slice(0, 6)}`, { consent: false });
      const refused = await http().post('/ai/context-preview').set(none.auth).send({ question: 'What about my medicine?' }).expect(200);
      expect(refused.body.facts).toEqual([]);
      expect(refused.body.categories.used).toEqual([]);
      const her = await woman(`V${randomUUID().slice(0, 6)}`);
      expect((await http().post('/ai/context-preview').set(her.auth).send({ question: 'What about my medicine?' }).expect(200)).body.facts.length).toBeGreaterThan(0);
      decisions.set(`${her.userId}|AI_HEALTH_ASSISTANCE`, false);
      expect((await http().post('/ai/context-preview').set(her.auth).send({ question: 'What about my medicine?' }).expect(200)).body.facts).toEqual([]);
    });
    it('checks what is sent, and counts the turns of a conversation without showing them', async () => {
      const her = await woman(`X${randomUUID().slice(0, 6)}`);
      const other = await woman(`Y${randomUUID().slice(0, 6)}`);
      for (const body of [{}, { question: '' }, { question: 'x'.repeat(2001) }, { question: 5 }, { question: 'ok', conversationId: 'c'.repeat(61) }]) await http().post('/ai/context-preview').set(her.auth).send(body).expect(400);
      const conversations = app.get(AiConversationsService);
      const mine = (await conversations.create(her.userId)).id;
      await conversations.append(her.userId, mine, 'USER', 'my private words');
      const theirs = (await conversations.create(other.userId)).id;
      await conversations.append(other.userId, theirs, 'USER', 'their private words');
      const own = await http().post('/ai/context-preview').set(her.auth).send({ question: 'hello', conversationId: mine }).expect(200);
      expect(own.body.recentTurns).toBe(1);
      expect(JSON.stringify(own.body)).not.toContain('private words');
      const foreign = await http().post('/ai/context-preview').set(her.auth).send({ question: 'hello', conversationId: theirs }).expect(200);
      expect(foreign.body.recentTurns).toBe(0);
      expect(JSON.stringify(foreign.body)).not.toContain('their private');
      expect((await prisma.aiTrace.findMany({ where: { conversationId: theirs } })).length).toBe(0);
    });
  });

  it('keeps a trace no longer than her retention choice, and removes it with the conversation', async () => {
    const her = await woman(`K${randomUUID().slice(0, 6)}`);
    const conversations = app.get(AiConversationsService);
    const id = (await conversations.create(her.userId)).id;
    const kept = await prepare(her, 'hello', id);
    expect((await traceOf(kept.requestId)).conversationId).toBe(id);
    const old = await prepare(her, 'hello again');
    await prisma.aiTrace.update({ where: { requestId: old.requestId }, data: { createdAt: new Date(Date.now() - 40 * 86_400_000) } });
    expect(await app.get(AiRetentionService).purgeForUser(her.userId)).toBeGreaterThanOrEqual(1);
    expect(await prisma.aiTrace.count({ where: { requestId: old.requestId } })).toBe(0);
    expect(await prisma.aiTrace.count({ where: { requestId: kept.requestId } })).toBe(1);
    await conversations.remove(her.userId, id);
    expect(await prisma.aiTrace.count({ where: { requestId: kept.requestId } })).toBe(0);
  });

  it('reads at most three kinds at a time', async () => {
    const her = await woman(`Q${randomUUID().slice(0, 6)}`);
    const reader = app.get(FindingInputReader);
    const real = reader.readTable.bind(reader);
    let active = 0;
    let peak = 0;
    const spy = vi.spyOn(reader, 'readTable').mockImplementation(async (userId, table, columns) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 40));
      try {
        return await real(userId, table, columns);
      } finally {
        active -= 1;
      }
    });
    try {
      const out = await prepare(her, 'What should I discuss with my gynaecologist?');
      expect(out.categories.used.length).toBeGreaterThanOrEqual(5);
      expect(peak).toBeGreaterThan(1);
      expect(peak).toBeLessThanOrEqual(3);
    } finally {
      spy.mockRestore();
    }
  });

  it('removes old traces for everyone by their own choice when the job runs, and one woman\'s purge touches only hers', async () => {
    const a = await woman(`J${randomUUID().slice(0, 6)}`);
    const b = await woman(`J${randomUUID().slice(0, 6)}`);
    const c = await woman(`J${randomUUID().slice(0, 6)}`);
    await settings.update(c.userId, { retention: 'UNTIL_DELETED' });
    const old = new Date(Date.now() - 45 * 86_400_000);
    const ids = [] as string[];
    for (const her of [a, b, c]) {
      const out = await prepare(her, 'hello');
      await prisma.aiTrace.update({ where: { requestId: out.requestId }, data: { createdAt: old } });
      ids.push(out.requestId);
    }
    await app.get(AiRetentionService).purgeForUser(a.userId);
    expect([await prisma.aiTrace.count({ where: { requestId: ids[0] } }), await prisma.aiTrace.count({ where: { requestId: ids[1] } }), await prisma.aiTrace.count({ where: { requestId: ids[2] } })]).toEqual([0, 1, 1]);
    await app.get(AiRetentionService).purgeExpired();
    expect([await prisma.aiTrace.count({ where: { requestId: ids[1] } }), await prisma.aiTrace.count({ where: { requestId: ids[2] } })]).toEqual([0, 1]);
  });

  it('reads nothing of a kind she did not allow, in any step, and never leaks between women', async () => {
    const cohort = await Promise.all(Array.from({ length: 3 }, (_, i) => woman(`Z${i}${randomUUID().slice(0, 5)}`)));
    await settings.update(cohort[0].userId, { categories: ['CONDITIONS'] });
    const retrieval = app.get(AiRetrievalService);
    const seen: string[] = [];
    const spy = vi.spyOn(app.get(FindingInputReader), 'readTable').mockImplementation(async (userId, table, columns) => {
      seen.push(`${userId}|${table}`);
      return (FindingInputReader.prototype.readTable as typeof FindingInputReader.prototype.readTable).call(app.get(FindingInputReader), userId, table, columns);
    });
    try {
      for (const her of cohort) {
        const out = await prepare(her, 'Tell me about my conditions, medicines, allergies and cycle');
        const everything = JSON.stringify(out);
        for (const other of cohort.filter((x) => x.userId !== her.userId)) expect(everything).not.toContain(other.tag);
      }
      const hers = seen.filter((entry) => entry.startsWith(cohort[0].userId)).map((entry) => entry.split('|')[1]);
      // the kinds she allowed, and none of the others: no medication, allergy or cycle table was read for her
      expect(new Set(hers)).toEqual(new Set(['MedicalCondition', 'SymptomEntry', 'MigraineEpisode', 'PainDetail', 'HealthEvent']));
    } finally {
      spy.mockRestore();
      void retrieval;
    }
  });
});
