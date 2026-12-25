import { describe, expect, it } from 'vitest';

import { EVIDENCE_DECLARATIONS } from '../evidence/declarations.js';
import { gaps } from '../evidence/finding-evidence.service.js';
import type { MissingKind } from '../evidence/types.js';
import { collected, LOCAL, sampleInput } from './analysis-samples.js';

/** M11.4 M1: every kind of gap, and every code an analysis says is missing has a kind of its own. */
const view = (over: Record<string, unknown>) => ({ missingInformation: [], outcome: 'RESULT', insufficientReasons: [], consentPurpose: 'CYCLE_PREDICTION', ...over }) as never;

describe('kinds of missing information', () => {
  const migraine = EVIDENCE_DECLARATIONS['migraine-monthly'];

  it('states each of the eight kinds, and never a zero for what is not known', () => {
    const found = [
      ...gaps(view({ missingInformation: ['PERIODS'] }), EVIDENCE_DECLARATIONS['pcos-monthly'], [], true),
      ...gaps(view({ missingInformation: ['SEVERITY', 'START_MONTH'] }), migraine, [], true),
      ...gaps(view({ outcome: 'INSUFFICIENT_DATA', insufficientReasons: ['RULE_NOT_APPLICABLE', 'NOT_ENOUGH_RECORDS'], permissionWithdrawn: true }), EVIDENCE_DECLARATIONS['cycle-prediction'], [{ role: 'LEFT_OUT', reason: 'SET_ASIDE_AS_DUPLICATE', recordId: 'a', countKey: null }], true),
      ...gaps(view({ outcome: 'INSUFFICIENT_DATA', insufficientReasons: ['NOT_ENOUGH_RECORDS'] }), EVIDENCE_DECLARATIONS['cycle-prediction'], [], false),
    ];
    const kinds: MissingKind[] = ['NOTHING_RECORDED', 'FEWER_THAN_NEEDED', 'NO_DATE', 'DETAIL_NOT_RECORDED', 'NOT_INCLUDED_BY_HER_SETTINGS', 'LEFT_OUT', 'NOT_APPLICABLE', 'NOT_RECORDED_FOR_THIS_VERSION'];
    expect([...new Set(found.map((gap) => gap.kind))].sort()).toEqual([...kinds].sort());
    expect(found.filter((gap) => gap.have === 0 && gap.kind !== 'FEWER_THAN_NEEDED')).toEqual([]);
    // where the records were not recorded, how many there are is not known and not said
    expect(found.filter((gap) => gap.kind === 'FEWER_THAN_NEEDED').at(-1)).not.toHaveProperty('have');
  });

  it.each(LOCAL.map((definition) => [definition.key, definition] as const))('gives every code %s can report a kind', async (key, definition) => {
    const tables = await collected(definition);
    for (let seed = 1; seed <= 200; seed += 1) {
      const output = definition.run(sampleInput(definition.findingTypes[0], tables, seed));
      for (const code of output.missingInformation) expect(EVIDENCE_DECLARATIONS[key].missing, `${key} ${code}`).toHaveProperty([code]);
    }
  });
});
