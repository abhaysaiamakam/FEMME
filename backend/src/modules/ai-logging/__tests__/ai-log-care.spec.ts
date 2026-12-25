import { describe, expect, it } from 'vitest';

import { readStatement, type ReaderContext } from '../ai-log-reader.js';

// Saturday 19 December 2026, 10:30 in Asia/Kolkata
const NOW = new Date('2026-12-19T05:00:00Z');
const CTX: ReaderContext = { now: NOW, zone: 'Asia/Kolkata', medications: [{ id: 'm1', name: 'Metformin 500 mg' }, { id: 'm2', name: 'Levothyroxine' }] };
const read = (text: string) => readStatement(text, CTX);

describe('care and history statements (M13.10 wave 3)', () => {
  it.each([
    ["I was diagnosed with PCOS in 2019", 'CONDITION', { name: 'PCOS', diagnosedOn: '2019' }],
    ["My doctor diagnosed me with hypothyroidism in March 2021", 'CONDITION', { name: 'hypothyroidism', diagnosedOn: '2021-03' }],
    ["I have been diagnosed with endometriosis", 'CONDITION', { name: 'endometriosis' }],
    ["I think I'm allergic to penicillin", 'ALLERGY', { substance: 'penicillin', assertion: 'SUSPECTED' }],
    ["I'm allergic to penicillin", 'ALLERGY', { substance: 'penicillin', category: 'DRUG' }],
    ["I am severely allergic to peanuts, I get hives", 'ALLERGY', { substance: 'peanuts', category: 'FOOD', severity: 'SEVERE', reaction: 'hives', assertion: 'REACTION_REPORTED' }],
    ["my mother has type 2 diabetes", 'FAMILY_HISTORY', { relative: 'MOTHER', conditionText: 'type 2 diabetes' }],
    ["my maternal grandmother had breast cancer at 52", 'FAMILY_HISTORY', { relative: 'MATERNAL_GRANDMOTHER', conditionText: 'breast cancer', onsetAgeYears: 52 }],
    ["My doctor prescribed me Letrozole", 'MEDICINE', { name: 'Letrozole' }],
    ["I'm using the mini pill", 'CONTRACEPTION', { method: 'PROGESTOGEN_ONLY_PILL', isCurrent: true }],
    ["I'm perimenopausal", 'LIFE_STAGE', { stage: 'PERIMENOPAUSE' }],
    ["My goal is to walk 8000 steps a day", 'HEALTH_GOAL', { customText: 'walk 8000 steps a day' }],
    ["I had a biopsy yesterday", 'HEALTH_EVENT', { eventType: 'PROCEDURE', day: '2026-12-18' }],
    ["I saw my gynaecologist today", 'HEALTH_EVENT', { eventType: 'APPOINTMENT', day: '2026-12-19' }],
    ["Metformin gave me nausea yesterday", 'MEDICATION_REACTION', { medicationId: 'm1', name: 'nausea', startedDay: '2026-12-18' }],
  ])('reads %s', (text, kind, fields) => {
    const draft = read(text);
    expect(draft?.kind).toBe(kind);
    expect(draft!.fields).toMatchObject(fields);
    for (const [name, words] of Object.entries(draft!.quotes)) expect(text.toLowerCase(), `${name}: ${words}`).toContain(String(words).toLowerCase());
  });

  it.each([
    'Do you think I might have PCOS?',
    "I'm not allergic to anything",
    'I will see my gynaecologist tomorrow',
    "I read that my mother's type 2 diabetes is common",
    'Am I diagnosed with anything?',
    "I'm not pregnant",
  ])('reads nothing from %s', (text) => {
    const draft = read(text);
    expect(draft === null || !['CONDITION', 'ALLERGY', 'FAMILY_HISTORY', 'MEDICINE', 'LIFE_STAGE', 'HEALTH_EVENT'].includes(draft.kind)).toBe(true);
  });
});
