import { describe, expect, it, vi } from 'vitest';

import type { AiCategory } from '../../../generated/prisma/client.js';
import type { CxiDataset, DomainReport, Observation } from '../../cross-condition/dataset.types.js';
import { AI_CONTRIBUTORS, applies, type AiContextContributor, type ContributorInput } from '../ai-contributor.js';
import { CyclePositionContributor, MemoryContributor, PregnancyDatingContributor, SeriesContributor } from '../ai-contributors.js';
import { coverageLimits, coverageOf } from '../ai-coverage.js';
import { arrange, factOf, linkFacts, type AiFact, MAX_ASKED_FOR, MAX_FACT_CHARACTERS } from '../ai-facts.js';
import { INTENT_PROFILES, MAX_WINDOW_DAYS, identifyNeeds, subjectsOf, timeScopeOf, type Intent } from '../ai-question.js';

describe('what a question is asking for (M13.2 strengthening)', () => {
  const cases: Array<[string, Intent]> = [
    ['What should I discuss with my gynaecologist?', 'PREPARE_VISIT'],
    ['Help me prepare for my doctor appointment', 'PREPARE_VISIT'],
    ['Why do I get migraines around my period?', 'FIND_PATTERN'],
    ['Is there a pattern in my headaches?', 'FIND_PATTERN'],
    ['What changes have I recorded over the last three months?', 'COMPARE_OVER_TIME'],
    ['Compare my cycles since 2025', 'COMPARE_OVER_TIME'],
    ['Explain my thyroid report', 'EXPLAIN_RECORD'],
    ['What does this value mean?', 'EXPLAIN_RECORD'],
    ['Summarise my PCOS history', 'SUMMARISE_HISTORY'],
    ['Tell me about my medicines', 'SUMMARISE_HISTORY'],
    ['Hello', 'GENERAL'],
  ];
  it.each(cases)('%s is %s', (question, intent) => {
    expect(identifyNeeds(question).intent).toBe(intent);
  });
  it('shapes retrieval by the intent: a longer window, and what the intent adds', () => {
    expect(INTENT_PROFILES.GENERAL.windowDays).toBe(180);
    for (const intent of ['EXPLAIN_RECORD', 'SUMMARISE_HISTORY', 'COMPARE_OVER_TIME', 'FIND_PATTERN', 'PREPARE_VISIT'] as const) expect(INTENT_PROFILES[intent].windowDays).toBeGreaterThan(180);
    expect(identifyNeeds('What should I discuss with my gynaecologist?').categories.sort()).toEqual(['CONDITIONS', 'DOCUMENT_EXTRACTS', 'LABS_AND_DOCUMENTS', 'MEDICATIONS', 'PREGNANCY', 'PROFILE', 'REPRODUCTIVE'].sort());
    expect(identifyNeeds('Explain my result').categories).toContain('LABS_AND_DOCUMENTS');
  });
});

describe('the period a question names (D4, within a hard cap)', () => {
  it.each([
    ['over the last 3 months', { days: 90 }],
    ['in the past two weeks', { days: 14 }],
    ['last year', { days: 365 }],
    ['the last week', { days: 7 }],
    ['over the last few months', { days: 90 }],
    ['this year', { days: 365 }],
    ['over the last 10 years', { days: MAX_WINDOW_DAYS }],
    ['since 2024', { sinceYear: 2024 }],
    ['since the start of 2023', { sinceYear: 2023 }],
  ])('%s', (question, scope) => {
    expect(timeScopeOf(question)).toEqual(scope);
  });
  it('names none when the question names none', () => {
    for (const question of ['', 'How am I?', 'my last period', 'since I was a child']) expect(timeScopeOf(question)).toBeNull();
  });
});

describe('her own condition and medicine names (D10)', () => {
  const names = { conditions: ['Hypothyroidism', 'PCOS', 'Migraine with aura', 'Gout'], medications: ['Metformin', 'Levothyroxine', 'Zorbex'] };
  it('finds the ones the question names, whole words, any case', () => {
    expect(subjectsOf('Is my METFORMIN ok with my hypothyroidism?', names)).toEqual([{ kind: 'condition', label: 'Hypothyroidism' }, { kind: 'medication', label: 'Metformin' }]);
    expect(subjectsOf('What about migraine with aura?', names)).toEqual([{ kind: 'condition', label: 'Migraine with aura' }]);
  });
  it('does not match inside another word, or a name that is too short', () => {
    expect(subjectsOf('Is metforminate a thing?', names)).toEqual([]);
    expect(subjectsOf('hi', { conditions: ['hi'], medications: [] })).toEqual([]);
  });
  it('brings what belongs with a named condition or medicine, and nothing for a name she does not have', () => {
    // names with no topic word of their own, so only the name can steer
    expect(identifyNeeds('How is my gout?', names).categories.sort()).toEqual(['CONDITIONS', 'LABS_AND_DOCUMENTS', 'MEDICATIONS']);
    expect(identifyNeeds('How am I getting on with Zorbex?', names).categories.sort()).toEqual(['CONDITIONS', 'MEDICATIONS', 'PROFILE']);
    expect(identifyNeeds('How is my eczema?', names).overview).toBe(true);
  });
  it('is not fooled by regular-expression characters in a name', () => {
    expect(subjectsOf('my (odd)+ name', { conditions: ['(odd)+ name'], medications: [] })).toHaveLength(1);
    expect(subjectsOf('anything', { conditions: ['.*'], medications: ['a+b'] })).toEqual([]);
  });
});

const fact = (id: string, over: Partial<Omit<AiFact, 'token'>> = {}): Omit<AiFact, 'token'> => ({
  category: 'MEDICATIONS', origin: 'RECORD', domain: 'medications', kind: 'medication', text: `Medication: '${id}'`, when: '2026-12-01', ref: { table: 'Medication', id, revision: 1 }, subject: id,
  provenance: { source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' }, flags: [], ...over,
});

describe('facts linked to one another, and the one she named first (strengthening)', () => {
  it('puts a fact about a record she named with what describes her', () => {
    const { facts } = arrange([fact('older', { when: '2025-01-01', subject: 'Zzzzz' }), fact('recent', { when: '2026-12-10', subject: 'Other' }), fact('named', { when: '2024-01-01', subject: 'Metformin 500' })], ['metformin']);
    expect(facts[0].ref.id).toBe('named');
  });
  it('brings forward the newest records the question itself names, and only so many of them', () => {
    const old = fact('ache', { when: '2025-02-01', subject: 'Headache' }), others = Array.from({ length: 70 }, (_, i) => fact(`o${i}`, { when: '2026-12-10', subject: 'Other' }));
    expect(arrange([...others, old]).facts.some((entry) => entry.ref.id === 'ache')).toBe(false);
    expect(arrange([...others, old], [], ['migraine', 'headache']).facts[0].ref.id).toBe('ache');
    const aches = Array.from({ length: 40 }, (_, i) => fact(`h${i}`, { when: `2026-11-${String((i % 28) + 1).padStart(2, '0')}`, subject: 'Headache' }));
    expect(arrange([...others, ...aches], [], ['headache']).facts.filter((entry) => entry.subject === 'Headache')).toHaveLength(MAX_ASKED_FOR);
  });
  it('keeps room for the records she asked about when long notes would fill it, without changing the order', () => {
    const notes = Array.from({ length: 30 }, (_, i) => fact(`n${i}`, { when: null, text: 'x'.repeat(MAX_FACT_CHARACTERS / 20), subject: 'Note' })), pain = fact('pain', { when: '2026-12-03', subject: 'Pelvic pain' });
    expect(arrange([...notes, pain]).facts.some((entry) => entry.ref.id === 'pain')).toBe(false);
    const { facts } = arrange([...notes, pain], [], ['pelvic', 'pain']);
    expect(facts.at(-1)!.ref.id).toBe('pain');
    expect(facts.length).toBeGreaterThan(1);
  });
  it('counts, by kind, the facts that did not fit', () => {
    const many = Array.from({ length: 70 }, (_, i) => fact(`m${String(i).padStart(3, '0')}`, { category: i < 50 ? 'MEDICATIONS' : 'CONDITIONS' }));
    const out = arrange(many);
    expect(out.dropped).toBe(10);
    expect(Object.values(out.droppedByCategory).reduce((a, b) => a + b, 0)).toBe(10);
  });
  it('links a dose to its medicine, a symptom to its condition, by the tokens of this request, and never to something that is not there', () => {
    const { facts } = arrange([
      fact('med1', { rank: 0, when: null }),
      fact('cond1', { category: 'CONDITIONS', domain: 'conditions', rank: 0, when: null, ref: { table: 'MedicalCondition', id: 'cond1', revision: 1 } }),
      fact('dose1', { domain: 'medication-doses', links: { medicationId: 'med1', scheduleId: 'schedule-not-here' }, ref: { table: 'MedicationDoseLog', id: 'dose1', revision: 1 } }),
      fact('sym1', { category: 'CONDITIONS', domain: 'symptoms', links: { conditionId: 'cond1', medicationId: 'gone' }, ref: { table: 'SymptomEntry', id: 'sym1', revision: 1 } }),
    ]);
    const linked = linkFacts(facts);
    const byId = Object.fromEntries(linked.map((item) => [item.ref.id, item]));
    expect(byId.dose1.linkedTo).toEqual([byId.med1.token]);
    expect(byId.dose1.text).toContain(`[linked to medication ${byId.med1.token}]`);
    expect(byId.sym1.text).toContain(`[linked to condition ${byId.cond1.token}]`);
    expect(byId.sym1.text).not.toContain('gone');
    expect(byId.med1.linkedTo).toBeUndefined();
    expect(byId.med1.text).toBe("Medication: 'med1'");
  });
  it('links a dose to its medicine, never to a summary that carries the same id', () => {
    const { facts } = arrange([
      fact('med1', { when: null, text: "Medication: 'med1'" }),
      { ...fact('med1', { when: null, text: 'Medications 2' }), origin: 'DERIVED' as const, domain: 'journey-timeline' },
      fact('dose1', { when: '2026-12-01', links: { medicationId: 'med1' } }),
    ]);
    for (const order of [facts, [...facts].reverse()]) {
      const linked = linkFacts(order), medicine = linked.find((item) => item.ref.id === 'med1' && item.origin === 'RECORD')!;
      expect(linked.find((item) => item.ref.id === 'dose1')!.linkedTo).toEqual([medicine.token]);
    }
  });
});

describe('what was there and what was not (coverage)', () => {
  const report = (domain: string, over: Partial<DomainReport> = {}): DomainReport => ({ domain, table: 'T', scopes: [], status: 'READ', reason: null, read: 0, kept: 0, excluded: {}, ...over });
  const wide = (placement: Record<string, { last: string | null }>) => ({ quality: { placement } }) as unknown as CxiDataset;
  const catalogueOf = (coverage: ReturnType<typeof coverageOf>, category: AiCategory) => coverage.find((entry) => entry.category === category)!;

  it('tells a kind that was read and found empty from one that was not read, and one that is withheld', () => {
    const coverage = coverageOf({
      leftOut: [{ category: 'MEASUREMENTS', reason: 'NOT_ALLOWED_BY_HER' }, { category: 'REPRODUCTIVE', reason: 'TIME_BUDGET' }],
      reports: [report('medications', { read: 0, kept: 0 }), report('conditions', { read: 3, kept: 2, excluded: { UNCONFIRMED_EXTRACTION: 1 } })],
      wide: wide({ conditions: { last: '2026-11-02' } }),
      facts: [{ category: 'CONDITIONS', origin: 'RECORD', flags: ['COARSE_DATE', 'OPEN_ENDED', 'UNMAPPED_TERM'] }],
      droppedByCategory: { CONDITIONS: 4 },
    });
    expect(catalogueOf(coverage, 'MEDICATIONS')).toMatchObject({ state: 'READ_EMPTY', records: 0 });
    expect(catalogueOf(coverage, 'CONDITIONS')).toMatchObject({ state: 'READ', records: 2, lastRecordedOn: '2026-11-02', awaitingConfirmation: 1, droppedFacts: 4, excluded: { UNCONFIRMED_EXTRACTION: 1 }, qualityFlags: { COARSE_DATE: 1, UNMAPPED_TERM: 1 } });
    expect(catalogueOf(coverage, 'MEASUREMENTS')).toMatchObject({ state: 'NOT_READ', reason: 'NOT_ALLOWED_BY_HER' });
    expect(catalogueOf(coverage, 'REPRODUCTIVE')).toMatchObject({ state: 'NOT_READ', reason: 'TIME_BUDGET' });
    for (const category of ['JOURNAL'] as const) expect(catalogueOf(coverage, category)).toMatchObject({ state: 'WITHHELD', reason: 'NOT_AVAILABLE' });
    // wellness is available since M14.5: with nothing read for it, it is a kind that was read and found empty, not a withheld one
    expect(catalogueOf(coverage, 'LIFESTYLE')).toMatchObject({ state: 'READ_EMPTY' });
  });
  it('writes, for the kinds the question needs, what is empty, late, unfinished, waiting or left out', () => {
    const coverage = coverageOf({
      leftOut: [{ category: 'LABS_AND_DOCUMENTS', reason: 'READ_FAILED' }],
      reports: [report('medications'), report('cycles', { read: 4, kept: 4 }), report('conditions', { read: 2, kept: 1, excluded: { UNCONFIRMED_EXTRACTION: 2 } })],
      wide: wide({ cycles: { last: '2026-06-01' } }),
      facts: [],
      droppedByCategory: { CONDITIONS: 3 },
    });
    const lines = coverageLimits(coverage, ['MEDICATIONS', 'REPRODUCTIVE', 'LABS_AND_DOCUMENTS', 'CONDITIONS'], '2026-12-18');
    expect(lines).toEqual(expect.arrayContaining([
      'No medications are recorded.',
      'The latest record of cycle and reproductive records is from 2026-06-01, 200 days ago.',
      'laboratory results could not be read in time and are not included.',
      '2 results read from a document are waiting for her confirmation and are not used.',
      '3 records of conditions and symptoms did not fit and were left out.',
    ]));
  });
  it('says nothing about a kind the question does not need', () => {
    const coverage = coverageOf({ leftOut: [], reports: [report('medications')], wide: null, facts: [], droppedByCategory: {} });
    expect(coverageLimits(coverage, ['CONDITIONS'], '2026-12-18').join(' ')).not.toContain('medications');
  });
});

describe('the contributor contract (every future module joins this way)', () => {
  const empty: Omit<ContributorInput, 'raw'> = { userId: 'u1', question: 'q', needs: identifyNeeds('q'), wide: null, findings: { facts: [], dropped: [], estimates: [] }, experience: { version: 'v', language: 'en', timeZone: 'UTC', interactionMode: null, explanationDetail: null, modules: [], journeys: [], stage: 'UNSET', chosen: {}, entries: [], selection: { anchor: null, journeys: [], modules: [], interestedJourneys: [] } } };
  const raw = (used: AiCategory[], facts: Array<Omit<AiFact, 'token'>> = []): ContributorInput['raw'] => ({ rows: new Map(), today: '2026-12-18', facts, used, leftOut: [], window: { from: '2026-06-01', to: '2026-12-18' }, reports: [], timeMs: 0 });
  const memory = (inUse: boolean) => new MemoryContributor({ list: vi.fn().mockResolvedValue({ inUse, data: [{ id: 'm1', kind: 'PREFERENCE', text: 'Keep it short', createdAt: new Date(), updatedAt: new Date() }] }) } as never);
  const pregnancies = new PregnancyDatingContributor({ summary: vi.fn() } as never);
  const all: AiContextContributor[] = [memory(true), pregnancies, new SeriesContributor(), new CyclePositionContributor()];

  it('has unique ids, a declared origin, and kinds that FEMME AI can use', () => {
    expect(new Set(all.map((c) => c.id)).size).toBe(all.length);
    for (const contributor of all) {
      expect(['MEMORY', 'DERIVED', 'SERIES']).toContain(contributor.origin);
      for (const category of contributor.categories ?? []) expect(['REPRODUCTIVE', 'CONDITIONS', 'MEDICATIONS', 'LABS_AND_DOCUMENTS', 'MEASUREMENTS', 'PROFILE', 'PREGNANCY']).toContain(category);
    }
  });
  it('is called only when a kind it depends on is in use', () => {
    expect(applies(pregnancies, ['CONDITIONS'])).toBe(false);
    expect(applies(pregnancies, ['PREGNANCY'])).toBe(true);
    expect(applies(new SeriesContributor(), ['PROFILE'])).toBe(false);
    expect(applies(new SeriesContributor(), ['MEASUREMENTS'])).toBe(true);
    expect(applies(memory(true), [])).toBe(true);
  });
  it('returns nothing from a kind that is not in use, whatever it is handed', async () => {
    const full = { ...empty, raw: raw([]) };
    expect(await new SeriesContributor().contribute(full)).toEqual({ facts: [] });
    expect(await new CyclePositionContributor().contribute({ ...full, wide: { observations: [], spans: [], quality: { placement: {} } } as unknown as CxiDataset })).toEqual({ facts: [] });
    expect(await pregnancies.contribute(full)).toEqual({ facts: [] });
  });
  it('gives memory only while it is in use, as facts of its own kind with a reference and no kind of record', async () => {
    expect((await memory(false).contribute({ ...empty, raw: raw([]) })).facts).toEqual([]);
    const { facts } = await memory(true).contribute({ ...empty, raw: raw([]) });
    expect(facts).toHaveLength(1);
    expect(facts[0]).toMatchObject({ origin: 'MEMORY', category: null, ref: { table: 'AiMemoryItem', id: 'm1' } });
  });
  it('registers its contributors under one name', () => {
    expect(typeof AI_CONTRIBUTORS).toBe('symbol');
  });
});

describe('a record as a fact carries its name and links without showing them', () => {
  it('keeps the subject and the identifiers of the records it belongs to, but not in its text', () => {
    const observation: Observation = {
      domain: 'medication-doses', kind: 'medication-dose', label: 'Dose', code: null, quantity: null, category: 'TAKEN', qualifiers: {}, links: { medicationId: 'med-secret-id', scheduleId: null as never }, time: { precision: 'DAY', day: '2026-12-01' },
      source: { table: 'MedicationDoseLog', id: 'd1', revision: 1 }, provenance: { source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' }, flags: [],
    };
    const made = factOf('MEDICATIONS', observation);
    expect(made.subject).toBe('Dose');
    expect(made.links).toEqual({ medicationId: 'med-secret-id' });
    expect(made.text).not.toContain('med-secret-id');
  });
});

import { AiContextController } from '../ai-context.controller.js';

describe('what the preview route says to the browser', () => {
  it('is never cached, and answers 200 as a read', () => {
    const handler = Object.getOwnPropertyDescriptor(AiContextController.prototype, 'preview')!.value as () => void;
    expect(Reflect.getMetadata('__headers__', handler)).toContainEqual({ name: 'Cache-Control', value: 'private, no-store' });
    expect(Reflect.getMetadata('__httpCode__', handler)).toBe(200);
  });
});
