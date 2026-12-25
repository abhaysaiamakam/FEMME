import { describe, expect, it } from 'vitest';

import { CrossConditionDataLayer } from '../cross-condition-data-layer.service.js';
import type { SourceRow } from '../dataset.types.js';
import { READABLE_DOMAINS } from '../domain-registry.js';

/** M11.5 G5: a detail on a symptom entry takes the entry's date and term, and goes when the entry does. Synthetic. */
const trust = { revision: 1, source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' };
const symptom = (id: string, code: string, on: string, over: SourceRow = {}): SourceRow => ({ id, ...trust, name: 'Her own words SENTINEL', termMapping: 'MAPPED', termVocabulary: 'symptom', termCode: code, termVersion: 1, startedOn: on, startedPrecision: 'DAY', ...over });
const detail = (id: string, symptomEntryId: string, over: SourceRow = {}): SourceRow => ({ id, ...trust, symptomEntryId, ...over });
const layer = new CrossConditionDataLayer(null as never, null as never, null as never);
const build = (rows: Record<string, SourceRow[]>) => layer.assemble(new Map(Object.entries(rows)), { from: '2026-01-01', to: '2026-03-31' }, '2026-03-31');
const report = (dataset: ReturnType<typeof build>, domain: string) => dataset.quality.domains.find((item) => item.domain === domain)!;

describe('details of symptom entries', () => {
  it('places an episode and a pain detail on their entry\'s day, with the pain\'s own term and no words of hers', () => {
    const dataset = build({
      SymptomEntry: [symptom('s1', 'HEADACHE', '2026-01-05'), symptom('s2', 'PELVIC_PAIN', '2026-02-07')],
      MigraineEpisode: [detail('m1', 's1')],
      PainDetail: [detail('p1', 's2')],
    });
    const found = dataset.observations.filter((item) => item.domain !== 'symptoms');
    expect(found.map((item) => [item.domain, item.kind, item.time!.day, item.code?.code ?? null, item.source.id, item.links])).toEqual([
      ['migraine-episodes', 'migraine-episode', '2026-01-05', null, 'm1', { symptomEntryId: 's1' }],
      ['pain-details', 'pain-detail', '2026-02-07', 'PELVIC_PAIN', 'p1', { symptomEntryId: 's2' }],
    ]);
    expect(JSON.stringify(found)).not.toContain('SENTINEL');
  });

  it('leaves out a detail whose entry is rejected, unconfirmed, set aside or not there, and says how many', () => {
    const dataset = build({
      SymptomEntry: [symptom('s1', 'HEADACHE', '2026-01-05', { verification: 'REJECTED' }), symptom('s2', 'HEADACHE', '2026-01-09', { source: 'AI_EXTRACTED' })],
      // s3 is a set-aside duplicate: the reader never hands it over
      MigraineEpisode: [detail('m1', 's1'), detail('m2', 's2'), detail('m3', 's3')],
    });
    expect(dataset.observations.filter((item) => item.domain === 'migraine-episodes')).toEqual([]);
    expect(report(dataset, 'migraine-episodes')).toMatchObject({ read: 3, kept: 0, excluded: { ENTRY_NOT_USED: 3 } });
  });

  it('needs the same permission as the symptom entry it hangs on, so that refusing symptoms refuses it too', () => {
    const symptoms = READABLE_DOMAINS.find((item) => item.key === 'symptoms')!;
    const details = READABLE_DOMAINS.filter((item) => item.detailOf === 'symptoms');
    expect(details.map((item) => [item.key, item.scopes])).toEqual([['migraine-episodes', symptoms.scopes], ['pain-details', symptoms.scopes]]);
  });

  it('reads nothing of hers from a detail but the link to the entry', () => {
    for (const key of ['migraine-episodes', 'pain-details']) {
      expect(READABLE_DOMAINS.find((item) => item.key === key)!.columns).toEqual(['id', 'revision', 'source', 'verification', 'inputChannel', 'symptomEntryId']);
    }
  });
});
