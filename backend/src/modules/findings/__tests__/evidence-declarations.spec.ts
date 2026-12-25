import { describe, expect, it } from 'vitest';

import { EVIDENCE_DECLARATIONS } from '../evidence/declarations.js';
import { countsOf, LINKING } from '../evidence/types.js';
import { collected, LOCAL, sampleInput, sampleTables } from './analysis-samples.js';

/** M11.4 T1: for every local analysis and many generated inputs, the recorded contributors re-add to the result. */
const MANY = Array.from({ length: 200 }, (_, index) => index + 1);

describe.each(LOCAL.map((definition) => [definition.key, definition] as const))('contributors of %s', (key, definition) => {
  const declaration = EVIDENCE_DECLARATIONS[key];

  it('re-add to every number of the result, and account for every record given', async () => {
    const tables = await collected(definition);
    for (const seed of MANY) {
      const input = sampleInput(definition.findingTypes[0], tables, seed);
      const output = definition.run(structuredClone(input));
      const contributors = declaration.contributors(input, output, null)!;
      expect(countsOf(contributors), `seed ${seed}`).toEqual(declaration.countsIn(output, definition.findingTypes[0]));
      const given = tables.flatMap((table) => (sampleTables(seed)[table] ?? []).map((row) => `${table}:${row.id as string}`)).sort();
      expect([...new Set(contributors.map((item) => `${item.table}:${item.recordId}`))].sort()).toEqual(given);
      for (const item of contributors) {
        // left out says why and adds to nothing; counted says what it adds to
        if (item.role === 'LEFT_OUT') expect([item.reason !== null, item.count, item.unit]).toEqual([true, null, null]);
        else expect([item.reason, item.count !== null, item.count === LINKING || item.unit !== null]).toEqual([null, true, true]);
      }
    }
  });
});

it('every analysis that writes findings has a declaration with a method, limits and a minimum (N1)', () => {
  for (const [key, declaration] of Object.entries(EVIDENCE_DECLARATIONS)) {
    expect([declaration.howCalculated.length > 0, declaration.doesNotShow.length > 0, declaration.needs.minimum > 0], key).toEqual([true, true, true]);
  }
});
