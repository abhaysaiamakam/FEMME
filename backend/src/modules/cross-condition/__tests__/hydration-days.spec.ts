import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { CxiDataset } from '../dataset.types.js';
import { normaliseQuantity } from '../quantity-normalisation.js';
import { eventsOf } from '../relationship/features.js';
import { parseInput, type RelationshipInput } from '../relationship/relationship-contract.js';

const drink = (id: string, day: string, amount: string, unit: string | null) => ({
  domain: 'hydration', kind: 'hydration.drink', code: null, flags: [], source: { id, table: 'HydrationEntry' },
  time: { precision: 'DAY', day }, quantity: normaliseQuantity(amount, unit, { type: 'KIND', kind: 'VOLUME' }).quantity,
});
const dataset = (...rows: unknown[]) => ({ observations: rows, spans: [] }) as unknown as CxiDataset;
const low = parseInput('hydration__lt1000') as RelationshipInput;

describe('water as a daily total (headache-low-fluid-intake)', () => {
  it('adds a day up, so several small drinks over the limit are not a low day', () => {
    const data = dataset(drink('a', '2026-05-01', '400', 'mL'), drink('b', '2026-05-01', '0.7', 'L'), drink('c', '2026-05-02', '300', 'mL'), drink('d', '2026-05-02', '200', 'mL'));
    expect(eventsOf(low, data).map((event) => [event.day, event.id, event.also])).toEqual([['2026-05-02', 'c', ['d']]]);
  });

  it('leaves out a day with an amount it cannot convert, and never invents a day she recorded nothing on', () => {
    expect(eventsOf(low, dataset(drink('a', '2026-05-01', '200', 'mL'), drink('b', '2026-05-01', '2', null)))).toEqual([]);
    expect(eventsOf(low, dataset())).toEqual([]);
  });

  it('is a draft that says it is weak, cites no source and approves nothing', () => {
    const file = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../../../docs/engineering/H5-DRAFT-RELATIONSHIPS.json'), 'utf8'));
    expect(file.status).toMatch(/^DRAFT/);
    expect(file.relationships.map((item: { key: string }) => item.key)).toEqual(['headache-low-fluid-intake', 'headache-against-her-usual', 'headache-period-with-sleep-and-water']);
    for (const item of file.relationships) expect(item.limitations).toMatch(/No published source is attached/);
    expect(file.relationships[0].limitations).toMatch(/Weak/);
  });
});
