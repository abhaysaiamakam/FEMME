import { describe, expect, it } from 'vitest';

import { CircuitBreaker, CircuitOpenError } from '../circuit-breaker.js';

describe('circuit breaker (M7.2)', () => {
  const make = (threshold = 3, openMs = 1_000) => {
    let now = 0;
    const breaker = new CircuitBreaker(threshold, openMs, () => now);
    return { breaker, advance: (ms: number) => (now += ms) };
  };

  it('stays closed while failures are fewer than the threshold, and a success resets the count', () => {
    const { breaker } = make();
    for (const _ of [1, 2]) {
      breaker.acquire();
      breaker.fail();
    }
    expect(breaker.state).toBe('CLOSED');
    breaker.acquire();
    breaker.succeed();
    for (const _ of [1, 2]) {
      breaker.acquire();
      breaker.fail();
    }
    expect(breaker.state).toBe('CLOSED');
  });

  it('opens at the threshold and refuses calls at once until the open period passes', () => {
    const { breaker, advance } = make();
    for (const _ of [1, 2, 3]) {
      breaker.acquire();
      breaker.fail();
    }
    expect(breaker.state).toBe('OPEN');
    expect(() => breaker.acquire()).toThrow(CircuitOpenError);
    advance(999);
    expect(breaker.state).toBe('OPEN');
    advance(1);
    expect(breaker.state).toBe('HALF_OPEN');
  });

  it('lets exactly one trial through when half open, closes on its success and re-opens on its failure', () => {
    const { breaker, advance } = make();
    for (const _ of [1, 2, 3]) {
      breaker.acquire();
      breaker.fail();
    }
    advance(1_000);
    breaker.acquire();
    expect(() => breaker.acquire()).toThrow(CircuitOpenError);   // a second caller waits for the trial
    breaker.fail();
    expect(breaker.state).toBe('OPEN');
    advance(1_000);
    breaker.acquire();
    breaker.succeed();
    expect(breaker.state).toBe('CLOSED');
    expect(() => breaker.acquire()).not.toThrow();
  });
});
