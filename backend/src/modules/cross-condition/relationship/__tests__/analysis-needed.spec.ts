import { describe, expect, it } from 'vitest';

import type { CycleTally, WindowAnalysis } from '../analysis-gates.js';
import { moreCycles, neededFor, reminderDays } from '../analysis-needed.js';

// M11.5 stage B2. Synthetic settings; every expected number was counted by hand.
const tally = (loggedIn: number): CycleTally => ({ start: '', days: 28, daysIn: 5, loggedIn, loggedOut: 0, events: 0, eventsIn: 0 });
const four = [tally(1), tally(1), tally(1), tally(1)];
const around = { daysBefore: 2, daysAfter: 2 };
const analysis = (over: Record<string, unknown> = {}): WindowAnalysis => ({ type: 'recurrence', of: 'x', window: around, atLeast: { cycles: 2, of: 3 }, coverage: { minOutsideShare: 0.05, minOutsideToInside: 0.25 }, halves: { minCycles: 3 }, ...over }) as WindowAnalysis;
const logging = (over: Record<string, unknown> = {}) => neededFor(analysis(over), 'LOGGING_NOT_SHOWN_OUTSIDE_WINDOW', four, 4);

describe('what is still needed from her (G8)', () => {
  it('asks for the share the rule states, on the days outside the window of a usual cycle', () => {
    // 28 days less 3 from the start and 2 before the next: days 4 to 26, 23 of them; 5 in 100 of 23 is 2
    expect(logging()).toEqual({ kind: 'LOG_AWAY_FROM_WINDOW', daysPerCycle: 2, fromCycleDay: 4, toCycleDay: 26 });
  });

  it('asks for more when she logged much inside the window, as the ratio requires', () => {
    // inside 4 of 20 days logged; 9 tenths of that is 18 in 100 of 23 days
    expect(logging({ coverage: { minOutsideShare: 0.05, minOutsideToInside: 0.9 } })).toMatchObject({ daysPerCycle: 5 });
  });

  it('names days only where they can be known before the cycle ends', () => {
    expect(logging({ window: { phase: 'LUTEAL', lutealDays: 14, periovulatoryDays: null } })).toEqual({ kind: 'LOG_AWAY_FROM_WINDOW', daysPerCycle: 1, fromCycleDay: 1, toCycleDay: 14 });
    expect(logging({ window: { phase: 'FOLLICULAR', lutealDays: 14, periovulatoryDays: null } })).toEqual({ kind: 'LOG_AWAY_FROM_WINDOW', daysPerCycle: 2 });
  });

  it('says how many more cycles where that is what is short', () => {
    expect(neededFor(analysis(), 'TOO_FEW_CYCLES_PER_HALF', four, 4)).toEqual({ kind: 'MORE_CYCLES', cycles: 2 });
    const counting = analysis() as Extract<WindowAnalysis, { type: 'recurrence' }>;
    expect([moreCycles(counting, 2), moreCycles(counting, 3)]).toEqual([{ kind: 'MORE_CYCLES', cycles: 1 }, undefined]);
  });

  it('spreads reminder days evenly over the days that count, and none where there are none', () => {
    const days = (daysPerCycle: number) => reminderDays([{ kind: 'LOG_AWAY_FROM_WINDOW', daysPerCycle, fromCycleDay: 4, toCycleDay: 26 }]);
    expect(days(2)).toEqual([9, 21]);
    expect(days(5)).toEqual([6, 10, 15, 20, 24]);
    expect(days(23)).toHaveLength(23);
    expect(reminderDays([{ kind: 'MORE_CYCLES', cycles: 2 }, { kind: 'LOG_AWAY_FROM_WINDOW', daysPerCycle: 2 }])).toEqual([]);
  });
});
