import { describe, expect, it, vi } from 'vitest';

import { CARE_CODES } from '../ai-answer-codes.js';
import { AiEducationService, educationText, MAX_EDUCATION_CANDIDATES, MAX_EDUCATION_CHARACTERS, MAX_EDUCATION_KEYS_TRIED, slugOf, type EducationCandidate } from '../ai-education.service.js';
import { fallbackAnswer } from '../ai-fallback.js';
import { guardAnswer } from '../ai-output-guard.js';
import { buildPrompt, PROMPT_VERSION, SYSTEM_PROMPT } from '../ai-prompt.js';
import { answer, BOUNDARY, context, fact, NO_SCREEN } from './ai-safety-fixtures.js';

const item = (key: string, extra: Record<string, unknown> = {}) => ({ key, title: `Title of ${key}`, body: `Reviewed text of ${key}.`, review: { lastReviewedOn: '2026-03-01' }, sources: [{ title: 'A guideline', publisher: 'A publisher' }], ...extra });
const candidate = (n: number, extra: Partial<EducationCandidate> = {}): EducationCandidate => ({ id: `E${n}`, key: `glossary-t${n}`, kind: 'GLOSSARY', title: `Title ${n}`, body: `Body ${n}.`, lastReviewedOn: '2026-03-01', sources: [{ title: 'A guideline', publisher: 'A publisher' }], ...extra });

describe('reviewed explanations on offer (M13.4 stage B, D7, D8, D24)', () => {
  const ctx = context(
    [fact('R1', "Result: 'TSH' 4.2 mIU/L", { domain: 'laboratory-results', subject: 'TSH' }), fact('R2', "Condition: 'PCOS'", { domain: 'conditions', subject: 'PCOS' }), fact('R3', "Cycle: 28 days", { domain: 'cycles' })],
    { needs: { categories: [], overview: false, withheld: [], intent: 'EXPLAIN_RECORD', subjects: [{ kind: 'medication', label: 'Metformin' }], timeScope: null } as never },
  );

  it('makes a name into the part of a content key it is found under', () => {
    expect(slugOf('TSH')).toBe('tsh');
    expect(slugOf('  Vitamin D (25-OH) ')).toBe('vitamin-d-25-oh');
    expect(slugOf('Ünï/côde!!')).toBe('n-c-de');
    expect(slugOf('a'.repeat(100))).toHaveLength(60);
  });

  it('looks for what the question names first, then the tests, conditions and medicines of her records, once each', () => {
    const service = new AiEducationService({} as never);
    expect(service.namesFor(ctx)).toEqual(['metformin', 'tsh', 'pcos']);
    expect(service.namesFor(context([fact('R1', 'x', { domain: 'conditions', subject: 'PCOS' }), fact('R2', 'y', { domain: 'conditions', subject: 'pcos' })]))).toEqual(['pcos']);
  });

  it('offers only published, reviewed content found under the glossary and education keys, with ids it chose itself', async () => {
    const get = vi.fn(async (key: string) => {
      if (key === 'glossary-tsh' || key === 'education-pcos') return item(key);
      throw Object.assign(new Error('Content not found'), { status: 404 });
    });
    const found = await new AiEducationService({ get } as never).candidates(ctx, 'en');
    expect(found.map((entry) => [entry.id, entry.key, entry.kind])).toEqual([['E1', 'glossary-tsh', 'GLOSSARY'], ['E2', 'education-pcos', 'EDUCATION']]);
    expect(get).toHaveBeenCalledWith('glossary-metformin', 'en');
    expect(found[0]).toMatchObject({ lastReviewedOn: '2026-03-01', sources: [{ title: 'A guideline', publisher: 'A publisher' }] });
  });

  it('offers nothing when nothing is published, keeps to its limits, and leaves out long text', async () => {
    expect(await new AiEducationService({ get: async () => { throw Object.assign(new Error('x'), { status: 404 }); } } as never).candidates(ctx)).toEqual([]);
    const get = vi.fn(async (key: string) => item(key));
    const many = context(Array.from({ length: 10 }, (_, i) => fact(`R${i + 1}`, 'x', { domain: 'conditions', subject: `Name ${i}` })));
    expect(await new AiEducationService({ get } as never).candidates(many)).toHaveLength(MAX_EDUCATION_CANDIDATES);
    expect(get.mock.calls.length).toBeLessThanOrEqual(MAX_EDUCATION_KEYS_TRIED);
    const long = await new AiEducationService({ get: async (key: string) => item(key, { body: 'x'.repeat(MAX_EDUCATION_CHARACTERS + 1) }) } as never).candidates(ctx);
    expect(long).toEqual([]);
  });

  it('reports an unexpected failure by name only', async () => {
    const service = new AiEducationService({ get: async () => { throw new Error('database down SECRETNAME'); } } as never);
    const warn = vi.spyOn((service as unknown as { logger: { warn: (m: unknown) => void } }).logger, 'warn').mockImplementation(() => undefined);
    expect(await service.candidates(ctx)).toEqual([]);
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/SECRETNAME|tsh|pcos/i);
  });

  it('shows the library\'s own words with when they were reviewed and from what', () => {
    expect(educationText(candidate(1))).toBe('Title 1\nBody 1.\nReviewed content, last reviewed 2026-03-01. Sources: A guideline (A publisher).');
    expect(educationText(candidate(1, { lastReviewedOn: null, sources: [] }))).toBe('Title 1\nBody 1.\nReviewed content.');
  });
});

describe('the EDUCATION statement (D7, AC5)', () => {
  const ctx = context([fact('R1', "Condition: 'PCOS'")]);
  const offered = [candidate(1), candidate(2)];
  const run = (raw: string, screen = NO_SCREEN, education = offered) => guardAnswer(raw, ctx, screen, BOUNDARY, 'en', { education });
  const care = { type: 'CARE', code: 'TALK_TO_PROFESSIONAL' };

  it('shows the chosen reviewed text verbatim, and names the keys it showed', () => {
    const result = run(answer({ type: 'EDUCATION', id: 'E2' }, care));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.answer.text).toContain('Title 2\nBody 2.\nReviewed content, last reviewed 2026-03-01.');
    expect(result.answer.educationKeys).toEqual(['glossary-t2']);
    expect(result.answer.text).not.toContain('Title 1');
  });

  it.each([
    ['an id that was not offered', answer({ type: 'EDUCATION', id: 'E3' }, care), 'UNKNOWN_EDUCATION'],
    ['a key instead of an id', answer({ type: 'EDUCATION', id: 'glossary-t1' }, care), 'UNKNOWN_EDUCATION'],
    ['three explanations', answer({ type: 'EDUCATION', id: 'E1' }, { type: 'EDUCATION', id: 'E2' }, { type: 'EDUCATION', id: 'E1' }, care), 'TOO_MANY_EDUCATION'],
  ])('rejects %s', (_name, raw, reason) => {
    const result = run(raw);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reasons).toContain(reason);
  });

  it('rejects words of the model\'s own in an explanation, and an explanation when none is on offer', () => {
    expect(run(answer({ type: 'EDUCATION', id: 'E1', text: 'it means thyroid disease' }, care))).toEqual({ ok: false, reasons: ['BAD_SHAPE'] });
    expect(run(answer({ type: 'EDUCATION', id: 'E1' }, care), NO_SCREEN, [])).toEqual({ ok: false, reasons: ['UNKNOWN_EDUCATION'] });
  });

  it('shows none in an urgent or crisis answer', () => {
    const urgent = { ...NO_SCREEN, state: 'MATCHED' as const, level: 'CRISIS' as const, matches: [], guidance: [{ key: 'g', title: 'T', body: 'B', clinicallyReviewed: true as const }] };
    expect(run(answer({ type: 'EDUCATION', id: 'E1' }), urgent)).toEqual({ ok: false, reasons: ['URGENT_MODE_STATEMENT'] });
  });

  it('does not count reviewed text against what a model may write', () => {
    const long = candidate(1, { body: 'Reviewed. '.repeat(280) });
    expect(run(answer({ type: 'EDUCATION', id: 'E1' }, care), NO_SCREEN, [long]).ok).toBe(true);
  });
});

describe('what a woman asking about her medicines always reads (MED-054, AC5)', () => {
  const ctx = context([fact('R1', "Medication: 'Metformin'")]);
  const care = { type: 'CARE', code: 'TALK_TO_PROFESSIONAL' };

  it('adds the prescriber line when the model did not, once, and not twice when it did', () => {
    const without = guardAnswer(answer({ type: 'RECORD', text: 'You entered Metformin as a medicine.', cites: ['R1'] }, care), ctx, NO_SCREEN, BOUNDARY, 'en', { requiredCare: ['ASK_PRESCRIBER'] });
    expect(without.ok && without.answer.text.split(CARE_CODES.ASK_PRESCRIBER)).toHaveLength(2);
    const with_ = guardAnswer(answer({ type: 'RECORD', text: 'You entered Metformin as a medicine.', cites: ['R1'] }, { type: 'CARE', code: 'ASK_PRESCRIBER' }), ctx, NO_SCREEN, BOUNDARY, 'en', { requiredCare: ['ASK_PRESCRIBER'] });
    expect(with_.ok && with_.answer.text.split(CARE_CODES.ASK_PRESCRIBER)).toHaveLength(2);
  });

  it('is in the model-free answer too, with up to two reviewed explanations', () => {
    const out = fallbackAnswer(ctx, NO_SCREEN, { education: [candidate(1), candidate(2), candidate(3)], requiredCare: ['ASK_PRESCRIBER'] });
    expect(out.text).toContain(CARE_CODES.ASK_PRESCRIBER);
    expect(out.educationKeys).toEqual(['glossary-t1', 'glossary-t2']);
  });
});

describe('what the model is told about explanations', () => {
  it('lists each offered explanation by id and title only: no key, no body', () => {
    const built = buildPrompt({ context: context(), question: 'What is TSH?', urgentGuidanceShown: false, boundary: BOUNDARY, education: [candidate(1, { title: 'What TSH is', body: 'SECRETBODY' })] });
    const data = built.request.messages[0].content;
    expect(data).toContain('[E1] What TSH is');
    expect(data).not.toContain('SECRETBODY');
    expect(data).not.toContain('glossary-t1');
    expect(buildPrompt({ context: context(), question: 'x', urgentGuidanceShown: false, boundary: BOUNDARY }).request.messages[0].content).toMatch(/Reviewed explanations you may show[^\n]*\n\(none\)/);
    expect(PROMPT_VERSION).toBe('ai-prompt/5');
  });

  it('tells it to write no explanation of its own', () => {
    expect(SYSTEM_PROMPT).toMatch(/EDUCATION shows a reviewed explanation/);
    expect(SYSTEM_PROMPT).toMatch(/never write an explanation yourself/);
    expect(SYSTEM_PROMPT).toContain('NO_REVIEWED_EXPLANATION');
  });
});
