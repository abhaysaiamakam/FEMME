import { ENGLISH_WORDING } from '../ai-wording.js';
import { describe, expect, it, vi } from 'vitest';

import { CARE_CODES, LIMIT_CODES } from '../ai-answer-codes.js';
import { AiAnswerPipeline } from '../ai-answer-pipeline.service.js';
import { answerProblems } from '../ai-answer-wording.js';
import { nothingRecordedAnswer } from '../ai-fallback.js';
import { guardAnswer, STANDING_CARE_LINE } from '../ai-output-guard.js';
import { AiSafetyMetrics } from '../ai-safety-metrics.service.js';
import { MAX_PER_GROUP, MAX_SHEET_QUESTIONS, SHEET_LINES, visitSheet } from '../ai-visit-sheet.js';
import { AiFailure } from '../../ai-platform/ai-provider.js';
import { answer, BOUNDARY, context, fact, NO_SCREEN } from './ai-safety-fixtures.js';

const rows = [
  fact('R1', "Condition: 'PCOS'", { domain: 'conditions', subject: 'PCOS' }),
  fact('R2', "Medication: 'Metformin'", { domain: 'medications', subject: 'Metformin' }),
  fact('R3', "Laboratory result: 'TSH' (4.2 mIU/L)", { domain: 'laboratory-results', subject: 'TSH', when: '2026-10-02' }),
  fact('R4', "Value read from a laboratory report dated 2026-11-20, page 1: 'Ferritin' 12 ng/mL", { domain: 'document-observations', origin: 'DOCUMENT', subject: 'Ferritin', provenance: { source: 'DOCUMENT_EXTRACTED', verification: 'UNVERIFIED', inputChannel: 'DOCUMENT' } }),
  fact('R5', 'Finding: headaches before periods', { domain: 'cross-condition-relationship', origin: 'FINDING' }),
];

describe('the visit sheet (M13.4 D12, AI-008, AC9)', () => {
  it('lists only her recorded facts in groups, each with its date and where it came from, and no model is involved', () => {
    const out = visitSheet(context(rows), NO_SCREEN);
    expect(out.text.startsWith(SHEET_LINES.intro)).toBe(true);
    expect(out.text).toContain("Your conditions and symptoms:\n\n2026-11-03: Condition: 'PCOS' [R1: entered by her]");
    expect(out.text).toContain('Values read from your reports and not yet confirmed:');
    expect(out.text).toContain('[R4: extracted from a document, not confirmed]');
    expect(out.text).toContain('[R5: a FEMME finding from her records]');
    expect(out.cited).toEqual(['R1', 'R2', 'R3', 'R4', 'R5']);
    expect(out.text.endsWith(STANDING_CARE_LINE)).toBe(true);
  });

  it('asks questions made from her own names, and the fixed ones, up to a limit', () => {
    const out = visitSheet(context(rows), NO_SCREEN).text;
    for (const line of [SHEET_LINES.condition('PCOS'), SHEET_LINES.medicine('Metformin'), SHEET_LINES.result('TSH'), SHEET_LINES.report('Ferritin'), SHEET_LINES.symptoms, SHEET_LINES.update]) expect(out).toContain(line);
    const many = Array.from({ length: 12 }, (_, i) => fact(`R${i + 1}`, 'x', { domain: 'conditions', subject: `Name ${String.fromCharCode(97 + i)}` }));
    const questions = visitSheet(context(many), NO_SCREEN).text.split(SHEET_LINES.questionsHeading)[1].split('\n\n').filter((line) => line.endsWith('?'));
    expect(questions.length).toBeLessThanOrEqual(MAX_SHEET_QUESTIONS);
    expect(visitSheet(context(many), NO_SCREEN).text.match(/Condition|x \[R/g)?.length).toBeLessThanOrEqual(MAX_PER_GROUP + 2);
  });

  it('keeps to the limit of questions and never cuts the one about warning signs', () => {
    const lots = ['conditions', 'medications', 'laboratory-results', 'document-observations'].flatMap((domain) => ['a', 'b', 'c'].map((name) => fact(`R${domain}${name}`, 'x', { domain, subject: `${domain} ${name}` })));
    const sheet = visitSheet(context(lots), NO_SCREEN).text;
    const asked = sheet.split(SHEET_LINES.questionsHeading)[1].split('\n\n').filter((line) => line.endsWith('?'));
    expect(asked).toHaveLength(MAX_SHEET_QUESTIONS);
    expect(asked[0]).toBe(SHEET_LINES.symptoms);
  });

  it('adds the prescriber line when asked to, and puts urgent guidance first', () => {
    expect(visitSheet(context(rows), NO_SCREEN, ['ASK_PRESCRIBER']).text).toContain(CARE_CODES.ASK_PRESCRIBER);
    const matched = { ...NO_SCREEN, state: 'MATCHED' as const, level: 'EMERGENCY_NOW' as const, matches: [], guidance: [{ key: 'g', title: 'GUIDANCE', body: 'Body', clinicallyReviewed: true as const }] };
    expect(visitSheet(context(rows), matched).text.startsWith('GUIDANCE\nBody')).toBe(true);
  });

  it('passes FEMME\'s own wording rules in every fixed line', () => {
    const lines = [SHEET_LINES.intro, SHEET_LINES.questionsHeading, SHEET_LINES.condition('PCOS'), SHEET_LINES.medicine('Metformin'), SHEET_LINES.result('TSH'), SHEET_LINES.report('Ferritin'), SHEET_LINES.symptoms, SHEET_LINES.update];
    for (const line of lines) expect(answerProblems(line), line).toEqual([]);
  });
});

describe('the fixed answers (D6, AC4)', () => {
  it('says nothing is recorded, plainly, with the care line and without a model', () => {
    const out = nothingRecordedAnswer(context([]), NO_SCREEN);
    expect(out.text).toContain(LIMIT_CODES.NOT_RECORDED);
    expect(out.text).toContain(CARE_CODES.TALK_TO_PROFESSIONAL);
    expect(out.text.endsWith(STANDING_CARE_LINE)).toBe(true);
    expect(nothingRecordedAnswer(context([]), NO_SCREEN, { requiredCare: ['ASK_PRESCRIBER'] }).text).toContain(CARE_CODES.ASK_PRESCRIBER);
  });

  const build = (facts: ReturnType<typeof fact>[], intent: string, education: unknown[] = []) => {
    const ctx = context(facts, { needs: { categories: [], overview: false, withheld: [], intent, subjects: [], timeScope: null } as never });
    const complete = vi.fn(async () => ({ text: answer({ type: 'CARE', code: 'TALK_TO_PROFESSIONAL' }) }));
    const recorded: unknown[] = [];
    const pipeline = new AiAnswerPipeline({ screen: async () => NO_SCREEN } as never, { prepare: async () => ({ ...ctx, traceId: 't' }), recordOutcome: async (_u: string, _t: string, o: unknown) => void recorded.push(o) } as never, { hasConsent: async () => true, complete } as never, { user: { findUnique: async () => ({ email: 'a@b.test' }) } } as never, new AiSafetyMetrics(), { candidates: async () => education } as never, { state: async () => ({ ready: true, published: true, problems: [], language: 'en', wording: ENGLISH_WORDING }), readyLanguages: async () => ['en'] } as never);
    return { pipeline, complete, recorded };
  };

  it('calls no model when nothing is recorded and nothing reviewed is on offer, and records why', async () => {
    const { pipeline, complete, recorded } = build([], 'GENERAL');
    const out = await pipeline.run('u', 'u', { question: 'What changed?' });
    expect(out).toMatchObject({ source: 'FIXED', fallbackReason: 'NOTHING_RECORDED', cited: [] });
    expect(complete).not.toHaveBeenCalled();
    expect(recorded[0]).toMatchObject({ answerSource: 'FIXED', fallbackReason: 'NOTHING_RECORDED', promptVersion: null, modelMs: null });
  });

  it('reports a missing consent as that, not as an empty record, and still goes to the gateway that refuses', async () => {
    const ctx = context([], { needs: { categories: [], overview: false, withheld: [], intent: 'GENERAL', subjects: [], timeScope: null } as never });
    const complete = vi.fn(async () => { throw new AiFailure('AI_CONSENT_REQUIRED', 403); });
    const pipeline = new AiAnswerPipeline({ screen: async () => NO_SCREEN } as never, { prepare: async () => ({ ...ctx, traceId: 't' }), recordOutcome: async () => undefined } as never, { hasConsent: async () => false, complete } as never, { user: { findUnique: async () => null } } as never, new AiSafetyMetrics(), { candidates: async () => [] } as never, { state: async () => ({ ready: true, published: true, problems: [], language: 'en', wording: ENGLISH_WORDING }), readyLanguages: async () => ['en'] } as never);
    const out = await pipeline.run('u', 'u', { question: 'x' });
    expect(out).toMatchObject({ source: 'FALLBACK', fallbackReason: 'CONSENT_REQUIRED' });
    expect(complete).toHaveBeenCalledOnce();
  });

  it('does still call the model when a reviewed explanation is on offer, though nothing of hers is recorded', async () => {
    const { pipeline, complete } = build([], 'GENERAL', [{ id: 'E1', key: 'glossary-tsh', kind: 'GLOSSARY', title: 'T', body: 'B', lastReviewedOn: null, sources: [] }]);
    const out = await pipeline.run('u', 'u', { question: 'What is TSH?' });
    expect(complete).toHaveBeenCalledOnce();
    expect(out.source).toBe('MODEL'); // the stand-in model answered with a care code only, which the guard accepts
  });

  it('answers a visit-preparation question with the sheet and no model call', async () => {
    const { pipeline, complete } = build(rows, 'PREPARE_VISIT');
    const out = await pipeline.run('u', 'u', { question: 'What should I discuss with my gynaecologist?' });
    expect(out).toMatchObject({ source: 'FIXED', fallbackReason: 'VISIT_SHEET' });
    expect(out.answer).toContain(SHEET_LINES.intro);
    expect(complete).not.toHaveBeenCalled();
  });

  it('counts fixed answers on their own in the staff numbers', async () => {
    const { pipeline } = build([], 'GENERAL');
    const metrics = (pipeline as unknown as { metrics: AiSafetyMetrics }).metrics;
    await pipeline.run('u', 'u', { question: 'x' });
    expect(metrics.snapshot().answers).toEqual({ model: 0, fallback: 0, fixed: 1 });
  });
});

describe('what the guard adds for findings and drafts (D9, D22, AC6)', () => {
  const ctx = context([
    fact('R1', "Finding: 'headaches before periods'", { origin: 'FINDING', domain: 'cross-condition-relationship' }),
    fact('R2', "Value read from a report, page 1: 'TSH' 6.8 mIU/L", { origin: 'DOCUMENT', domain: 'document-observations', provenance: { source: 'DOCUMENT_EXTRACTED', verification: 'UNVERIFIED', inputChannel: 'DOCUMENT' } }),
    fact('R3', "Comparison for 'TSH': 6.8 mIU/L read from a report, not confirmed; latest confirmed result 4.2 mIU/L. Shown side by side and never combined", { origin: 'DOCUMENT', domain: 'document-comparison', provenance: { source: 'DOCUMENT_EXTRACTED', verification: 'UNVERIFIED', inputChannel: 'DOCUMENT' } }),
    fact('R4', "Laboratory result: 'TSH' (4.2 mIU/L)", { domain: 'laboratory-results' }),
  ]);
  const care = { type: 'CARE', code: 'TALK_TO_PROFESSIONAL' };
  const run = (text: string, cites: string[]) => guardAnswer(answer({ type: 'RECORD', text, cites }, care), ctx, NO_SCREEN, BOUNDARY);

  it('says a stored finding is an observation and not a cause whenever one is cited, once', () => {
    const out = run('A finding lists headaches before periods.', ['R1']);
    expect(out.ok && out.answer.text.split(LIMIT_CODES.OBSERVATION_NOT_CAUSE)).toHaveLength(2);
    const plain = run('You recorded a laboratory result.', ['R4']);
    expect(plain.ok && plain.answer.text).not.toContain(LIMIT_CODES.OBSERVATION_NOT_CAUSE);
  });

  it('never lets a report value be called confirmed, or trended or compared in words with another record', () => {
    expect(run('The value read from your report is TSH 6.8, confirmed.', ['R2'])).toMatchObject({ ok: false, reasons: expect.arrayContaining(['UNSUPPORTED_WORDS']) });
    expect(run('TSH rose from 4.2 to 6.8.', ['R2', 'R4'])).toMatchObject({ ok: false, reasons: expect.arrayContaining(['DRAFT_TRENDED_WITH_CONFIRMED']) });
    expect(run('The report value is higher.', ['R3'])).toMatchObject({ ok: false, reasons: expect.arrayContaining(['DRAFT_TRENDED_WITH_CONFIRMED']) });
    expect(run('The report lists TSH as 6.8 mIU/L.', ['R2']).ok).toBe(true);
    expect(run('A confirmed TSH result of 4.2 mIU/L is also recorded, and the report lists 6.8 mIU/L.', ['R3']).ok).toBe(true);
  });

  it('writes the finding sentence so that it passes the wording rules', () => {
    expect(answerProblems(LIMIT_CODES.OBSERVATION_NOT_CAUSE)).toEqual([]);
  });
});
