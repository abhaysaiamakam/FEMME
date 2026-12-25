/**
 * Stops calling a failing provider for a while so a bad hour for the provider is not a bad hour for FEMME (INT-040). After
 * `threshold` failures in a row it opens for `cooldownMs`; then one call is let through, and its result closes or reopens it.
 */
export class CircuitBreaker {
  private failures = 0;
  private openedAt: number | null = null;
  private probing = false;

  constructor(
    private readonly threshold = 5,
    private readonly cooldownMs = 30_000,
    private readonly now: () => number = Date.now,
  ) {}

  /** True when a call may go ahead now. */
  allow(): boolean {
    if (this.openedAt === null) return true;
    if (this.now() - this.openedAt < this.cooldownMs) return false;
    if (this.probing) return false;
    this.probing = true;
    return true;
  }

  success(): void {
    this.failures = 0;
    this.openedAt = null;
    this.probing = false;
  }

  failure(): void {
    this.probing = false;
    this.failures += 1;
    if (this.failures >= this.threshold || this.openedAt !== null) this.openedAt = this.now();
  }

  get state(): 'CLOSED' | 'OPEN' {
    return this.openedAt === null ? 'CLOSED' : 'OPEN';
  }
}
