import { describe, expect, it } from 'vitest';

import { align } from '../../alignment.js';
import type { ExtractedDomain } from '../../cross-condition-data-layer.service.js';
import type { CxiDataset, SourceRow } from '../../dataset.types.js';
import { READABLE_DOMAINS } from '../../domain-registry.js';
import { normaliseRow } from '../../record-normalisation.js';
import { computeFeatures, type CycleItem, type MonthItem, type PhaseItem, type WindowItem } from '../features.js';
import { parseRelationship } from '../relationship-contract.js';

/**
 * Properties of the features over many generated histories (M11.2 Stage C), checked against a slow, obvious reference
 * written here. The histories are generated from fixed seeds, so a failure can be repeated. All numbers are synthetic.
 */
const DAY_MS = 86_400_000;
const num = (day: string) => Date.parse(`${day}T00:00:00.000Z`) / DAY_MS;
const text = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);
const START = num('2025-01-01');
const TODAY = '2025-12-20';

/** A small seeded generator (mulberry32). */
function random(seed: number) {
  let a = seed;
  return (below: number): number => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * below | 0;
  };
}

function generate(seed: number) {
  const next = random(seed);
  const starts: number[] = [];
  const ends: Array<number | null> = [];
  for (let day = START + next(30); day <= num(TODAY); day += 20 + next(25)) {
    starts.push(day);
    ends.push(next(4) === 0 ? null : day + 2 + next(5));
  }
  const events = Array.from({ length: 5 + next(60) }, (_, i) => ({ id: `e${String(i).padStart(3, '0')}`, day: START + next(360) }));
  const others = Array.from({ length: next(30) }, (_, i) => ({ id: `o${String(i).padStart(3, '0')}`, day: START + next(360) }));
  const window = { from: text(START + next(100)), to: text(START + 200 + next(160)) };
  const rule = { lutealDays: 8 + next(8), periovulatoryDays: 1 + next(5), before: next(6), after: next(6) };
  return { starts, ends, events, others, window, rule };
}

function dataset(rows: Record<string, SourceRow[]>): CxiDataset {
  const domains: ExtractedDomain[] = READABLE_DOMAINS.map((domain) => {
    const own = (rows[domain.key] ?? []).map((row) => ({ revision: 1, source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM', ...row }));
    return {
      report: { domain: domain.key, table: domain.table, scopes: [...domain.scopes], status: 'READ' as const, reason: null, read: own.length, kept: own.length, excluded: {} },
      rows: own,
      records: own.map((row) => normaliseRow(domain, row)),
    };
  });
  return align({ header: { contract: 'cxi-dataset/1', layerVersion: 1, window: { from: '1900-01-01', to: TODAY }, evaluationDate: TODAY, versions: { layer: 1, unitRegistry: 2, vocabularies: {} }, fingerprint: null }, domains });
}

function build(history: ReturnType<typeof generate>) {
  const symptom = (item: { id: string; day: number }, code: string): SourceRow => ({ id: item.id, name: code, termMapping: 'MAPPED', termVocabulary: 'symptom', termCode: code, termVersion: 1, startedOn: text(item.day), startedPrecision: 'DAY' });
  return dataset({
    cycles: history.starts.map((start, i) => ({ id: `c${String(i).padStart(2, '0')}`, periodStart: text(start), periodEnd: history.ends[i] === null ? null : text(history.ends[i]) })),
    symptoms: [...history.events.map((item) => symptom(item, 'HEADACHE')), ...history.others.map((item) => symptom(item, 'NAUSEA'))],
  });
}

const specOf = (history: ReturnType<typeof generate>) => {
  const { lutealDays, periovulatoryDays, before, after } = history.rule;
  const parsed = parseRelationship(['cycles', 'symptoms.headache', 'symptoms.nausea'], {
    schema: 'cxi-relationship/1',
    features: [
      { type: 'cycle-phase', of: 'symptoms.headache', lutealDays, periovulatoryDays },
      { type: 'event-window', of: 'symptoms.headache', around: 'period-start', daysBefore: before, daysAfter: after },
      { type: 'event-window', of: 'symptoms.headache', around: 'symptoms.nausea', daysBefore: before, daysAfter: after },
      { type: 'series', of: 'symptoms.headache', per: 'month' },
      { type: 'series', of: 'symptoms.headache', per: 'cycle' },
    ],
  });
  if (!parsed.ok) throw new Error(parsed.detail);
  return parsed.spec;
};

/** The obvious, slow definition of proximity: look at every anchor. */
function reference(event: number, anchors: Array<{ id: string; day: number }>, before: number, after: number, firstStart: number | null) {
  const all = anchors.map((anchor) => ({ ...anchor, offset: event - anchor.day })).sort((a, b) => Math.abs(a.offset) - Math.abs(b.offset) || a.day - b.day || (a.id < b.id ? -1 : 1));
  const near = all.find((item) => item.offset >= -before && item.offset <= after);
  if (near) return { proximity: 'WITHIN', offset: near.offset, anchorId: near.id };
  const nearest = all[0];
  if (!nearest) return { proximity: 'UNKNOWN', offset: null, anchorId: null };
  const unknown = (before > 0 && event + before > num(TODAY)) || (firstStart !== null && event - after < firstStart);
  return { proximity: unknown ? 'UNKNOWN' : 'NOT_WITHIN', offset: nearest.offset, anchorId: nearest.id };
}

describe('features over generated histories (seeds 1 to 300)', () => {
  it('cycle day, phase, windows and series agree with the obvious definition', () => {
    let checkedPhases = 0;
    let checkedWindows = 0;
    let insufficient = 0;
    for (let seed = 1; seed <= 300; seed += 1) {
      const history = generate(seed);
      const { from, to } = history.window;
      const out = computeFeatures(specOf(history), build(history), history.window, TODAY);
      const last = to < TODAY ? to : TODAY;
      const subjects = history.events.filter((item) => text(item.day) >= from && text(item.day) <= last);
      const label = `seed ${seed}`;

      // a history with none of one of the inputs gets nothing computed
      if (![history.events, history.others].every((list) => list.some((item) => item.day <= num(TODAY)))) {
        expect(out, label).toMatchObject({ status: 'INSUFFICIENT_DATA', features: [] });
        insufficient += 1;
        continue;
      }
      expect(out.status, label).toBe('COMPUTED');

      const phases = (out.features[0] as { items: PhaseItem[] }).items;
      expect(phases.map((item) => item.id).sort(), label).toEqual(subjects.map((item) => item.id).sort());
      for (const item of phases) {
        const day = num(item.day);
        const index = history.starts.filter((start) => start <= day).length - 1;
        if (index < 0) {
          expect(item, label).toMatchObject({ cycleDay: null, phase: null });
          continue;
        }
        const start = history.starts[index];
        const nextStart = history.starts[index + 1] ?? null;
        const end = history.ends[index];
        expect(item.cycleDay, label).toBe(day - start + 1);
        expect(item.daysBeforeNext, label).toBe(nextStart === null ? null : nextStart - day);
        if (nextStart !== null) expect(item.cycleDay! - 1 + item.daysBeforeNext!, label).toBe(item.cycleLength);
        const before = nextStart === null ? null : nextStart - day;
        const expected =
          day === start || (end !== null && day <= end) ? 'MENSTRUAL'
            : before === null ? null
              : before <= history.rule.lutealDays ? 'LUTEAL'
                : before <= history.rule.lutealDays + history.rule.periovulatoryDays ? 'PERIOVULATORY'
                  : end === null ? null : 'FOLLICULAR';
        expect(item.phase, `${label} ${item.day}`).toBe(expected);
        checkedPhases += 1;
      }

      // an anchor dated after the evaluation date has not happened yet
      const anchorSets = [history.starts.map((day, i) => ({ id: `c${String(i).padStart(2, '0')}`, day })), history.others.filter((item) => item.day <= num(TODAY))];
      for (const [slot, anchors] of anchorSets.entries()) {
        for (const item of (out.features[1 + slot] as { items: WindowItem[] }).items) {
          const expected = reference(num(item.day), anchors, history.rule.before, history.rule.after, slot === 0 ? (history.starts[0] ?? null) : null);
          expect({ proximity: item.proximity, offset: item.offset, anchorId: item.anchorId }, `${label} ${item.day} set ${slot}`).toEqual(expected);
          checkedWindows += 1;
        }
      }

      const months = (out.features[3] as { months: MonthItem[] }).months;
      expect(months.reduce((sum, item) => sum + item.count, 0), label).toBe(subjects.length);
      for (const item of months) expect(item.count, label).toBe(subjects.filter((event) => text(event.day).startsWith(item.month)).length);

      const cycles = (out.features[4] as { cycles: CycleItem[] }).cycles;
      for (const [i, item] of cycles.entries()) {
        const next = i + 1 < cycles.length ? num(cycles[i + 1].periodStart) : history.starts[history.starts.indexOf(num(item.periodStart)) + 1] ?? Infinity;
        expect(item.count, label).toBe(subjects.filter((event) => event.day >= num(item.periodStart) && event.day < next).length);
      }
      const beforeFirst = subjects.filter((event) => history.starts.length === 0 || event.day < history.starts[0]).length;
      expect(cycles.reduce((sum, item) => sum + item.count, 0) + beforeFirst, label).toBe(subjects.length);
    }
    // the generator must really reach the cases
    expect(checkedPhases).toBeGreaterThan(2000);
    expect(checkedWindows).toBeGreaterThan(4000);
    expect(insufficient).toBeGreaterThan(0);
  });
});
