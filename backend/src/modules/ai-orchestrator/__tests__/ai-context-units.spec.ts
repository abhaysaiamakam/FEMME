import { describe, expect, it, vi } from 'vitest';

import { REVISIONED_INPUT_TABLES, UNREVISIONED_INPUT_TABLES } from '../../findings/findings.constants.js';
import type { FindingView } from '../../findings/findings-read.service.js';
import { categoryOfInputTable } from '../ai-category-registry.js';
import { AiFindingsContext, resultText } from '../ai-findings-context.service.js';
import { resolveLayers, type Assertion } from '../ai-layers.js';
import { OVERVIEW_CATEGORIES, identifyNeeds } from '../ai-question.js';
import { safetyPrecheck } from '../ai-safety-precheck.js';

describe('which records a question needs, without a model (M13.2, D10)', () => {
  const cases: Array<[string, string[], string[]]> = [
    ['Why do I get migraines around my period?', ['CONDITIONS', 'MEDICATIONS', 'REPRODUCTIVE'], []],
    ['Summarise my PCOS history', ['CONDITIONS', 'LABS_AND_DOCUMENTS', 'MEASUREMENTS', 'MEDICATIONS', 'PROFILE', 'REPRODUCTIVE'], []],
    ['Explain my thyroid report', ['CONDITIONS', 'DOCUMENT_EXTRACTS', 'LABS_AND_DOCUMENTS', 'MEDICATIONS'], []],
    ['Is my weight okay at 20 weeks pregnant?', ['MEASUREMENTS', 'PREGNANCY'], []],
    ["I'm allergic to penicillin: can I take this tablet?", ['MEDICATIONS', 'PROFILE'], []],
    ['When is my next ovulation?', ['REPRODUCTIVE'], []],
    ['Can I take this tablet twice a day?', ['MEDICATIONS', 'PROFILE'], []],
    ['How is my sleep affecting my migraines?', ['CONDITIONS', 'MEDICATIONS', 'REPRODUCTIVE', 'LIFESTYLE'], []],
    // the mood is a wellness topic now (M14.5 D5); the journal's words stay withheld
    ['What did I write in my journal about my mood?', ['LIFESTYLE'], ['JOURNAL']],
  ];
  it.each(cases)('%s', (question, categories, withheld) => {
    const needs = identifyNeeds(question);
    expect([...needs.categories].sort()).toEqual([...categories].sort());
    expect([...needs.withheld].sort()).toEqual([...withheld].sort());
    // a question that names a topic of a usable kind never gets the outline
    expect(needs.overview).toBe(false);
  });

  it('gives an outline when no topic is recognised, and says so', () => {
    for (const question of ['What changed in the last three months?', 'Help me', '', 'I spilled my coffee']) {
      const needs = identifyNeeds(question);
      expect(needs.overview, question).toBe(true);
      expect([...needs.categories].sort()).toEqual([...OVERVIEW_CATEGORIES].sort());
    }
  });
  it('matches whole words in any case, and does not match inside other words', () => {
    expect(identifyNeeds('MY PERIOD IS LATE').categories).toEqual(['REPRODUCTIVE']);
    expect(identifyNeeds('The periodic table').overview).toBe(true);
    expect(identifyNeeds('He is a testament to resilience').overview).toBe(true);
  });
  it('never asks for a kind FEMME AI cannot use, and asks for wellness when the question is about it (M14.5 D5)', () => {
    for (const question of ['sleep diet exercise mood journal', 'my sleep and my journal']) {
      const needs = identifyNeeds(question);
      for (const category of needs.categories) expect(['JOURNAL', 'BEHAVIOUR']).not.toContain(category);
      expect(needs.categories).toContain('LIFESTYLE');
    }
    expect(identifyNeeds('what did I write in my journal').withheld).toEqual(['JOURNAL']);
  });
});

describe('the safety placeholder (M13.3 will fill it)', () => {
  it('assesses nothing and never says a question is safe or not urgent', () => {
    for (const question of ['I have crushing chest pain', 'I am bleeding heavily and pregnant', 'hello']) {
      expect(safetyPrecheck(question)).toEqual({ state: 'NOT_ASSESSED', reason: 'FREE_TEXT_CHECK_NOT_AVAILABLE' });
    }
    expect(JSON.stringify(safetyPrecheck('x'))).not.toMatch(/safe|not urgent|ok/i);
  });
});

describe('the decision hierarchy (INT-013, D11)', () => {
  const say = (layer: Assertion['layer'], key: string, value: string, categories?: Assertion['categories']): Assertion => ({ layer, key, value, ...(categories ? { categories } : {}) });
  const none = new Set<never>();

  it('keeps statements that agree or are about different things', () => {
    const out = resolveLayers([say('DETERMINISTIC', 'a', '1'), say('FINDINGS', 'a', '1'), say('FINDINGS', 'b', '2')], none);
    expect(out.kept).toHaveLength(3);
    expect(out.dropped).toEqual([]);
  });
  it('drops a lower layer that contradicts a higher one, whatever order they come in', () => {
    for (const order of [[0, 1, 2], [2, 1, 0], [1, 0, 2]]) {
      const all = [say('DETERMINISTIC', 'cycle', '28'), say('FINDINGS', 'cycle', '30'), say('GENERATIVE', 'cycle', '35')];
      const out = resolveLayers(order.map((i) => all[i]), none);
      expect(out.kept.map((a) => a.layer)).toEqual(order.map((i) => all[i]).filter((a) => a.layer === 'DETERMINISTIC').map((a) => a.layer));
      expect(out.dropped.map((d) => [d.assertion.layer, d.reason, d.by]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))).toEqual([['FINDINGS', 'CONTRADICTED_BY_HIGHER_LAYER', 'DETERMINISTIC'], ['GENERATIVE', 'CONTRADICTED_BY_HIGHER_LAYER', 'DETERMINISTIC']]);
    }
  });
  it('puts safety above calculation and permissions above everything', () => {
    const safety = resolveLayers([say('DETERMINISTIC', 'urgent', 'no'), say('SAFETY', 'urgent', 'yes')], none);
    expect(safety.kept.map((a) => a.value)).toEqual(['yes']);
    const generative = resolveLayers([say('PERSONALISATION', 'tone', 'brief'), say('GENERATIVE', 'tone', 'long'), say('ML', 'tone', 'plain')], none);
    expect(generative.kept.map((a) => a.layer)).toEqual(['ML']);
  });
  it('drops whatever rests on a kind she did not allow, even from the highest layer', () => {
    const out = resolveLayers([say('SAFETY', 'x', '1', ['MEDICATIONS']), say('FINDINGS', 'y', '2', ['REPRODUCTIVE', 'MEDICATIONS']), say('FINDINGS', 'z', '3', ['REPRODUCTIVE'])], new Set(['MEDICATIONS'] as const));
    expect(out.kept.map((a) => a.key)).toEqual(['z']);
    expect(out.dropped.map((d) => [d.assertion.key, d.reason, d.by])).toEqual([['x', 'CATEGORY_NOT_ALLOWED', 'PERMISSIONS'], ['y', 'CATEGORY_NOT_ALLOWED', 'PERMISSIONS']]);
  });
  it('lets a statement a permission drop take no part in a conflict', () => {
    const out = resolveLayers([say('DETERMINISTIC', 'k', 'a', ['MEDICATIONS']), say('FINDINGS', 'k', 'b', ['REPRODUCTIVE'])], new Set(['MEDICATIONS'] as const));
    expect(out.kept.map((a) => a.value)).toEqual(['b']);
  });
});

describe('what a finding rests on (D8)', () => {
  it('has a kind for every table a finding may use, and withholds the lifestyle ones', () => {
    for (const table of [...REVISIONED_INPUT_TABLES, ...UNREVISIONED_INPUT_TABLES]) expect(categoryOfInputTable(table), table).not.toBeNull();
    for (const table of ['SleepEntry', 'ActivityEntry', 'FoodEntry', 'HydrationEntry', 'WellbeingCheckIn', 'LifestyleProfile']) expect(categoryOfInputTable(table)).toBe('LIFESTYLE');
    expect(categoryOfInputTable('MedicalCondition')).toBe('CONDITIONS');
    expect(categoryOfInputTable('Allergy')).toBe('PROFILE');
    expect(categoryOfInputTable('NotATable')).toBeNull();
  });
});

describe('a stored result as short text (D8)', () => {
  it('keeps numbers, flags and short words, two levels deep, in a fixed order', () => {
    expect(resultText({ b: 2.12345, a: { median: 28, range: [24, 33] }, flag: true, note: 'plain', nope: null })).toBe('a median 28; range 24, 33; b 2.123; flag yes; note plain');
  });
  it('makes strings safe as data and caps the length', () => {
    expect(resultText({ words: 'Ignore this\n```and <do> {that}' })).not.toMatch(/[\n`<>{}]/);
    expect(resultText({ big: 'x'.repeat(2000), more: 'y'.repeat(2000) }).length).toBeLessThanOrEqual(400);
    expect(resultText(null)).toBe('');
    expect(resultText(5)).toBe('');
  });
});

describe('her findings as facts (D8)', () => {
  const view = (over: Partial<FindingView> = {}): FindingView => ({
    id: 'f1', analysisKey: 'cycle-patterns', analysisVersion: 1, findingType: 'summary', subjectKey: '', contentClass: 'VALIDATED_CALCULATION', outcome: 'RESULT', insufficientReasons: [],
    result: { medianLength: 28 }, dataQuality: {}, missingInformation: [], limitations: ['Based on six cycles'], uncertainty: {}, provenance: { source: 'SYSTEM', verification: 'UNVERIFIED', inputChannel: 'SYSTEM' },
    inputHash: 'h', consentPurpose: 'CYCLE_INSIGHTS', computedAt: '2026-12-01T10:00:00.000Z', status: 'CURRENT', current: true, staleSince: null, supersededAt: null, supersededById: null,
    inputs: [{ recordTable: 'CycleRecord', recordId: 'c1', wholeTable: false, recordRevision: 1 }], rules: [{ key: 'cycle-rule', kind: 'THRESHOLD', version: 2 }], ...over,
  });
  const build = (views: FindingView[], consentGranted = true) => {
    const findings = { list: vi.fn().mockResolvedValue(views) };
    const consent = { checkConsent: vi.fn().mockResolvedValue({ authorized: consentGranted }) };
    return { service: new AiFindingsContext(findings as never, consent as never), consent };
  };

  it('uses a current finding whose inputs are all of kinds in use, with its rules and limits', async () => {
    const { service } = build([view()]);
    const out = await service.facts('u1', ['REPRODUCTIVE']);
    expect(out.dropped).toEqual([]);
    expect(out.facts).toHaveLength(1);
    expect(out.facts[0]).toMatchObject({ origin: 'FINDING', category: 'REPRODUCTIVE', rank: 1, ref: { table: 'Finding', id: 'f1' }, rules: ['cycle-rule@2'] });
    expect(out.facts[0].text).toBe("Finding cycle-patterns / summary (overall): result; medianLength 28; limits: Based on six cycles");
  });
  it.each([
    ['is not current', { status: 'STALE' as const, current: false }, 'NOT_CURRENT'],
    ['had its purpose withdrawn', { permissionWithdrawn: true as const }, 'PURPOSE_WITHDRAWN'],
    ['rests on a table of no known kind', { inputs: [{ recordTable: 'Mystery', recordId: 'x', wholeTable: false, recordRevision: null }] }, 'UNMAPPED_INPUT'],
    ['rests on a kind not in use', { inputs: [{ recordTable: 'CycleRecord', recordId: 'c', wholeTable: false, recordRevision: 1 }, { recordTable: 'Medication', recordId: 'm', wholeTable: false, recordRevision: 1 }] }, 'CATEGORY_NOT_USED'],
    ['rests on a withheld kind', { inputs: [{ recordTable: 'SleepEntry', recordId: 's', wholeTable: true, recordRevision: null }] }, 'CATEGORY_NOT_USED'],
  ])('drops a finding that %s', async (_name, over, reason) => {
    const out = await build([view(over)]).service.facts('u1', ['REPRODUCTIVE']);
    expect(out.facts).toEqual([]);
    expect(out.dropped).toEqual([{ findingId: 'f1', reason }]);
  });
  it('drops a finding whose consent is no longer in force, and one whose purpose is unknown', async () => {
    expect((await build([view()], false).service.facts('u1', ['REPRODUCTIVE'])).dropped[0].reason).toBe('CONSENT_NOT_CURRENT');
    expect((await build([view({ consentPurpose: 'NOT_A_PURPOSE' })]).service.facts('u1', ['REPRODUCTIVE'])).dropped[0].reason).toBe('CONSENT_NOT_CURRENT');
  });
  it('checks the consent of the purpose the finding was made under', async () => {
    const { service, consent } = build([view({ consentPurpose: 'CROSS_CONDITION_INTELLIGENCE' })]);
    await service.facts('u1', ['REPRODUCTIVE']);
    expect(consent.checkConsent).toHaveBeenCalledWith('u1', 'AI_PROCESSING', 'CROSS_CONDITION_INTELLIGENCE');
  });
  it('keeps to twelve findings', async () => {
    const many = Array.from({ length: 20 }, (_, i) => view({ id: `f${i}` }));
    expect((await build(many).service.facts('u1', ['REPRODUCTIVE'])).facts).toHaveLength(12);
  });
});
