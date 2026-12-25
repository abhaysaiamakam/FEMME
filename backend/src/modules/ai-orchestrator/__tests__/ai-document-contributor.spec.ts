import { describe, expect, it, vi } from 'vitest';

import { applies } from '../ai-contributor.js';
import { DocumentObservationsContributor, MAX_COMPARISONS } from '../ai-document-contributor.js';
import { identifyNeeds } from '../ai-question.js';

const value = (name: string, v: string, unit: string | null, over: Record<string, unknown> = {}) => ({ name, value: v, unit, range: '0.4-4.0', flag: 'H', numeric: Number(v) || null, ...over });
const reading = (documents: unknown[], dropped = 0) => ({ read: vi.fn(async () => ({ documents, dropped })) });
const input = (wide: unknown = null) => ({ userId: 'u1', question: 'explain my report', needs: identifyNeeds('explain my report'), raw: { used: ['DOCUMENT_EXTRACTS'], facts: [] }, wide, findings: { facts: [], dropped: [], estimates: [] } }) as never;
const docs = (rows: Array<{ observationId: string; page: number; reviewStatus: string; value: ReturnType<typeof value> }>) => [{ id: 'd1', type: 'LAB_REPORT', when: '2026-11-20', values: rows }];

describe('the values read from her reports, as facts (M13.4 D15, D19, D22, AC13)', () => {
  it('is called only when she has allowed the kind', () => {
    const contributor = new DocumentObservationsContributor(reading([]) as never);
    expect(applies(contributor, ['LABS_AND_DOCUMENTS', 'CONDITIONS'])).toBe(false);
    expect(applies(contributor, ['DOCUMENT_EXTRACTS'])).toBe(true);
    expect(contributor.origin).toBe('DOCUMENT');
    expect(contributor.categories).toEqual(['DOCUMENT_EXTRACTS']);
  });

  it('labels a draft as read from a document and not confirmed, with the report\'s own flag, page and date', async () => {
    const out = await new DocumentObservationsContributor(reading(docs([{ observationId: 'o1', page: 2, reviewStatus: 'PENDING_REVIEW', value: value('TSH', '6.8', 'mIU/L') }])) as never).contribute(input());
    expect(out.facts).toHaveLength(1);
    expect(out.facts[0]).toMatchObject({
      category: 'DOCUMENT_EXTRACTS', origin: 'DOCUMENT', domain: 'document-observations', when: '2026-11-20', subject: 'TSH', ref: { table: 'DocumentObservation', id: 'o1' },
      provenance: { source: 'DOCUMENT_EXTRACTS'.replace('EXTRACTS', 'EXTRACTED'), verification: 'UNVERIFIED', inputChannel: 'DOCUMENT' },
    });
    expect(out.facts[0].text).toBe("Value read from a laboratory report dated 2026-11-20, page 2: 'TSH' 6.8 mIU/L (printed range 0.4-4.0); the report marked it H");
  });

  it('marks a value she has reviewed as confirmed, and one a clinician reviewed as confirmed by a clinician', async () => {
    const out = await new DocumentObservationsContributor(reading(docs([
      { observationId: 'o1', page: 1, reviewStatus: 'USER_CONFIRMED', value: value('TSH', '6.8', 'mIU/L') },
      { observationId: 'o2', page: 1, reviewStatus: 'CLINICIAN_CORRECTED', value: value('Ferritin', '12', 'ng/mL') },
    ])) as never).contribute(input());
    expect(out.facts.map((fact) => fact.provenance.verification)).toEqual(['USER_CONFIRMED', 'CLINICIAN_CONFIRMED']);
  });

  it('puts a draft beside the latest confirmed result of the same test only when the unit is exactly the same, and never combines them', async () => {
    const wide = { observations: [
      { domain: 'laboratory-results', label: 'TSH', quantity: { original: { value: '3.9', unit: 'mIU/L' } }, time: { precision: 'DAY', day: '2026-08-01' } },
      { domain: 'laboratory-results', label: 'tsh', quantity: { original: { value: '4.2', unit: 'mIU/L' } }, time: { precision: 'DAY', day: '2026-10-02' } },
      { domain: 'laboratory-results', label: 'Ferritin', quantity: { original: { value: '30', unit: 'µg/L' } }, time: { precision: 'DAY', day: '2026-10-02' } },
    ] };
    const out = await new DocumentObservationsContributor(reading(docs([
      { observationId: 'o1', page: 1, reviewStatus: 'PENDING_REVIEW', value: value('TSH', '6.8', 'mIU/L') },
      { observationId: 'o2', page: 1, reviewStatus: 'PENDING_REVIEW', value: value('Ferritin', '12', 'ng/mL') }, // a different unit: not compared
    ])) as never).contribute(input(wide));
    const comparisons = out.facts.filter((fact) => fact.domain === 'document-comparison');
    expect(comparisons).toHaveLength(1);
    expect(comparisons[0].text).toBe("Comparison for 'TSH': 6.8 mIU/L read from a report dated 2026-11-20, not confirmed; latest confirmed result 4.2 mIU/L on 2026-10-02. Shown side by side and never combined");
    expect(comparisons[0].text).not.toMatch(/rose|fell|increase|decrease|change|difference/i);
  });

  it('compares at most a few drafts, and none without a number', async () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ observationId: `o${i}`, page: 1, reviewStatus: 'PENDING_REVIEW', value: value(`Test ${String.fromCharCode(65 + i)}`, '5', 'mg/dL') }));
    const wide = { observations: many.map((row) => ({ domain: 'laboratory-results', label: row.value.name, quantity: { original: { value: '4', unit: 'mg/dL' } }, time: { precision: 'DAY', day: '2026-10-02' } })) };
    const out = await new DocumentObservationsContributor(reading(docs(many)) as never).contribute(input(wide));
    expect(out.facts.filter((fact) => fact.domain === 'document-comparison')).toHaveLength(MAX_COMPARISONS);
    const qualitative = await new DocumentObservationsContributor(reading(docs([{ observationId: 'q', page: 1, reviewStatus: 'PENDING_REVIEW', value: value('hCG', 'positive', 'mIU/mL', { numeric: null }) }])) as never).contribute(input({ observations: [{ domain: 'laboratory-results', label: 'hCG', quantity: { original: { value: '1', unit: 'mIU/mL' } }, time: { precision: 'DAY', day: '2026-10-02' } }] }));
    expect(qualitative.facts.filter((fact) => fact.domain === 'document-comparison')).toEqual([]);
  });

  it('says how many values were left out as unsafe, in numbers only', async () => {
    const out = await new DocumentObservationsContributor(reading([], 3) as never).contribute(input());
    expect(out).toEqual({ facts: [], limits: ['3 values read from your reports could not be read safely and are left out.'] });
    expect((await new DocumentObservationsContributor(reading([], 1) as never).contribute(input())).limits).toEqual(['1 value read from your reports could not be read safely and is left out.']);
  });

  it('gives a question about a report the document kind, and an unrelated question none', () => {
    for (const question of ['Explain my thyroid report', 'What did my blood test show?', 'What does my uploaded scan say?']) expect(identifyNeeds(question).categories, question).toContain('DOCUMENT_EXTRACTS');
    expect(identifyNeeds('What medicine do I take?').categories).not.toContain('DOCUMENT_EXTRACTS');
  });
});
