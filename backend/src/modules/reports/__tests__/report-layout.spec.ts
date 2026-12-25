import { describe, expect, it } from 'vitest';

import { findingText } from '../report-assembly.service.js';
import { codeWords, dayWords, layOut } from '../report-layout.js';
import type { Block, ReportModel, Row, SectionKey } from '../report-model.js';
import { renderReport } from '../report-renderer.js';

let n = 0;
const row = (cells: string[], provenance: Row['provenance'] = 'ENTERED_BY_HER'): Row => { n += 1; return { key: `T:${n}`, cells, date: null, provenance, source: { table: 'T', id: String(n), revision: null } }; };
const table = (columns: string[], rows: Row[]): Block => ({ type: 'table', columns, rows });
const line = (key: string, text: string, date: string | null = null) => ({ key, text, date, provenance: 'ENTERED_BY_HER' as const, source: { table: 'T', id: key, revision: null } });
const model = (sections: Array<[SectionKey, Block[]]>, over: Partial<ReportModel> = {}): ReportModel => ({ version: 'report-model/1', purpose: 'APPOINTMENT', language: 'en', generatedOn: '2026-12-26', timeZone: 'Asia/Kolkata', range: { from: '2026-06-26', to: null }, identity: { name: 'Asha', dateOfBirth: '1998-04-18' }, herWords: { reason: null, questions: [] }, appointment: null, aiSummary: null, sections: sections.map(([key, blocks]) => ({ key, relatesTo: [], blocks })), ...over });
const symptom = (name: string, on: string, strength: string) => row([name, on, '', strength]);

describe('how a report is laid out for a doctor', () => {
  it('writes days and codes as words, and leaves what she typed alone', () => {
    expect(dayWords('en', '2026-09-02')).toBe('2 Sep 2026');
    expect(dayWords('hi', '2026-09-02')).toMatch(/^2 .*2026$/);
    expect(dayWords('en', '')).toBe('');
    expect(codeWords('BODY_TEMPERATURE')).toBe('Body temperature');
    expect(codeWords('PCOS')).toBe('PCOS');
    expect(codeWords('Pain after lunch')).toBe('Pain after lunch');
  });

  it('keeps a short symptom list as it is, and groups a long one without losing the count or a severe day', () => {
    const short = layOut(model([['SYMPTOMS', [table([], [symptom('Headache', '2026-12-19', 'severe')])]]]));
    expect(short.sections[0]?.blocks).toEqual([{ type: 'table', columns: ['colName', 'colStarted', 'colEnded', 'colStrength'], rows: [{ cells: ['Headache', '19 Dec 2026', '', 'Severe'], from: ['ENTERED_BY_HER'] }] }]);
    const many = [...Array.from({ length: 12 }, (_, i) => symptom('Bloating', `2026-11-${String(i + 1).padStart(2, '0')}`, 'mild')), symptom('Headache', '2026-12-19', 'severe'), symptom('Headache', '2026-12-05', 'moderate'), symptom('Fatigue', '2026-12-07', '')];
    const [grouped, severe, small] = layOut(model([['SYMPTOMS', [table([], many)]]])).sections[0]!.blocks;
    expect(grouped).toMatchObject({ rows: [{ cells: ['Bloating', '12', 'Mild', '12 Nov 2026'] }, { cells: ['Headache', '2', 'Severe', '19 Dec 2026'] }, { cells: ['Fatigue', '1', '', '7 Dec 2026'] }] });
    expect(severe).toMatchObject({ type: 'lines', lines: [{ text: 'Headache, severe on: 19 Dec 2026' }] });
    expect(small).toEqual({ type: 'small', text: 'Grouped from 15 entries. She can open every entry in FEMME.' });
  });

  it('puts the two numbers of one blood pressure on one line, and never guesses which belong together', () => {
    const bp = (type: string, value: string, on: string) => row([`BLOOD_PRESSURE_${type}`, value, on]);
    const cells = (rows: Row[]) => (layOut(model([['MEASUREMENTS', [table([], rows)]]])).sections[0]!.blocks[0] as { rows: Array<{ cells: string[] }> }).rows.map((r) => r.cells);
    expect(cells([bp('DIASTOLIC', '76 mmHg', '2026-12-18'), bp('SYSTOLIC', '116 mmHg', '2026-12-18')])).toEqual([['Blood pressure', '116/76 mmHg', '18 Dec 2026']]);
    expect(cells([bp('SYSTOLIC', '116 mmHg', '2026-12-18'), bp('SYSTOLIC', '120 mmHg', '2026-12-18'), bp('DIASTOLIC', '76 mmHg', '2026-12-18')])).toHaveLength(3);
    expect(cells([bp('SYSTOLIC', '116 mmHg', '2026-12-18')])).toEqual([['Blood pressure systolic', '116 mmHg', '18 Dec 2026']]);
  });

  it('says how many readings are not listed, and draws a weight only from three in one unit', () => {
    const w = (count: number, unit = 'kg') => Array.from({ length: count }, (_, i) => row(['WEIGHT', `${60 + i} ${unit}`, `2026-11-${String(28 - i).padStart(2, '0')}`]));
    const long = layOut(model([['MEASUREMENTS', [table([], w(14))]]])).sections[0]!.blocks;
    expect(long.map((b) => b.type)).toEqual(['table', 'small', 'chart']);
    expect(long[1]).toMatchObject({ text: '6 earlier readings are not listed here.' });
    expect(layOut(model([['MEASUREMENTS', [table([], w(2))]]])).sections[0]!.blocks.map((b) => b.type)).toEqual(['table']);
    expect(layOut(model([['MEASUREMENTS', [table([], [...w(2), ...w(1, 'lb')])]]])).sections[0]!.blocks.map((b) => b.type)).toEqual(['table']);
  });

  it('opens with what she has, takes and is allergic to, her last period, and how far along she is', () => {
    const out = layOut(model([
      ['FIRST_PAGE', [{ type: 'lines', lines: [line('1', 'conditions: PCOS', '2024-07-07'), line('2', 'medicines: Metformin'), line('3', 'allergies: Penicillin · DRUG')] }]],
      ['CYCLES', [table([], [row(['2026-12-19', '2026-12-23']), row(['2026-11-16', ''])])]],
      ['PREGNANCY', [{ type: 'lines', lines: [line('4', 'Estimated due date: 2027-03-05')] }]],
    ]));
    expect((out.sections[0]!.blocks[0] as { pairs: Array<{ label: string; items: Array<{ text: string }> }> }).pairs.map((p) => [p.label, p.items.map((i) => i.text)])).toEqual([
      ['Pregnancy', ['Estimated due date: 5 Mar 2027']], ['Current conditions', ['PCOS, from 7 Jul 2024']], ['Current medicines', ['Metformin']], ['Allergies', ['Penicillin']], ['Cycle history', ['Last period started on 19 Dec 2026']],
    ]);
    expect(out.sections[1]!.blocks[0]).toMatchObject({ rows: [{ cells: ['19 Dec 2026', '23 Dec 2026', '5', ''] }, { cells: ['16 Nov 2026', '', '', '33'] }] });
  });

  it('names the empty parts once, and says what a report is for and what it covers', () => {
    const out = layOut(model([['LABS', [{ type: 'note', code: 'NOTHING_RECORDED' }]], ['ALLERGIES', [{ type: 'note', code: 'NOTHING_RECORDED' }]]], { purpose: 'PREGNANCY' }));
    expect(out.sections).toEqual([]);
    expect(out.nothing).toBe('Nothing is recorded for this period under: Laboratory history, Allergies');
    expect(out.title).toBe('Pregnancy summary for a visit');
    expect(out.about.at(-1)).toEqual({ label: 'Period covered', text: '26 Jun 2026 – 26 Dec 2026' });
  });

  it('keeps every note that limits what is said', () => {
    const out = layOut(model([['FINDINGS', [{ type: 'lines', lines: [line('f', 'Something seen')] }, { type: 'note', code: 'ASSOCIATION_NOT_CAUSE' }]], ['LABS', [table(['colName', 'colValue', 'colRange', 'colDate'], [row(['TSH', '2.1 uIU/mL', '0.4 - 4.0', '2026-09-02'], 'FROM_DOCUMENT')]), { type: 'note', code: 'RANGE_PRINTED' }]]]));
    expect(JSON.stringify(out)).toContain('It is not a cause.');
    expect(JSON.stringify(out)).toContain('does not say whether a result is normal');
    expect(out.sections[1]!.blocks[0]).toMatchObject({ rows: [{ cells: ['TSH', '2.1 uIU/mL', '0.4 - 4.0', '2 Sep 2026'], from: ['FROM_DOCUMENT'] }] });
  });

  it('never leaves a page nearly empty when a table runs over the end of one', async () => {
    const rows = Array.from({ length: 150 }, (_, i) => row([`Medicine ${i}`, 'active', '2026-01-01', '']));
    const out = await renderReport(model([['MEDICATIONS', [table(['colName', 'colStatus', 'colStarted', 'colEnded'], rows)]]]), { reportId: 'cabcdefghij', hash: 'a'.repeat(64), draft: false });
    expect(out.pageCount).toBeLessThanOrEqual(5);
  });
});

describe('what her records show', () => {
  it('lists what was counted, and names the rest in one line', () => {
    const out = layOut(model([['FINDINGS', [{ type: 'lines', lines: [line('a', 'Headaches around her period: seen in 13 of 14 cycles. Counted on 2026-12-26.'), line('b', findingText({ subjectKey: 'fatigue-and-tsh-history', analysisKey: 'x', computedAt: '2026-12-26T00:00:00Z', result: null })), line('c', findingText({ subjectKey: 'pcos-cycle-lengths', analysisKey: 'x', computedAt: '2026-12-26T00:00:00Z', result: null }))] }]]]));
    expect(out.sections[0]!.blocks).toEqual([{ type: 'lines', lines: [{ text: 'Headaches around her period: seen in 13 of 14 cycles. Counted on 26 Dec 2026.', from: ['ENTERED_BY_HER'] }] }, { type: 'small', text: 'Also laid side by side, with no link tested: fatigue and TSH history; PCOS cycle lengths.' }]);
  });
});

describe('a finding in words', () => {
  const f = (result: unknown) => ({ subjectKey: 'headache-around-period', analysisKey: 'cross-condition-relationship', computedAt: '2026-12-26T04:00:00.000Z', result });
  const again = { analysis: { type: 'recurrence', window: { daysBefore: 2, daysAfter: 2 } }, status: 'DONE', result: { withEvent: 13, cycles: 14 } };
  it('gives the count behind it, and speaks of chance only when that was tested', () => {
    expect(findingText(f({ analyses: [again] }))).toBe('Headache around period: seen in 13 of 14 cycles, from 2 days before to 2 days after the first day of the period. Counted on 2026-12-26.');
    expect(findingText(f({ analyses: [again, { analysis: { type: 'exposure' }, status: 'DONE', result: { verdict: 'MORE_THAN_EXPECTED' } }] }))).toContain('more often than chance alone would give');
  });
  it('says when nothing was tested', () => {
    for (const result of [null, {}, { analyses: 'x' }, { analyses: [{ ...again, status: 'INSUFFICIENT' }] }]) expect(findingText(f(result))).toBe('Headache around period: her records were laid side by side. No link was tested. Counted on 2026-12-26.');
  });
});
