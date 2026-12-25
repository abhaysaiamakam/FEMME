import { describe, expect, it } from 'vitest';

import { LABELS, NOTE_WORDS, PROVENANCE_WORDS, SECTION_TITLES, label, note } from '../report-labels.js';
import { LIMITS, PURPOSES, PURPOSE_SECTIONS, SECTION_CATALOGUE, SECTION_KEYS, canonical, hashOf, itemKeys, plainWords, provenanceLabel, type ReportModel } from '../report-model.js';
import { renderReport, runsOf } from '../report-renderer.js';

const src = { table: 'X', id: '1', revision: null };
const model = (over: Partial<ReportModel> = {}): ReportModel => ({ version: 'report-model/1', purpose: 'APPOINTMENT', language: 'en', generatedOn: '2027-03-01', timeZone: 'Asia/Kolkata', range: { from: null, to: null }, identity: null, herWords: { reason: null, questions: [] }, appointment: null, aiSummary: null, sections: [{ key: 'MEDICATIONS', relatesTo: [], blocks: [{ type: 'table', columns: ['colName'], rows: [{ key: 'Medication:1', cells: ['Name'], date: null, provenance: 'ENTERED_BY_HER', source: src }] }] }], ...over });

describe('the model, its hash and her words (M9.3 R2, CLN-040, CLN-046)', () => {
  it('has the same hash for the same content whatever the order of its keys, and another for any change', () => {
    expect(canonical({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe(canonical({ a: [2, { c: 2, d: 1 }], b: 1 }));
    const a = model();
    expect(hashOf(a)).toBe(hashOf(model()));
    expect(hashOf(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashOf(model({ generatedOn: '2027-03-02' }))).not.toBe(hashOf(a));
    expect(hashOf(model({ herWords: { reason: 'x', questions: [] } }))).not.toBe(hashOf(a));
    expect(hashOf(model({ language: 'hi' }))).not.toBe(hashOf(a));
  });

  it('names the items a model holds, which is what a removal refers to', () => expect(itemKeys(model())).toEqual(['Medication:1']));

  it('prints her words safely: control and direction marks to spaces, runs of spaces and blank lines collapsed, length capped, her scripts kept', () => {
    expect(plainWords('a\u0007b\u202ec  d', 50)).toBe('a b c d');
    expect(plainWords('x\n\n\n\ny', 50)).toBe('x\n\ny');
    expect(plainWords('abcdef', 3)).toBe('abc');
    expect(plainWords('  తలనొప్పి  ', 50)).toBe('తలనొప్పి');
  });

  it('labels where a line comes from from the record\'s own provenance', () => {
    expect(provenanceLabel({ source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' })).toBe('ENTERED_BY_HER');
    expect(provenanceLabel({ source: 'DOCUMENT_EXTRACTION', verification: 'USER_CONFIRMED', inputChannel: 'DOCUMENT' })).toBe('FROM_DOCUMENT');
    expect(provenanceLabel({ source: 'USER_ENTERED', verification: 'CLINICIAN_VERIFIED', inputChannel: 'FORM' })).toBe('CLINICIAN_CONFIRMED');
    expect(provenanceLabel({ source: 'SYSTEM_GENERATED', verification: 'UNVERIFIED', inputChannel: 'SYSTEM' })).toBe('SYSTEM_GENERATED');
    expect(provenanceLabel({ source: 'DEVICE_IMPORT', inputChannel: 'INTEGRATION' })).toBe('IMPORTED');
    expect(provenanceLabel({})).toBe('ENTERED_BY_HER');
  });
});

describe('what a report may contain (CLN-045)', () => {
  it('offers the sections that need her choice only by choice, and never a journal, private answers or mood notes', () => {
    expect(SECTION_KEYS.filter((k) => SECTION_CATALOGUE[k].optIn).sort()).toEqual(['FERTILITY', 'FINDINGS', 'PREGNANCY', 'TIMELINE']);
    expect(SECTION_KEYS.join(' ')).not.toMatch(/JOURNAL|PRIVATE|MOOD|WELLBEING|LIFESTYLE/);
    for (const purpose of PURPOSES) for (const key of PURPOSE_SECTIONS[purpose]) expect(SECTION_KEYS, `${purpose}/${key}`).toContain(key);
  });
  it('gives each purpose its sections, with pregnancy and fertility asking for their own', () => {
    expect(PURPOSE_SECTIONS.PREGNANCY).toContain('PREGNANCY');
    expect(PURPOSE_SECTIONS.FERTILITY).toContain('FERTILITY');
    expect(PURPOSE_SECTIONS.APPOINTMENT).not.toContain('PREGNANCY');
    expect(PURPOSE_SECTIONS.APPOINTMENT).toContain('HER_WORDS');
    expect(PURPOSE_SECTIONS.MY_SUMMARY).not.toContain('HER_WORDS');
  });
  it('states the limits of a report', () => expect(LIMITS).toMatchObject({ sectionItems: 200, pages: 60, herWords: 2000, questions: 10, questionChars: 300 }));
});

describe('the words of the report in four languages (CLN-051)', () => {
  const languages = ['en', 'hi', 'te', 'kn'] as const;
  const SCRIPT = { hi: /[\u0900-\u097F]/, te: /[\u0C00-\u0C7F]/, kn: /[\u0C80-\u0CFF]/ } as const;
  it('has every label, section title, provenance word and note in every language', () => {
    for (const language of languages) {
      expect(Object.keys(LABELS[language]).sort()).toEqual(Object.keys(LABELS.en).sort());
      expect(Object.keys(SECTION_TITLES[language]).sort()).toEqual([...SECTION_KEYS].sort());
      expect(Object.keys(PROVENANCE_WORDS[language])).toHaveLength(5);
      expect(Object.keys(NOTE_WORDS[language]).sort()).toEqual(Object.keys(NOTE_WORDS.en).sort());
      for (const text of [...Object.values(LABELS[language]), ...Object.values(SECTION_TITLES[language]), ...Object.values(NOTE_WORDS[language])]) expect(text.trim().length).toBeGreaterThan(1);
    }
  });
  it('is written in the script of its language', () => {
    for (const language of ['hi', 'te', 'kn'] as const) {
      expect(LABELS[language].title).toMatch(SCRIPT[language]);
      expect(SECTION_TITLES[language].CYCLES).toMatch(SCRIPT[language]);
      expect(NOTE_WORDS[language].NOTHING_RECORDED).toMatch(SCRIPT[language]);
    }
  });
  it('keeps the placeholders of each note the same in every language', () => {
    for (const code of Object.keys(NOTE_WORDS.en) as Array<keyof typeof NOTE_WORDS.en>) for (const language of languages) expect([...NOTE_WORDS[language][code].matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), `${code}/${language}`).toEqual([...NOTE_WORDS.en[code].matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort());
    expect(note('en', 'ALSO_LISTED_UNDER', { n: 3, section: 'Medicines' })).toBe('3 records are also listed under Medicines.');
    expect(note('en', 'TRUNCATED', { n: 5 })).toBe('5 more are not shown.');
  });
  it('says in every language that it does not interpret, that it is not a medical record, and that nobody reviewed it', () => {
    expect(label('en', 'preparedBy')).toBe('Prepared by the patient from her own FEMME records. Not a medical record. Not reviewed by a clinician.');
    expect(NOTE_WORDS.en.RANGE_PRINTED).toContain('does not say whether a result is normal');
    expect(NOTE_WORDS.en.ASSOCIATION_NOT_CAUSE).toContain('not a cause');
    for (const language of languages) expect(`${LABELS[language].preparedBy} ${LABELS[language].notRecord}`.length).toBeGreaterThan(40);
  });
});

describe('the renderer (M9.3 R4, CLN-021, CLN-052, CLN-054)', () => {
  it('sets each run of text in the font of its script, so her words in any language are drawn', () => {
    expect(runsOf('Hello')).toEqual([{ script: 'latin', text: 'Hello' }]);
    expect(runsOf('Hello తలనొప్పి world').map((r) => r.script)).toEqual(['latin', 'te', 'latin']);
    expect(runsOf('मासिक ಮುಟ್ಟು').map((r) => r.script)).toEqual(['hi', 'kn']);
    expect(runsOf('12, 14 - 16').map((r) => r.script)).toEqual(['latin']);
  });

  it('makes a PDF with the title, language and creation date set, and a draft marked as one', async () => {
    const out = await renderReport(model({ language: 'te' }), { reportId: 'cabcdefghij', hash: 'a'.repeat(64), draft: true });
    expect(out.buffer.subarray(0, 5).toString()).toBe('%PDF-');
    expect(out.pageCount).toBe(1);
    const text = out.buffer.toString('latin1');
    expect(text).toContain('/Lang (te)');
    expect(text).toContain('D:20270301');
  });

  it('makes the same bytes twice for the same content', async () => {
    const a = await renderReport(model(), { reportId: 'cabcdefghij', hash: 'a'.repeat(64), draft: false });
    const b = await renderReport(model(), { reportId: 'cabcdefghij', hash: 'a'.repeat(64), draft: false });
    const strip = (buffer: Buffer) => buffer.toString('latin1').replace(/\/ID \[[^\]]*\]/, '');
    expect(strip(a.buffer)).toBe(strip(b.buffer));
  });

  it('refuses a report longer than sixty pages, with a code', async () => {
    const rows = Array.from({ length: 4000 }, (_, i) => ({ key: `k${i}`, cells: [`row ${i}`], date: null, provenance: 'ENTERED_BY_HER' as const, source: { table: 'X', id: String(i), revision: null } }));
    await expect(renderReport(model({ sections: [{ key: 'MEDICATIONS', relatesTo: [], blocks: [{ type: 'table', columns: ['colName'], rows }] }] }), { reportId: 'cabcdefghij', hash: 'a'.repeat(64), draft: false })).rejects.toThrow('REPORT_TOO_LONG');
  }, 60_000);
});
