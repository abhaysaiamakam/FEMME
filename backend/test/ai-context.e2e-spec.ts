import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AiFindingsContext as AiFindingsContextToken } from '../src/modules/ai-orchestrator/ai-findings-context.service.js';
import { AiRetrievalService } from '../src/modules/ai-orchestrator/ai-retrieval.service.js';
import { PregnancyDatingService } from '../src/modules/pregnancy-dating/pregnancy-dating.service.js';
import { AiContextAssembler, RECENT_TURNS } from '../src/modules/ai-orchestrator/ai-context.service.js';
import { AiConversationsService } from '../src/modules/ai-platform/ai-conversations.service.js';
import { AiSettingsService } from '../src/modules/ai-platform/ai-settings.service.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { FindingsReadService, type FindingView } from '../src/modules/findings/findings-read.service.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { createVerifiedAccount } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { ago } from './helpers/her-day.js';

/**
 * M13.2 stage B, against the frozen plan (AC1, AC2, AC4, AC5, AC8): the context FEMME AI would be given for one question, with
 * findings, memory, recent turns and pregnancy dating, and the hierarchy applied. Consent decisions are stood in for. No model is
 * called; nothing is stored. Synthetic data only.
 */
describe('The context for a question (e2e, M13.2 stage B)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let assembler: AiContextAssembler;
  let settings: AiSettingsService;
  let conversations: AiConversationsService;
  const users: string[] = [];
  const decisions = new Map<string, boolean>();
  const decide = (userId: string, purpose: string, granted: boolean) => decisions.set(`${userId}|${purpose}`, granted);
  const p = WORKFLOW_PROVENANCE.patientStructuredEntry;
  const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
  type Create = { create(args: { data: object }): Promise<Record<string, any>> };
  const db = () => prisma as unknown as Record<string, Create>;
  const views = new Map<string, FindingView[]>();

  const woman = async (tag: string, extra: { memory?: boolean; dating?: boolean } = {}) => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    const userId = created.userId;
    const make = (model: string, data: object) => db()[model].create({ data: { userId, ...p, ...data } });
    await make('medicalCondition', { name: `Condition ${tag}`, diagnosedOn: day('2024-05-01'), diagnosedPrecision: 'MONTH' });
    const medication = await make('medication', { name: `Medicine ${tag}` });
    await make('medicationDoseLog', { medicationId: medication.id, status: 'TAKEN' });
    await make('cycleRecord', { periodStart: day(ago(14)) });
    await make('allergy', { substance: `Allergen ${tag}`, category: 'FOOD', assertion: 'SUSPECTED' });
    const pregnancy = await make('pregnancy', { status: 'ONGOING', startedOn: day(ago(70)), startedPrecision: 'DAY' });
    if (extra.dating) await make('pregnancyDating', { pregnancyId: pregnancy.id, basis: 'LAST_PERIOD', basisDate: day(ago(70)) });
    for (const purpose of ['AI_HEALTH_ASSISTANCE', 'AI_CATEGORY_ACCESS', 'CYCLE_INSIGHTS', 'CROSS_CONDITION_INTELLIGENCE']) decide(userId, purpose, true);
    if (extra.memory) {
      decide(userId, 'AI_MEMORY_RETENTION', true);
      await settings.update(userId, { memoryEnabled: true });
      await prisma.aiMemoryItem.create({ data: { userId, kind: 'PREFERENCE', text: `Keep answers short ${tag}` } });
    }
    return { userId, tag };
  };
  const finding = (over: Partial<FindingView> = {}): FindingView => ({
    id: `f-${randomUUID().slice(0, 8)}`, analysisKey: 'cycle-patterns', analysisVersion: 1, findingType: 'summary', subjectKey: '', contentClass: 'VALIDATED_CALCULATION', outcome: 'RESULT', insufficientReasons: [], result: { medianLength: 28 },
    dataQuality: {}, missingInformation: [], limitations: ['Based on six cycles'], uncertainty: {}, provenance: { source: 'SYSTEM', verification: 'UNVERIFIED', inputChannel: 'SYSTEM' }, inputHash: 'h', consentPurpose: 'CYCLE_INSIGHTS',
    computedAt: new Date().toISOString(), status: 'CURRENT', current: true, staleSince: null, supersededAt: null, supersededById: null, inputs: [{ recordTable: 'CycleRecord', recordId: 'c', wholeTable: true, recordRevision: null }], rules: [{ key: 'r', kind: 'THRESHOLD', version: 1 }], ...over,
  });
  const text = (context: Awaited<ReturnType<AiContextAssembler['assemble']>>) => context.facts.map((fact) => fact.text).join('\n');

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    assembler = app.get(AiContextAssembler);
    settings = app.get(AiSettingsService);
    conversations = app.get(AiConversationsService);
    vi.spyOn(app.get(ConsentService), 'checkConsent').mockImplementation(async (userId: string, _type: string, purposeKey: string) => ({ authorized: decisions.get(`${userId}|${purposeKey}`) === true }) as never);
    vi.spyOn(app.get(FindingsReadService), 'list').mockImplementation(async (userId: string) => views.get(userId) ?? []);
  }, 180_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('prepares what a question needs, and says what it could not do', async () => {
    const her = await woman(`A${randomUUID().slice(0, 6)}`);
    const context = await assembler.assemble(her.userId, { question: 'Is my medicine safe with my allergy, given my sleep?' });
    // wellness is a kind FEMME AI can use since M14.5 (off unless she turns it on): the question's sleep is asked for, and left out as not allowed by her
    expect(context.needs).toMatchObject({ overview: false, withheld: [] });
    expect(context.categories.leftOut).toContainEqual({ category: 'LIFESTYLE', reason: 'NOT_ALLOWED_BY_HER' });
    expect([...context.categories.used].sort()).toEqual(['MEDICATIONS', 'PROFILE']);
    expect(text(context)).toContain(`Medicine ${her.tag}`);
    expect(text(context)).toContain(`Allergen ${her.tag}`);
    expect(text(context)).not.toContain(`Condition ${her.tag}`);
    expect(context.safety).toEqual({ state: 'NOT_ASSESSED', reason: 'FREE_TEXT_CHECK_NOT_AVAILABLE' });
    expect(context.limits.join(' ')).toMatch(/urgent-symptom check on what she writes is not available/);
    expect(context.limits.join(' ')).toMatch(/not ones she has allowed FEMME AI to use/);
    expect(context.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(context.turns).toBeNull();
  });

  it('gives an outline when no topic is recognised, and says so', async () => {
    const her = await woman(`O${randomUUID().slice(0, 6)}`);
    const context = await assembler.assemble(her.userId, { question: 'What has changed lately?' });
    expect(context.needs.overview).toBe(true);
    expect([...context.categories.used].sort()).toEqual(['CONDITIONS', 'MEDICATIONS', 'PREGNANCY', 'PROFILE', 'REPRODUCTIVE']);
    expect(context.limits.join(' ')).toMatch(/outline/);
  });

  it('works out the week of a pregnancy from the dating she gave, as an estimate with its rules named, and says when there is none', async () => {
    const dated = await woman(`P${randomUUID().slice(0, 6)}`, { dating: true });
    const context = await assembler.assemble(dated.userId, { question: 'How far along am I in my pregnancy?' });
    const fact = context.facts.find((item) => item.origin === 'DERIVED')!;
    expect(fact.text).toMatch(/^Pregnancy dating: week 10 day 0, trimester 1, estimated due date \d{4}-\d{2}-\d{2} \(an estimate from .+; the dating rules are a draft that no clinician has reviewed\)$/);
    expect(fact.rules).toEqual(['pregnancy-dating-rules/0.1.0-draft']);
    expect(fact.ref.table).toBe('PregnancyDating');
    const undated = await woman(`Q${randomUUID().slice(0, 6)}`);
    const none = await assembler.assemble(undated.userId, { question: 'How far along am I in my pregnancy?' });
    expect(none.facts.find((item) => item.origin === 'DERIVED')!.text).toBe('Pregnancy dating: no dating basis has been entered, so no week or due date is known');
  });

  it('reads no pregnancy dating when she has not allowed pregnancy records', async () => {
    const her = await woman(`N${randomUUID().slice(0, 6)}`, { dating: true });
    await settings.update(her.userId, { categories: ['CONDITIONS'] });
    const context = await assembler.assemble(her.userId, { question: 'How far along am I in my pregnancy?' });
    expect(context.facts.some((fact) => fact.origin === 'DERIVED')).toBe(false);
    expect(context.categories.leftOut).toContainEqual({ category: 'PREGNANCY', reason: 'NOT_ALLOWED_BY_HER' });
  });

  it('asks for no pregnancy dating unless the pregnancy kind was used, whatever the records hold', async () => {
    const her = await woman(`G${randomUUID().slice(0, 6)}`, { dating: true });
    const full = await assembler.assemble(her.userId, { question: 'How far along am I in my pregnancy?' });
    const pregnancyRecord = full.facts.find((fact) => fact.ref.table === 'Pregnancy')!;
    await settings.update(her.userId, { categories: ['CONDITIONS'] });
    const retrieval = app.get(AiRetrievalService);
    const summary = vi.spyOn(app.get(PregnancyDatingService), 'summary');
    const raw = vi.spyOn(retrieval, 'retrieveRaw').mockResolvedValue({
      rows: new Map(),
      today: '2026-12-18',
      reports: [],
      timeMs: 0,
      facts: [{ ...pregnancyRecord, token: undefined } as never],
      used: ['CONDITIONS'],
      leftOut: [{ category: 'PREGNANCY', reason: 'NOT_ALLOWED_BY_HER' }],
      window: { from: '2026-01-01', to: '2026-12-31' },
    });
    try {
      await assembler.assemble(her.userId, { question: 'How far along am I in my pregnancy?' });
      expect(summary).not.toHaveBeenCalled();
    } finally {
      raw.mockRestore();
      summary.mockRestore();
    }
  });

  it('gives the recent turns of her own conversations only, and nothing for another woman\'s', async () => {
    const her = await woman(`E${randomUUID().slice(0, 6)}`);
    const other = await woman(`E${randomUUID().slice(0, 6)}`);
    const theirs = (await conversations.create(other.userId)).id;
    await conversations.append(other.userId, theirs, 'USER', 'their words');
    expect(await conversations.recentTurns(her.userId, theirs, 10, 12_000)).toBeNull();
    expect(await conversations.recentTurns(other.userId, theirs, 10, 12_000)).toHaveLength(1);
    expect(await conversations.recentTurns(her.userId, 'missing', 10, 12_000)).toBeNull();
  });

  it('adds her stored findings when every kind they rest on is in use, with their rules, and drops the rest and says why', async () => {
    const her = await woman(`F${randomUUID().slice(0, 6)}`);
    const good = finding();
    const needsMedication = finding({ inputs: [{ recordTable: 'CycleRecord', recordId: 'c', wholeTable: true, recordRevision: null }, { recordTable: 'Medication', recordId: 'm', wholeTable: true, recordRevision: null }] });
    const stale = finding({ status: 'STALE', current: false });
    const withdrawn = finding({ permissionWithdrawn: true });
    views.set(her.userId, [good, needsMedication, stale, withdrawn]);
    const context = await assembler.assemble(her.userId, { question: 'How regular is my cycle?' });
    const findings = context.facts.filter((fact) => fact.origin === 'FINDING');
    expect(findings.map((fact) => fact.ref.id)).toEqual([good.id]);
    expect(findings[0].rules).toEqual(['r@1']);
    expect(context.findingsDropped.map((entry) => entry.reason).sort()).toEqual(['CATEGORY_NOT_USED', 'NOT_CURRENT', 'PURPOSE_WITHDRAWN']);
  });

  it('uses a cross-condition finding only while her consent for it is in force, from the next request on', async () => {
    const her = await woman(`X${randomUUID().slice(0, 6)}`);
    const relationship = finding({ analysisKey: 'cross-condition-relationship', consentPurpose: 'CROSS_CONDITION_INTELLIGENCE' });
    views.set(her.userId, [relationship]);
    expect((await assembler.assemble(her.userId, { question: 'How regular is my cycle?' })).facts.some((fact) => fact.origin === 'FINDING')).toBe(true);
    decide(her.userId, 'CROSS_CONDITION_INTELLIGENCE', false);
    const next = await assembler.assemble(her.userId, { question: 'How regular is my cycle?' });
    expect(next.facts.some((fact) => fact.origin === 'FINDING')).toBe(false);
    expect(next.findingsDropped).toEqual([{ findingId: relationship.id, reason: 'CONSENT_NOT_CURRENT' }]);
  });

  it('uses nothing a withdrawn category supported: its records and the findings resting on it go together, the next turn', async () => {
    const her = await woman(`W${randomUUID().slice(0, 6)}`);
    views.set(her.userId, [finding()]);
    const before = await assembler.assemble(her.userId, { question: 'How regular is my cycle?' });
    expect(before.facts.some((fact) => fact.category === 'REPRODUCTIVE' && fact.origin === 'RECORD')).toBe(true);
    expect(before.facts.some((fact) => fact.origin === 'FINDING')).toBe(true);
    await settings.update(her.userId, { categories: ['CONDITIONS'] });
    const after = await assembler.assemble(her.userId, { question: 'How regular is my cycle?' });
    expect(after.facts.filter((fact) => fact.category === 'REPRODUCTIVE')).toEqual([]);
    expect(after.facts.some((fact) => fact.origin === 'FINDING')).toBe(false);
  });

  it('adds what she asked FEMME AI to remember only while memory is on and consented, and stops the next turn', async () => {
    const her = await woman(`M${randomUUID().slice(0, 6)}`, { memory: true });
    const on = await assembler.assemble(her.userId, { question: 'Hello there' });
    const memory = on.facts.filter((fact) => fact.origin === 'MEMORY');
    expect(memory).toHaveLength(1);
    expect(memory[0]).toMatchObject({ category: null, ref: { table: 'AiMemoryItem' } });
    expect(memory[0].text).toBe(`Memory (preference): 'Keep answers short ${her.tag}' (she asked FEMME AI to remember this)`);
    decide(her.userId, 'AI_MEMORY_RETENTION', false);
    expect((await assembler.assemble(her.userId, { question: 'Hello there' })).facts.some((fact) => fact.origin === 'MEMORY')).toBe(false);
    decide(her.userId, 'AI_MEMORY_RETENTION', true);
    await settings.update(her.userId, { memoryEnabled: false });
    expect((await assembler.assemble(her.userId, { question: 'Hello there' })).facts.some((fact) => fact.origin === 'MEMORY')).toBe(false);
  });

  it('gives the last turns of the conversation she names, oldest first, and of no one else\'s', async () => {
    const her = await woman(`C${randomUUID().slice(0, 6)}`);
    const other = await woman(`D${randomUUID().slice(0, 6)}`);
    const mine = (await conversations.create(her.userId)).id;
    for (let i = 0; i < RECENT_TURNS + 4; i += 1) await conversations.append(her.userId, mine, i % 2 === 0 ? 'USER' : 'ASSISTANT', `turn ${i}`);
    const theirs = (await conversations.create(other.userId)).id;
    await conversations.append(other.userId, theirs, 'USER', `private ${other.tag}`);
    const context = await assembler.assemble(her.userId, { question: 'Hello there', conversationId: mine });
    expect(context.turns!.map((turn) => turn.content)).toEqual(Array.from({ length: RECENT_TURNS }, (_, i) => `turn ${i + 4}`));
    const foreign = await assembler.assemble(her.userId, { question: 'Hello there', conversationId: theirs });
    expect(foreign.turns).toEqual([]);
    expect(JSON.stringify(foreign)).not.toContain(other.tag);
    expect((await assembler.assemble(her.userId, { question: 'Hello there', conversationId: 'does-not-exist' })).turns).toEqual([]);
  });

  it('uses at most twenty of what she asked FEMME AI to remember, the newest', async () => {
    const her = await woman(`T${randomUUID().slice(0, 6)}`, { memory: true });
    await prisma.aiMemoryItem.createMany({ data: Array.from({ length: 30 }, (_, i) => ({ userId: her.userId, kind: 'PREFERENCE' as const, text: `Preference ${String(i).padStart(2, '0')}`, createdAt: new Date(Date.now() + (i + 1) * 1000) })) });
    const memory = (await assembler.assemble(her.userId, { question: 'Hello there' })).facts.filter((fact) => fact.origin === 'MEMORY');
    expect(memory).toHaveLength(20);
    expect(memory.map((fact) => fact.text).join('\n')).toContain('Preference 29');
    expect(memory.map((fact) => fact.text).join('\n')).not.toContain('Preference 05');
  });

  it('drops, by the hierarchy, a finding the findings reader handed over that rests on a kind she did not allow', async () => {
    const her = await woman(`H${randomUUID().slice(0, 6)}`);
    await settings.update(her.userId, { categories: ['REPRODUCTIVE'] });
    const reader = app.get(AiFindingsContextToken);
    const spy = vi.spyOn(reader, 'facts').mockResolvedValue({
      facts: [{ category: 'MEDICATIONS', categories: ['MEDICATIONS'], origin: 'FINDING', rank: 1, domain: 'x', kind: 'y', text: `Finding leaked ${her.tag}`, when: null, ref: { table: 'Finding', id: 'leak', revision: null }, provenance: { source: 'SYSTEM', verification: 'UNVERIFIED', inputChannel: 'SYSTEM' }, flags: [] }],
      dropped: [],
      estimates: [],
    });
    try {
      const context = await assembler.assemble(her.userId, { question: 'How regular is my cycle?' });
      expect(text(context)).not.toContain('Finding leaked');
      expect(context.layersDropped).toEqual([{ key: 'FINDING|x|Finding:leak', reason: 'CATEGORY_NOT_ALLOWED', by: 'PERMISSIONS' }]);
    } finally {
      spy.mockRestore();
    }
  });

  it('keeps the recent turns within their size, dropping the oldest first', async () => {
    const her = await woman(`B${randomUUID().slice(0, 6)}`);
    const id = (await conversations.create(her.userId)).id;
    for (const word of ['first', 'second', 'third']) await conversations.append(her.userId, id, 'USER', `${word} ${'x'.repeat(7000)}`);
    const turns = (await assembler.assemble(her.userId, { question: 'Hello there', conversationId: id })).turns!;
    expect(turns).toHaveLength(1);
    expect(turns[0].content.startsWith('third')).toBe(true);
  });

  it('is the same for every woman asking the same question, apart from her own records: no one else appears', async () => {
    const cohort = await Promise.all(Array.from({ length: 3 }, (_, i) => woman(`Z${i}${randomUUID().slice(0, 5)}`, { memory: true, dating: true })));
    for (const her of cohort) {
      const context = await assembler.assemble(her.userId, { question: 'Tell me about my pregnancy, medicines and cycle' });
      const everything = JSON.stringify(context);
      expect(everything).toContain(her.tag);
      for (const other of cohort.filter((x) => x.userId !== her.userId)) expect(everything).not.toContain(other.tag);
    }
  });

  it('keeps the whole request within the limits and numbers its facts in order', async () => {
    const her = await woman(`K${randomUUID().slice(0, 6)}`, { memory: true, dating: true });
    views.set(her.userId, [finding()]);
    const context = await assembler.assemble(her.userId, { question: 'Tell me everything about my cycle, medicines, allergies, pregnancy and conditions' });
    expect(context.facts.map((fact) => fact.token)).toEqual(context.facts.map((_, i) => `R${i + 1}`));
    expect(context.facts.length).toBeLessThanOrEqual(60);
    // what describes her comes before what happened
    const firstDated = context.facts.findIndex((fact) => fact.when !== null && fact.origin === 'RECORD' && !fact.flags.includes('OPEN_ENDED'));
    const lastUndated = context.facts.map((fact) => fact.when).lastIndexOf(null);
    if (firstDated !== -1) expect(lastUndated).toBeLessThan(firstDated);
  });

  it('stores nothing and calls no model', async () => {
    const her = await woman(`S${randomUUID().slice(0, 6)}`);
    const before = await Promise.all([prisma.aiConversation.count(), prisma.aiMessage.count(), prisma.aiMemoryItem.count()]);
    await assembler.assemble(her.userId, { question: 'My secret question about my medicine' });
    expect(await Promise.all([prisma.aiConversation.count(), prisma.aiMessage.count(), prisma.aiMemoryItem.count()])).toEqual(before);
    expect(await prisma.auditEvent.count({ where: { subjectId: her.userId, resourceType: { in: ['AI_PROVIDER_CALL', 'AI_CONNECTIVITY_CHECK'] } } })).toBe(0);
  });
});
