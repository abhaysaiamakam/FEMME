import { describe, expect, it } from 'vitest';

import { ASKS_ABOUT_OBSERVATIONS, ProactiveContributor } from '../ai-proactive-contributor.js';
import { KIND_KEYS } from '../../proactive/proactive-kinds.js';
import type { ContributorInput } from '../ai-contributor.js';

const item = (kind: string, over: Record<string, unknown> = {}) => ({ id: `i-${kind}`, kind, version: 3, createdAt: new Date('2027-03-01T00:00:00Z'), title: 'A title.', lines: ['A first line.', 'A second line.'], why: 'Why you see this: a reason.', ...over });
const make = (items: unknown[]) => new ProactiveContributor({ list: async () => ({ items }) } as never);
const input = (question: string, used: string[]): ContributorInput => ({ userId: 'u', question, raw: { used } } as never);

describe('FEMME AI and what was pointed out (M14.4 D33)', () => {
  it('is asked about only when she asks, in four languages, and not for other questions', () => {
    for (const q of ['What did you notice?', 'what have you pointed out', 'Any observations lately?', 'What should I look at today?', 'आपने क्या देखा?', 'ఈరోజు ఏమి చూడాలి?', 'ನೀವು ಏನು ಗಮನಿಸಿದ್ದೀರಿ?']) expect(ASKS_ABOUT_OBSERVATIONS.test(q), q).toBe(true);
    for (const q of ['What medicines do I take?', 'Summarise my cycle', 'Explain my thyroid report']) expect(ASKS_ABOUT_OBSERVATIONS.test(q), q).toBe(false);
  });

  it('gives nothing for another question, and does not even read the items', async () => {
    let read = 0;
    const contributor = new ProactiveContributor({ list: async () => { read += 1; return { items: [item('FOLLOW_UP_EPISODE')] }; } } as never);
    expect(await contributor.contribute(input('Summarise my cycle', ['CONDITIONS']))).toEqual({ facts: [] });
    expect(read).toBe(0);
  });

  it('gives each item as one plain statement with a reference to it, only for kinds of records she allowed', async () => {
    const out = await make([item('FOLLOW_UP_EPISODE'), item('MEDICATION_LIST_CHECK'), item('INCOMPLETE_RECORD')]).contribute(input('What did you notice?', ['CONDITIONS', 'REPRODUCTIVE']));
    expect(out.facts.map((f) => f.ref.id)).toEqual(['i-FOLLOW_UP_EPISODE', 'i-INCOMPLETE_RECORD']);
    expect(out.facts[0]).toMatchObject({ origin: 'DERIVED', domain: 'proactive', kind: 'OBSERVATION_RAISED', category: 'CONDITIONS', when: '2027-03-01', ref: { table: 'ProactiveObservation', revision: 3 } });
    expect(out.facts[0]?.text).toBe('FEMME pointed out on 2027-03-01: A title. A first line. Why you see this: a reason.');
  });

  it('says so when nothing is waiting, and when nothing she allowed matches', async () => {
    expect((await make([]).contribute(input('What did you notice?', ['CONDITIONS']))).limits).toEqual(['FEMME had not pointed anything out that is still waiting.']);
    expect((await make([item('MEDICATION_LIST_CHECK')]).contribute(input('What did you notice?', ['CONDITIONS']))).facts).toEqual([]);
  });

  it('knows a kind of record for every kind FEMME can point out', async () => {
    for (const kind of KIND_KEYS) {
      const out = await make([item(kind)]).contribute(input('What did you notice?', ['CONDITIONS', 'REPRODUCTIVE', 'MEDICATIONS', 'LABS_AND_DOCUMENTS', 'PROFILE', 'BEHAVIOUR']));
      expect(out.facts, kind).toHaveLength(1);
    }
  });

  it('declares only kinds of records, so it is called only when one of them is in use', () => {
    expect(new ProactiveContributor(null as never).categories).toEqual(['CONDITIONS', 'REPRODUCTIVE', 'MEDICATIONS', 'LABS_AND_DOCUMENTS', 'PROFILE', 'BEHAVIOUR']);
  });
});
