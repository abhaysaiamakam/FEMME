import { Injectable } from '@nestjs/common';

export type AiOutcome = 'OK' | 'UNAVAILABLE' | 'TIMEOUT' | 'CONSENT_REFUSED' | 'PAYLOAD_REFUSED' | 'BREAKER_OPEN' | 'BUDGET_REFUSED';

const BUCKETS_MS = [100, 250, 500, 1000, 2500, 5000, 10_000] as const;

export interface AiMetricsSnapshot {
  calls: Record<AiOutcome, number>;
  latencyBucketsMs: Record<string, number>;
  p95LatencyMs: number | null;
  inputTokens: number;
  outputTokens: number;
  redactions: number;
  breaker: 'CLOSED' | 'OPEN';
}

/**
 * Counts and timings of AI calls: how many, how they ended, how long, how many tokens (cost) (AI-080, OPS-023). In memory per process,
 * never a conversation, a prompt, an identifier or a user: only numbers. Staff read them through the monitoring route; persistent
 * metrics and alert delivery arrive with the platform metrics work (M6.5).
 */
@Injectable()
export class AiMetrics {
  private calls: Record<AiOutcome, number> = { OK: 0, UNAVAILABLE: 0, TIMEOUT: 0, CONSENT_REFUSED: 0, PAYLOAD_REFUSED: 0, BREAKER_OPEN: 0, BUDGET_REFUSED: 0 };
  private buckets: number[] = Array.from({ length: BUCKETS_MS.length + 1 }, () => 0);
  private input = 0;
  private output = 0;
  private redacted = 0;

  record(outcome: AiOutcome, latencyMs: number | null, usage?: { inputTokens: number; outputTokens: number; redactions: number }): void {
    this.calls[outcome] += 1;
    if (latencyMs !== null) {
      const index = BUCKETS_MS.findIndex((limit) => latencyMs <= limit);
      this.buckets[index === -1 ? BUCKETS_MS.length : index] += 1;
    }
    if (usage) {
      this.input += usage.inputTokens;
      this.output += usage.outputTokens;
      this.redacted += usage.redactions;
    }
  }

  snapshot(breaker: 'CLOSED' | 'OPEN'): AiMetricsSnapshot {
    const timed = this.buckets.reduce((a, b) => a + b, 0);
    let p95: number | null = null;
    if (timed > 0) {
      let seen = 0;
      for (let i = 0; i < this.buckets.length; i += 1) {
        seen += this.buckets[i];
        if (seen >= timed * 0.95) {
          p95 = i < BUCKETS_MS.length ? BUCKETS_MS[i] : BUCKETS_MS[BUCKETS_MS.length - 1] * 2;
          break;
        }
      }
    }
    const latencyBucketsMs: Record<string, number> = {};
    BUCKETS_MS.forEach((limit, i) => (latencyBucketsMs[`<=${limit}`] = this.buckets[i]));
    latencyBucketsMs['>10000'] = this.buckets[BUCKETS_MS.length];
    return { calls: { ...this.calls }, latencyBucketsMs, p95LatencyMs: p95, inputTokens: this.input, outputTokens: this.output, redactions: this.redacted, breaker };
  }
}

export interface AiAlert {
  rule: 'AVAILABILITY_BELOW_95' | 'BREAKER_OPEN' | 'P95_LATENCY_ABOVE_8S';
  message: string;
}

/** Alert rules as data (OPS-023): evaluated here, delivered by whatever the platform metrics work adds. */
export function evaluateAlerts(snapshot: AiMetricsSnapshot): AiAlert[] {
  const alerts: AiAlert[] = [];
  const attempted = snapshot.calls.OK + snapshot.calls.UNAVAILABLE + snapshot.calls.TIMEOUT;
  if (attempted >= 20 && snapshot.calls.OK / attempted < 0.95) alerts.push({ rule: 'AVAILABILITY_BELOW_95', message: 'Fewer than 95% of provider calls succeeded' });
  if (snapshot.breaker === 'OPEN') alerts.push({ rule: 'BREAKER_OPEN', message: 'The provider is being skipped after repeated failures' });
  if (snapshot.p95LatencyMs !== null && snapshot.p95LatencyMs > 8000) alerts.push({ rule: 'P95_LATENCY_ABOVE_8S', message: 'The slowest 5% of calls took over 8 seconds' });
  return alerts;
}
