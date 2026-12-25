import { describe, expect, it } from 'vitest';

import type { AnalysisRunInput } from '../analysis-definition.js';
import { computeInputHash } from '../input-hash.js';

const base = (): AnalysisRunInput => ({
  evaluationDate: '2026-12-06',
  findingType: 'event-count',
  subjectKey: '',
  rules: [{ key: 'rule-a', version: 1, kind: 'CALCULATION_METHOD', definitionSha256: 'a'.repeat(64), parameters: { limit: 5 } }],
  records: [
    { table: 'HealthEvent', id: 'e2', revision: 1, fingerprint: null, values: { title: 'two' } },
    { table: 'HealthEvent', id: 'e1', revision: 3, fingerprint: null, values: { title: 'one' } },
  ],
  tables: [{ table: 'Measurement', fingerprint: 'f'.repeat(32), rows: [{ id: 'm1', value: 1 }] }],
});
const hash = (input: AnalysisRunInput, analysis = { key: 'analysis-a', version: 1 }) => computeInputHash(analysis, input);

describe('input hash (plan §3.5, INT-007)', () => {
  it('is a SHA-256 hex digest and is identical for identical inputs and versions', () => {
    expect(hash(base())).toMatch(/^[0-9a-f]{64}$/);
    expect(hash(base())).toBe(hash(base()));
  });

  it('does not depend on the order records, tables or rules were read in', () => {
    const shuffled = base();
    shuffled.records.reverse();
    expect(hash(shuffled)).toBe(hash(base()));
  });

  it('changes when any input, rule, version, date or slot changes', () => {
    const changed: Array<[string, (input: AnalysisRunInput) => void]> = [
      ['a record value', (i) => { i.records[0].values = { title: 'changed' }; }],
      ['a record revision', (i) => { i.records[1].revision = 4; }],
      ['a record removed', (i) => { i.records.pop(); }],
      ['a table row', (i) => { i.tables[0].rows[0] = { id: 'm1', value: 2 }; }],
      ['a table fingerprint', (i) => { i.tables[0].fingerprint = 'e'.repeat(32); }],
      ['a rule version', (i) => { i.rules[0].version = 2; }],
      ['a rule definition hash', (i) => { i.rules[0].definitionSha256 = 'b'.repeat(64); }],
      ['a rule parameter', (i) => { i.rules[0].parameters = { limit: 6 }; }],
      ['the evaluation date', (i) => { i.evaluationDate = '2026-12-07'; }],
      ['the finding type', (i) => { i.findingType = 'other-type'; }],
      ['the subject key', (i) => { i.subjectKey = 'subject'; }],
    ];
    const reference = hash(base());
    for (const [label, change] of changed) {
      const input = base();
      change(input);
      expect(hash(input), label).not.toBe(reference);
    }
    expect(hash(base(), { key: 'analysis-a', version: 2 })).not.toBe(reference);
    expect(hash(base(), { key: 'analysis-b', version: 1 })).not.toBe(reference);
  });
});
