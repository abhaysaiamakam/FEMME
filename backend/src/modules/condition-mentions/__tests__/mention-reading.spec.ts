import { describe, expect, it } from 'vitest';

import { readConditionMentions, withoutConditionMentions } from '../../document-processing/condition-mentions.js';

const entry = { code: 'PCOS', sentence: 'Diagnosis: PCOS', sourcePage: 1 };
const read = (mentions: unknown, over: object = {}) => readConditionMentions({ conditionMentions: mentions, conditionRulesVersion: 'condition-mentions/1', ...over }, 2);

describe('what the reader says about conditions (M5.7)', () => {
  it('keeps a well-formed mention of a condition FEMME knows, once', () => {
    expect(read([entry, entry])).toEqual([{ conditionCode: 'PCOS', sentence: 'Diagnosis: PCOS', sourcePage: 1, rulesVersion: 'condition-mentions/1' }]);
  });
  it('drops anything else, repairing nothing (F4)', () => {
    for (const bad of [{ code: 'DIABETES' }, { code: 7 }, { sentence: '' }, { sentence: 'x'.repeat(241) }, { sentence: 'a\u0000b' }, { sourcePage: 0 }, { sourcePage: 3 }, { sourcePage: 1.5 }]) {
      expect(read([{ ...entry, ...bad }]), JSON.stringify(bad)).toEqual([]);
    }
    for (const data of [null, 'x', [], {}, { conditionMentions: 'PCOS' }]) expect(readConditionMentions(data, 2)).toEqual([]);
    expect(read([null, 'PCOS'])).toEqual([]);
    expect(read([entry], { conditionRulesVersion: 'bad version!' })).toEqual([]);
  });
  it('keeps the sentences out of the stored answer (P2)', () => {
    expect(withoutConditionMentions({ pageCount: 1, conditionMentions: [entry], conditionRulesVersion: 'x' })).toEqual({ pageCount: 1 });
  });
});
