import { describe, expect, it } from 'vitest';

import { behaviourFacts } from '../../ai-orchestrator/ai-platform-journey.js';
import { largestChange } from '../../proactive/providers/routine.provider.js';
import type { SignalChange } from '../behaviour.service.js';

const change = (signal: SignalChange['signal'], usual: number, recent: number, asks = true): SignalChange =>
  ({ signal, title: signal, asks, state: recent > usual ? 'HIGHER' : 'LOWER', usual, recent, baselineDays: 28, recentDays: 7, from: '2026-12-16', to: '2026-12-22' });

describe('where a change in her routine goes (M17.2)', () => {
  const all = [change('NIGHT_MINUTES', 40, 100), change('SCREEN_MINUTES', 200, 300), change('CHARGING_SESSIONS', 1, 9, false), change('FEMME_USES', 2, 40, false)];
  it('asks about one change only, never about charging or how she uses FEMME', () => {
    expect(largestChange(all)?.signal).toBe('NIGHT_MINUTES');
    expect(largestChange(all.slice(2))).toBeNull();
    expect(largestChange([{ signal: 'PICKUPS', title: 'x', asks: true, state: 'NOT_ENOUGH_DATA', baselineDays: 2, recentDays: 1 }])).toBeNull();
  });
  it('tells FEMME AI only what may be asked about, and says it is not health', () => {
    const facts = behaviourFacts(all);
    expect(facts).toHaveLength(2);
    for (const fact of facts) expect(fact.text).toMatch(/not a health measurement, and does not say why/);
  });
});
