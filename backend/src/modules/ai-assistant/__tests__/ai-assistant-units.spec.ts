import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { citedSources, usedSummary } from '../../ai-safety/ai-answer-view.js';
import { context, fact } from '../../ai-safety/__tests__/ai-safety-fixtures.js';
import { AiAssistantService, ANSWER_IN_PROGRESS_SECONDS } from '../ai-assistant.service.js';
import { AiQuotaService, DEFAULT_QUESTIONS_PER_DAY, DEFAULT_QUESTIONS_PER_HOUR } from '../ai-quota.service.js';

const NOW = new Date('2026-12-18T12:00:00Z');
const ago = (seconds: number) => new Date(NOW.getTime() - seconds * 1000);

// the languages whose packs are ready: English only, unless a test says otherwise
const packs = { readyLanguages: async () => ['en'] } as never;

describe('the question limits (M13.4 D13, AC10)', () => {
  const prisma = (events: Date[]) => ({
    auditEvent: {
      count: vi.fn(async ({ where }: { where: { occurredAt: { gte: Date } } }) => events.filter((at) => at >= where.occurredAt.gte).length),
      findFirst: vi.fn(async ({ where, skip }: { where: { occurredAt: { gte: Date } }; skip: number }) => {
        const inside = events.filter((at) => at >= where.occurredAt.gte).sort((a, b) => a.getTime() - b.getTime());
        return inside[skip] ? { occurredAt: inside[skip] } : null;
      }),
    },
  });

  it('allows 30 an hour and 150 a day by default, and says when to ask again', async () => {
    expect([DEFAULT_QUESTIONS_PER_HOUR, DEFAULT_QUESTIONS_PER_DAY]).toEqual([30, 150]);
    const events = Array.from({ length: 30 }, (_, i) => ago(3000 - i * 10)); // the oldest is 3000 s ago
    const result = await new AiQuotaService(prisma(events) as never).check('u', NOW);
    expect(result).toEqual({ allowed: false, window: 'HOUR', retryAfterSeconds: 600 });
    expect(await new AiQuotaService(prisma(events.slice(1)) as never).check('u', NOW)).toEqual({ allowed: true });
  });

  it('waits only for the event that makes her count reach the limit to leave the window', async () => {
    process.env.FEMME_AI_QUESTIONS_PER_HOUR = '2';
    try {
      const events = [ago(3500), ago(3000), ago(100), ago(50)]; // four in the hour, the limit is two
      const result = await new AiQuotaService(prisma(events) as never).check('u', NOW);
      expect(result).toEqual({ allowed: false, window: 'HOUR', retryAfterSeconds: 3600 - 100 });
    } finally {
      delete process.env.FEMME_AI_QUESTIONS_PER_HOUR;
    }
  });

  it('applies the day limit when the hour is fine, and ignores odd settings', async () => {
    process.env.FEMME_AI_QUESTIONS_PER_DAY = '3';
    process.env.FEMME_AI_QUESTIONS_PER_HOUR = 'many';
    try {
      const events = [ago(20_000), ago(30_000), ago(40_000)];
      expect(new AiQuotaService({} as never).limits()).toEqual({ perHour: 30, perDay: 3 });
      expect(await new AiQuotaService(prisma(events) as never).check('u', NOW)).toEqual({ allowed: false, window: 'DAY', retryAfterSeconds: 86_400 - 40_000 });
    } finally {
      delete process.env.FEMME_AI_QUESTIONS_PER_DAY;
      delete process.env.FEMME_AI_QUESTIONS_PER_HOUR;
    }
  });
});

describe('the assistant service (D3, D5)', () => {
  const result = { answer: 'The answer.', source: 'MODEL', fallbackReason: null, traceId: 't1', screen: { state: 'NOT_ASSESSED', level: null, guidanceShown: 0 }, sources: [], used: { used: [], leftOut: [], text: '' }, limits: [], education: [] };
  const build = (over: { consent?: boolean; owns?: boolean; previous?: unknown; newest?: unknown; quota?: unknown; appendError?: unknown; language?: string; ready?: string[] } = {}) => {
    const conversations = {
      owns: vi.fn(async () => over.owns ?? true),
      findQuestion: vi.fn(async () => over.previous ?? null),
      newest: vi.fn(async () => over.newest ?? null),
      append: vi.fn(async (_u: string, _c: string, role: string) => {
        if (over.appendError && role === 'USER') throw over.appendError;
        return { id: role === 'USER' ? 'q1' : 'a1', createdAt: NOW };
      }),
      create: vi.fn(async () => ({ id: 'c1' })),
    };
    const pipeline = { hasConsent: vi.fn(async () => over.consent ?? true), run: vi.fn(async () => result) };
    const orchestrator = { traceSummary: vi.fn(async () => null) };
    const quota = { check: vi.fn(async () => over.quota ?? { allowed: true }) };
    // M13.5: nothing she writes in these tests is a statement to record, so the drafts answer "none" and the screen is not reached
    const drafts = { answer: vi.fn(async () => ({ outcome: 'NONE' })), prepare: vi.fn(async () => ({ outcome: 'NONE' })), viewFor: vi.fn(async () => null) };
    const screens = { screen: vi.fn() };
    return { service: new AiAssistantService(conversations as never, pipeline as never, orchestrator as never, quota as never, drafts as never, screens as never, { getMine: vi.fn(async () => ({ language: over.language ?? 'en' })) } as never, ({ readyLanguages: async () => over.ready ?? ['en'] }) as never), conversations, pipeline, quota };
  };
  const input = { question: 'q', clientMessageId: 'abcdefgh1234' };

  it('takes the language of her answers from her stored preference and the supported languages, never from the request (M13.7 F1)', async () => {
    const { service, pipeline } = build({ language: 'hi' });
    // a language that is not supported is English, whatever it is stored as and whatever the request says
    await service.ask('u', 'c', { ...input, language: 'te' } as never);
    expect(pipeline.run).toHaveBeenCalledWith('u', 'u', { question: 'q', conversationId: 'c', language: 'en', languageNotice: 'NONE', romanised: false });
    const other = build({ language: 'en' });
    await other.service.ask('u', 'c', { ...input, language: 'hi' } as never);
    expect(other.pipeline.run).toHaveBeenCalledWith('u', 'u', { question: 'q', conversationId: 'c', language: 'en', languageNotice: 'NONE', romanised: false });
  });

  it('answers in the language of each message, so she can switch in mid-conversation, and says so when that language is not ready or not one of the four (M13.7 D2)', async () => {
    const all = build({ ready: ['en', 'te', 'hi', 'kn'] });
    const ask = async (question: string) => {
      all.pipeline.run.mockClear();
      await all.service.ask('u', 'c', { question, clientMessageId: `m-${question.length}-${Math.random()}` } as never);
      return (all.pipeline.run.mock.calls[0] as unknown[])[2] as { language: string; languageNotice: string; romanised: boolean };
    };
    expect(await ask('मेरे सिरदर्द के बारे में बताइए')).toMatchObject({ language: 'hi', languageNotice: 'NONE', romanised: false });
    expect(await ask('What did I record about my period?')).toMatchObject({ language: 'en', languageNotice: 'NONE' });
    expect(await ask('నా తలనొప్పి గురించి చెప్పండి')).toMatchObject({ language: 'te' });
    expect(await ask('nanage tale novu ide hege helri')).toMatchObject({ language: 'kn', romanised: true });
    expect(await ask('எனக்கு தலைவலி இருக்கிறது')).toMatchObject({ language: 'en', languageNotice: 'UNSUPPORTED_LANGUAGE' });
    const none = build({ ready: ['en'] });
    await none.service.ask('u', 'c', { question: 'నా తలనొప్పి గురించి చెప్పండి', clientMessageId: 'm-te' } as never);
    expect((none.pipeline.run.mock.calls[0] as unknown[])[2]).toMatchObject({ language: 'en', languageNotice: 'LANGUAGE_NOT_READY' });
  });

  it('reads nothing and calls no model without consent, before it even looks for the conversation', async () => {
    const { service, conversations, pipeline } = build({ consent: false });
    await expect(service.ask('u', 'c', input)).rejects.toMatchObject({ status: 403 });
    expect(conversations.owns).not.toHaveBeenCalled();
    expect(pipeline.run).not.toHaveBeenCalled();
  });

  it('refuses a conversation that is not hers as missing', async () => {
    const { service, pipeline } = build({ owns: false });
    await expect(service.ask('u', 'c', input)).rejects.toMatchObject({ status: 404 });
    expect(pipeline.run).not.toHaveBeenCalled();
  });

  it('stores the question, runs the pipeline for her own records only, then stores the answer with its trace', async () => {
    const { service, conversations, pipeline } = build();
    const reply = await service.ask('u', 'c', input);
    expect(pipeline.run).toHaveBeenCalledWith('u', 'u', { question: 'q', conversationId: 'c', language: 'en', languageNotice: 'NONE', romanised: false });
    expect(conversations.append).toHaveBeenNthCalledWith(1, 'u', 'c', 'USER', 'q', { clientMessageId: 'abcdefgh1234' });
    expect(conversations.append).toHaveBeenNthCalledWith(2, 'u', 'c', 'ASSISTANT', 'The answer.', { replyToId: 'q1', traceId: 't1', answerSource: 'MODEL' });
    expect(reply).toMatchObject({ messageId: 'a1', replyToId: 'q1', replayed: false });
  });

  it('answers a question asked again from what was stored, without a second model call or message', async () => {
    const { service, conversations, pipeline } = build({ previous: { question: { id: 'q1', createdAt: ago(5) }, reply: { id: 'a1', content: 'Stored.', traceId: null, answerSource: 'MODEL' } } });
    expect(await service.ask('u', 'c', input)).toMatchObject({ replayed: true, answer: 'Stored.', messageId: 'a1' });
    expect(pipeline.run).not.toHaveBeenCalled();
    expect(conversations.append).not.toHaveBeenCalled();
  });

  it('holds the conversation while a question is waiting, and frees it when that question is older than the allowance', async () => {
    const recent = build({ newest: { role: 'USER', createdAt: new Date(), unanswered: true } });
    await expect(recent.service.ask('u', 'c', input)).rejects.toMatchObject({ status: 409 });
    expect(recent.pipeline.run).not.toHaveBeenCalled();
    const stale = build({ newest: { role: 'USER', createdAt: new Date(Date.now() - (ANSWER_IN_PROGRESS_SECONDS + 5) * 1000), unanswered: true } });
    await expect(stale.service.ask('u', 'c', input)).resolves.toMatchObject({ replayed: false });
    // the same question asked again while its first try is still running is refused; after the allowance it is run again, on the stored question
    const again = build({ previous: { question: { id: 'q9', createdAt: new Date() }, reply: null } });
    await expect(again.service.ask('u', 'c', input)).rejects.toMatchObject({ status: 409 });
    const stuck = build({ previous: { question: { id: 'q9', createdAt: new Date(Date.now() - (ANSWER_IN_PROGRESS_SECONDS + 5) * 1000) }, reply: null } });
    await stuck.service.ask('u', 'c', input);
    expect(stuck.conversations.append).toHaveBeenCalledTimes(1);
    expect(stuck.conversations.append).toHaveBeenCalledWith('u', 'c', 'ASSISTANT', 'The answer.', expect.objectContaining({ replyToId: 'q9' }));
  });

  it('treats the same client id arriving twice at once as an answer in progress', async () => {
    const { service, pipeline } = build({ appendError: Object.assign(new Error('unique'), { code: 'P2002' }) });
    await expect(service.ask('u', 'c', input)).rejects.toMatchObject({ status: 409 });
    expect(pipeline.run).not.toHaveBeenCalled();
  });

  it('refuses over the limit before storing anything, with the wait in the error', async () => {
    const { service, conversations } = build({ quota: { allowed: false, window: 'DAY', retryAfterSeconds: 77 } });
    await expect(service.ask('u', 'c', input)).rejects.toMatchObject({ status: 429, response: expect.objectContaining({ error: 'AI_QUESTION_LIMIT_DAY', retryAfterSeconds: 77 }) });
    expect(conversations.append).not.toHaveBeenCalled();
  });

  it('shortens a stored answer at a line break and says so, never in the middle of a sentence', async () => {
    const { service, conversations } = build();
    const long = `${'Line of the answer.\n'.repeat(600)}`;
    (service as unknown as { pipeline: { run: () => unknown } }).pipeline.run = async () => ({ ...result, answer: long });
    await service.ask('u', 'c', input);
    const stored = (conversations.append.mock.calls[1] as unknown[])[3] as string;
    expect(stored.length).toBeLessThanOrEqual(8000);
    expect(stored.endsWith('Ask again for the rest.]')).toBe(true);
    expect(stored.split('\n').filter((line) => line && !line.startsWith('[This')).every((line) => line === 'Line of the answer.')).toBe(true);
  });
});

describe('what an answer says it used and cited (AI-093, AC8)', () => {
  const ctx = context([fact('R1', "Condition: 'PCOS'", { category: 'CONDITIONS', domain: 'conditions' }), fact('R2', 'x', { category: 'MEDICATIONS', domain: 'medications' })], {
    categories: { used: ['CONDITIONS', 'MEDICATIONS'], leftOut: [{ category: 'REPRODUCTIVE', reason: 'NOT_ALLOWED_BY_HER' }] },
    coverage: [{ category: 'CONDITIONS', state: 'READ', records: 3, lastRecordedOn: '2026-11-03', awaitingConfirmation: 0 }, { category: 'MEDICATIONS', state: 'READ', records: 1, lastRecordedOn: null, awaitingConfirmation: 0 }] as never,
  });

  it('says what was used and what was not, from the context and never from a model', () => {
    expect(usedSummary(ctx).text).toBe('Used: conditions (3 records, latest 2026-11-03), medications (1 record). Not used: reproductive (not allowed by her).');
    expect(usedSummary(context([], { categories: { used: [], leftOut: [] } })).text).toBe('No records were used.');
  });

  it('describes each cited record with where to find it, and none that was not cited or does not exist', () => {
    expect(citedSources(ctx, ['R2', 'R9'])).toEqual([{ token: 'R2', kind: 'medications', category: 'MEDICATIONS', when: '2026-11-03', provenance: 'entered by her', ref: { table: 'Condition', id: 'id-R2' } }]);
  });
});

describe('what exists in the assistant module (AC1)', () => {
  const dir = path.resolve(__dirname, '..');
  const sources = readdirSync(dir).filter((file) => file.endsWith('.ts')).map((file) => [file, readFileSync(path.join(dir, file), 'utf8')] as const);

  it('reaches a model only through the pipeline, reads no record table and holds no key', () => {
    for (const [file, source] of sources) {
      expect(source, file).not.toMatch(/ai-gateway|ai-provider|providers\//);
      expect(source, file).not.toMatch(/api\.anthropic\.com|FEMME_AI_API_KEY|sk-[A-Za-z0-9]/);
      // the feedback service holds its own table and the audit trail; every other file reads no table
      expect(source, file).not.toMatch(file === 'ai-feedback.service.ts' ? /this\.prisma\.(?!aiMessageFeedback|auditEvent|\$transaction)\w+\./ : /this\.prisma\.(?!auditEvent)\w+\./);
    }
  });

  it('has exactly four routes for a woman (start, ask, ask with the answer streamed in sentences (S1b), rate an answer), all behind sign-in, and one for staff', () => {
    const controller = sources.find(([file]) => file === 'ai-assistant.controller.ts')![1];
    expect((controller.match(/@(Post|Get|Delete|Patch|Put)\(/g) ?? []).length).toBe(5);
    expect(controller.match(/@Post\(':id\/messages(?:\/stream)?'\)/g)).toHaveLength(2);
    expect(controller).toMatch(/@Controller\('ai\/conversations'\)\s*@UseGuards\(JwtAuthGuard\)/);
    expect(controller).toMatch(/@Controller\('ai\/messages'\)\s*@UseGuards\(JwtAuthGuard\)/);
    expect(controller).toMatch(/@Controller\('staff\/ai'\)\s*@StaffAuthenticated\(\)/);
  });
});

describe('logging in the assistant service (M13.5 D10, AC1)', () => {
  const NOW2 = new Date('2026-12-19T05:00:00Z');
  const make = (prepared: unknown, screen: unknown) => {
    const conversations = {
      owns: vi.fn(async () => true), findQuestion: vi.fn(async () => null), newest: vi.fn(async () => null),
      append: vi.fn(async (_u: string, _c: string, role: string) => ({ id: role === 'USER' ? 'q1' : 'a1', createdAt: NOW2 })),
    };
    const pipeline = { hasConsent: vi.fn(async () => true), run: vi.fn() };
    const drafts = { answer: vi.fn(async () => ({ outcome: 'NONE' })), prepare: vi.fn(async () => prepared), viewFor: vi.fn(async () => null), batchViews: vi.fn(async () => []) };
    const screens = { screen: vi.fn(async () => screen) };
    const quota = { check: vi.fn(async () => ({ allowed: true })) };
    return { service: new AiAssistantService(conversations as never, pipeline as never, { traceSummary: vi.fn() } as never, quota as never, drafts as never, screens as never, { getMine: vi.fn(async () => ({ language: 'en' })) } as never, packs), conversations, pipeline, drafts };
  };
  const draft = { id: 'd1', kind: 'SYMPTOM', status: 'PENDING', revision: 1, fields: [], missing: [], question: null, canConfirm: true, notice: 'n', expiresAt: 'x', confirmed: null, alsoMentioned: [], label: 'Symptom' };
  const unmatched = { state: 'NO_RULE_MATCHED', level: null, guidance: [], guidanceMissing: [], help: null, matches: [], reasons: [] };
  const matched = { state: 'MATCHED', level: 'EMERGENCY_NOW', guidance: [{ key: 'g', title: 'Get urgent help now', body: 'Call emergency services.', clinicallyReviewed: true }], guidanceMissing: [], help: null, matches: [{}], reasons: [] };

  it('shows the draft, stores the reply as FEMME\'s fixed words linked to the draft, and calls no model', async () => {
    const { service, conversations, pipeline } = make({ outcome: 'DRAFT', draft, drafts: [draft], reply: 'Here is what I understood.' }, unmatched);
    const out = await service.ask('u', 'c', { question: 'I have a headache since morning', clientMessageId: 'abcdefgh1234' });
    expect(out).toMatchObject({ source: 'FIXED', draft: { id: 'd1' }, answer: 'Here is what I understood.' });
    expect(pipeline.run).not.toHaveBeenCalled();
    expect(conversations.append).toHaveBeenNthCalledWith(2, 'u', 'c', 'ASSISTANT', 'Here is what I understood.', { replyToId: 'q1', answerSource: 'FIXED', draftId: 'd1' });
  });

  it('puts the reviewed urgent guidance before the draft when what she wrote matches an urgent rule', async () => {
    const { service } = make({ outcome: 'DRAFT', draft, drafts: [draft], reply: 'Here is what I understood.' }, matched);
    const out = await service.ask('u', 'c', { question: 'I have severe chest pain since morning', clientMessageId: 'abcdefgh1235' });
    expect(out.answer.indexOf('Get urgent help now')).toBeGreaterThanOrEqual(0);
    expect(out.answer.indexOf('Get urgent help now')).toBeLessThan(out.answer.indexOf('Here is what I understood.'));
    expect(out.screen).toMatchObject({ state: 'MATCHED', level: 'EMERGENCY_NOW', guidanceShown: 1 });
  });

  it('answers a fixed refusal with no draft, and goes on to the pipeline when there is nothing to record', async () => {
    const fixed = make({ outcome: 'FIXED', reply: 'You already have 5 entries waiting.', reason: 'TOO_MANY_PENDING' }, unmatched);
    expect(await fixed.service.ask('u', 'c', { question: 'I had a headache', clientMessageId: 'abcdefgh1236' })).toMatchObject({ source: 'FIXED', draft: null });
    const none = make({ outcome: 'NONE' }, unmatched);
    none.pipeline.run.mockResolvedValue({ answer: 'x', source: 'MODEL', fallbackReason: null, traceId: 't', screen: { state: 'NOT_ASSESSED', level: null, guidanceShown: 0 }, sources: [], used: { used: [], leftOut: [] }, limits: [], education: [] } as never);
    await none.service.ask('u', 'c', { question: 'Why do I get headaches?', clientMessageId: 'abcdefgh1237' });
    expect(none.pipeline.run).toHaveBeenCalledOnce();
  });
});
