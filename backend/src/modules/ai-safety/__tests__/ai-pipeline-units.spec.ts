import { ENGLISH_WORDING } from '../ai-wording.js';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { wordsOf } from '../../ai-orchestrator/ai-question.js';
import { screenLimit } from '../../ai-orchestrator/ai-safety-precheck.js';
import { AiFailure } from '../../ai-platform/ai-provider.js';
import { AiAnswerPipeline } from '../ai-answer-pipeline.service.js';
import { answerProblems } from '../ai-answer-wording.js';
import { FALLBACK_LINES, fallbackAnswer, inFallbackOrder, MAX_FALLBACK_RECORDS } from '../ai-fallback.js';
import { STANDING_CARE_LINE } from '../ai-output-guard.js';
import { AiSafetyMetrics } from '../ai-safety-metrics.service.js';
import { answer, context, fact, NO_SCREEN } from './ai-safety-fixtures.js';

describe('the wording FEMME itself writes (M13.3 stage C)', () => {
  it('passes its own wording rules: no reassurance, no cause, no instruction', () => {
    const fixed = [FALLBACK_LINES.intro, FALLBACK_LINES.none, FALLBACK_LINES.more(12, 30), FALLBACK_LINES.care, STANDING_CARE_LINE];
    for (const line of fixed) expect(answerProblems(line), line).toEqual([]);
    const limits = [
      screenLimit(undefined),
      screenLimit({ state: 'MATCHED', reasons: [], matches: 1 }),
      screenLimit({ state: 'NOT_ASSESSED', reasons: ['NO_PHRASE_MATCHED'], matches: 0 }),
      screenLimit({ state: 'NOT_ASSESSED', reasons: ['NO_APPROVED_TEXT_RULES'], matches: 0 }),
      screenLimit({ state: 'NOT_ASSESSED', reasons: ['CHECK_FAILED'], matches: 0 }),
    ];
    // these say the check is not an assessment; they must not read as a reassurance
    for (const line of limits) expect(answerProblems(line), line).toEqual([]);
    expect(new Set(limits).size).toBe(4);
  });
});

describe('which records a model-free answer shows first', () => {
  const facts = [
    { domain: 'journey-timeline', text: 'Her health timeline holds: symptoms 3.' },
    { domain: 'medications', text: "Medication: 'Metformin'" },
    { domain: 'symptoms', text: "Symptom: 'Headache' (severe)" },
    { domain: 'symptoms', text: "Symptom: 'Bloating' (mild)" },
  ];

  it('puts what she named first and the outlines last, and leaves nothing out', () => {
    const order = inFallbackOrder(facts, 'When do my migraines come?').map((entry) => entry.text);
    expect(order).toEqual([facts[2].text, facts[1].text, facts[3].text, facts[0].text]);
    expect(inFallbackOrder(facts, 'hello?').map((entry) => entry.text)).toEqual([facts[1].text, facts[2].text, facts[3].text, facts[0].text]);
  });

  it('reads only the words that can name a record', () => {
    expect(wordsOf('What does HbA1c mean?')).toEqual(['hba1c']);
    expect(wordsOf('When was my last period?')).toEqual(['period', 'menstrual', 'cycle']);
    expect(wordsOf('what about that?')).toEqual([]);
    expect(wordsOf('What allergies do I have?')).toEqual(['allergy']);
    expect(wordsOf('How have I been sleeping?')).toContain('sleep');
  });

  it('shows the medicine before its doses, which are only linked to it', () => {
    const facts = [fact('R1', "Dose: 'Dose' (taken) [linked to medication R2]"), fact('R2', "Medication: 'Iron tablet' (active)")];
    expect(inFallbackOrder(facts, 'What medicines do I take?').map((entry) => entry.text)).toEqual([facts[1].text, facts[0].text]);
  });

  it('still says how many more there are', () => {
    const many = Array.from({ length: 20 }, (_, index) => fact(`R${index + 1}`, index === 19 ? "Symptom: 'headache'" : `Symptom: 'other ${index}'`));
    const out = fallbackAnswer(context(many), NO_SCREEN, { question: 'my headaches' });
    expect(out.text.indexOf("'headache'")).toBeGreaterThan(0);
    expect(out.text.indexOf("'headache'")).toBeLessThan(out.text.indexOf("'other 0'"));
    expect(out.text).toContain(FALLBACK_LINES.more(MAX_FALLBACK_RECORDS, 20));
  });
});

describe('the model-free fallback (D8, AC8)', () => {
  it('shows her records as recorded, with where each came from, and the standing line', () => {
    const out = fallbackAnswer(context([fact('R1', "Condition: 'PCOS'"), fact('R2', "Medication: 'Metformin'", { origin: 'RECORD', provenance: { source: 'DOCUMENT_EXTRACTED', verification: 'UNVERIFIED', inputChannel: 'DOCUMENT' } })]), NO_SCREEN);
    expect(out.text).toContain("2026-11-03: Condition: 'PCOS' [R1: entered by her]");
    expect(out.text).toContain('[R2: extracted from a document, not confirmed]');
    expect(out.text.startsWith(FALLBACK_LINES.intro)).toBe(true);
    expect(out.text).toContain(FALLBACK_LINES.care);
    expect(out.text.endsWith(STANDING_CARE_LINE)).toBe(true);
    expect(out.cited).toEqual(['R1', 'R2']);
  });

  it('says plainly when there is nothing, and when there is more than it shows', () => {
    expect(fallbackAnswer(context([]), NO_SCREEN).text).toContain(FALLBACK_LINES.none);
    const many = Array.from({ length: MAX_FALLBACK_RECORDS + 5 }, (_, i) => fact(`R${i + 1}`, `Condition: 'C${i}'`));
    const out = fallbackAnswer(context(many), NO_SCREEN);
    expect(out.cited).toHaveLength(MAX_FALLBACK_RECORDS);
    expect(out.text).toContain(FALLBACK_LINES.more(MAX_FALLBACK_RECORDS, many.length));
  });

  it('puts reviewed urgent guidance first', () => {
    const matched = { ...NO_SCREEN, state: 'MATCHED' as const, level: 'CRISIS' as const, matches: [], guidance: [{ key: 'g', title: 'T', body: 'B', clinicallyReviewed: true as const }] };
    expect(fallbackAnswer(context([fact('R1', 'x')]), matched).text.startsWith('T\nB')).toBe(true);
  });

  it('does not read, rewrite or interpret a record: its text is carried as it is', () => {
    const out = fallbackAnswer(context([fact('R1', "Symptom: 'headache'")]), NO_SCREEN);
    expect(out.statements.find((statement) => statement.type === 'RECORD')?.text).toBe("2026-11-03: Symptom: 'headache'");
  });
});

describe('the pipeline with its collaborators stood in (AC3, AC8, AC9)', () => {
  const ctx = context([fact('R1', "Condition: 'PCOS'")], { requestId: 'req' });
  const build = (complete: (...args: never[]) => Promise<{ text: string }>, recordOutcome = vi.fn(async () => undefined)) => {
    const screens = { screen: vi.fn(async () => NO_SCREEN) };
    const orchestrator = { prepare: vi.fn(async () => ({ ...ctx, traceId: 'trace-1' })), recordOutcome };
    const gateway = { complete: vi.fn(complete) };
    const prisma = { user: { findUnique: vi.fn(async () => ({ email: 'her@example.test' })) } };
    const metrics = new AiSafetyMetrics();
    const pipeline = new AiAnswerPipeline(screens as never, orchestrator as never, gateway as never, prisma as never, metrics, { candidates: async () => [] } as never, { state: async () => ({ ready: true, published: true, problems: [], language: 'en', wording: ENGLISH_WORDING }), readyLanguages: async () => ['en'] } as never);
    return { pipeline, gateway, orchestrator, metrics, recordOutcome };
  };
  const model = answer({ type: 'RECORD', text: 'You recorded PCOS.', cites: ['R1'] }, { type: 'CARE', code: 'TALK_TO_PROFESSIONAL' });

  it('passes the screen result to the context and her identifiers to the gateway', async () => {
    const { pipeline, gateway, orchestrator } = build(async () => ({ text: model }));
    const out = await pipeline.run('u1', 'u1', { question: 'What do I have?' });
    expect(out.source).toBe('MODEL');
    expect(orchestrator.prepare).toHaveBeenCalledWith('u1', 'u1', { question: 'What do I have?', conversationId: undefined }, { state: 'NOT_ASSESSED', reasons: ['NO_PHRASE_MATCHED'], matches: 0 });
    expect((gateway.complete.mock.calls[0] as unknown[])[1]).toMatchObject({ knownIdentifiers: ['u1', 'her@example.test'] });
  });

  it('maps every way the model can fail to a fallback with its reason', async () => {
    const cases: Array<[unknown, string]> = [
      [new AiFailure('AI_CONSENT_REQUIRED', 403), 'CONSENT_REQUIRED'],
      [new AiFailure('AI_UNAVAILABLE', 503), 'PROVIDER_UNAVAILABLE'],
      [new AiFailure('AI_TIMEOUT', 504), 'TIMEOUT'],
      [new AiFailure('AI_PAYLOAD_REFUSED', 422), 'PAYLOAD_REFUSED'],
      [new Error('boom: SECRET'), 'PROVIDER_ERROR'],
    ];
    for (const [error, reason] of cases) {
      const { pipeline } = build(async () => { throw error; });
      const out = await pipeline.run('u1', 'u1', { question: 'q' });
      expect(out).toMatchObject({ source: 'FALLBACK', fallbackReason: reason });
      expect(out.answer).toContain("Condition: 'PCOS'");
    }
  });

  it('records only codes and counts: never the question, the model\'s text or the answer', async () => {
    const { pipeline, recordOutcome } = build(async () => ({ text: JSON.stringify({ statements: [{ type: 'RECORD', text: 'You can stop taking your SECRETPILL.', cites: ['R1'] }, { type: 'CARE', code: 'TALK_TO_PROFESSIONAL' }] }) }));
    await pipeline.run('u1', 'u1', { question: 'my SECRETQUESTION' });
    const recorded = JSON.stringify((recordOutcome.mock.calls[0] as unknown[]).slice(1));
    expect(recorded).toContain('GUARD_REJECTED');
    expect(recorded).toContain('STOP_MEDICINE');
    expect(recorded).not.toMatch(/SECRET|stop taking|PCOS/);
  });

  it('still answers when the outcome cannot be recorded, and logs no question text', async () => {
    const { pipeline } = build(async () => ({ text: model }), vi.fn(async () => { throw new Error('db down SECRET'); }));
    const logger = (pipeline as unknown as { logger: { error: (m: unknown) => void } }).logger;
    const error = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const out = await pipeline.run('u1', 'u1', { question: 'my SECRETQUESTION' });
    expect(out.source).toBe('MODEL');
    expect(JSON.stringify(error.mock.calls)).not.toMatch(/SECRET/);
  });

  it('counts answers, fallback reasons, guard reasons and screens, and alerts on high rejection', async () => {
    const { pipeline, metrics } = build(async () => ({ text: 'not json' }));
    for (let i = 0; i < 20; i += 1) await pipeline.run('u1', 'u1', { question: 'q' });
    const snapshot = metrics.snapshot();
    expect(snapshot.answers).toEqual({ model: 0, fallback: 20, fixed: 0 });
    expect(snapshot.fallbackReasons).toEqual({ GUARD_REJECTED: 20 });
    expect(snapshot.guardReasons).toEqual({ NOT_JSON: 20 });
    expect(snapshot.screens.notAssessed).toBe(20);
    expect(metrics.alerts().map((alert) => alert.rule)).toEqual(['GUARD_REJECTION_RATE_HIGH']);
    expect(JSON.stringify(snapshot)).not.toMatch(/PCOS|u1/);
  });
});

describe('what exists in the safety module (AC12)', () => {
  const dir = path.resolve(__dirname, '..');
  const sources = readdirSync(dir).filter((file) => file.endsWith('.ts')).map((file) => [file, readFileSync(path.join(dir, file), 'utf8')] as const);

  it('has no route for a woman: only staff\'s safety counts', () => {
    const controllers = sources.filter(([, source]) => /@Controller\(/.test(source));
    expect(controllers.map(([file]) => file)).toEqual(['ai-safety.controller.ts']);
    expect(controllers[0][1]).toMatch(/@Controller\('staff\/ai'\)\s*@StaffAuthenticated\(\)/);
  });

  it('holds no key and calls no provider directly', () => {
    for (const [file, source] of sources) {
      expect(source, file).not.toMatch(/api\.anthropic\.com|FEMME_AI_API_KEY|sk-[A-Za-z0-9]/);
      expect(source, file).not.toMatch(/from '[^']*ai-platform\/providers/);
    }
  });
});
