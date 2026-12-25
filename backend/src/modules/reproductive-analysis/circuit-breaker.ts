/**
 * A small circuit breaker for the intelligence service (M7.2, plan §3.2). After `threshold` consecutive failures
 * the circuit opens and calls fail at once for `openMs`, so a dead service does not tie up workers; then one trial
 * call is allowed (half-open) and its result closes or re-opens the circuit. No new dependency, no shared state:
 * each process keeps its own, which is the right scope for a protective measure.
 */
export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export class CircuitOpenError extends Error {
  constructor() {
    super('INTELLIGENCE_CIRCUIT_OPEN');
    this.name = 'CircuitOpenError';
  }
}

export class CircuitBreaker {
  private failures = 0;
  private openedAt: number | null = null;
  private trialInFlight = false;

  constructor(
    private readonly threshold: number,
    private readonly openMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  get state(): CircuitState {
    if (this.openedAt === null) return 'CLOSED';
    return this.now() - this.openedAt >= this.openMs ? 'HALF_OPEN' : 'OPEN';
  }

  /** Throws when the circuit is open or a trial is already running; otherwise lets one call through. */
  acquire(): void {
    const state = this.state;
    if (state === 'OPEN') throw new CircuitOpenError();
    if (state === 'HALF_OPEN') {
      if (this.trialInFlight) throw new CircuitOpenError();
      this.trialInFlight = true;
    }
  }

  succeed(): void {
    this.failures = 0;
    this.openedAt = null;
    this.trialInFlight = false;
  }

  fail(): void {
    this.trialInFlight = false;
    this.failures += 1;
    if (this.failures >= this.threshold || this.openedAt !== null) this.openedAt = this.now();
  }
}
