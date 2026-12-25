import { createHash } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';
import { UnrecoverableError } from 'bullmq';

import { CircuitBreaker, CircuitOpenError } from './circuit-breaker.js';

export class IntelligenceUnavailableError extends Error {
  constructor(reason: string) {
    super(`INTELLIGENCE_SERVICE_UNAVAILABLE_${reason}`);
    this.name = 'IntelligenceUnavailableError';
  }
}

export interface IntelligenceClientOptions {
  timeoutMs: number;
  /** Total attempts including the first. */
  attempts: number;
  backoffMs: readonly number[];
  breakerThreshold: number;
  breakerOpenMs: number;
  maxResponseBytes: number;
}

export const DEFAULT_CLIENT_OPTIONS: IntelligenceClientOptions = {
  timeoutMs: 20_000,
  attempts: 3,
  backoffMs: [250, 1_000],
  breakerThreshold: 5,
  breakerOpenMs: 30_000,
  maxResponseBytes: 512 * 1024,
};

export interface IntelligenceCall {
  path: string;
  /** The exact bytes to send; the caller hashes the same bytes to check the service's integrity echo. */
  body: Buffer;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
export const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');

/**
 * The backend's only door to the intelligence service for analyses (M7.2). It sends one JSON request with the
 * service token, bounds the wait, retries only what may succeed on a retry (network errors, 429 and 5xx), stops
 * hammering a dead service (circuit breaker), reads at most a bounded response, and returns parsed JSON for the
 * caller to validate strictly. A 4xx other than 429 is the caller's bug: it is never retried and is unrecoverable.
 * Neither the request nor the response is ever logged.
 */
@Injectable()
export class IntelligenceClient {
  private readonly logger = new Logger(IntelligenceClient.name);
  private readonly breaker: CircuitBreaker;

  constructor(
    private readonly options: IntelligenceClientOptions = DEFAULT_CLIENT_OPTIONS,
    private readonly pause: (ms: number) => Promise<void> = sleep,
    private readonly fetcher: typeof fetch = (input, init) => fetch(input, init),
    now: () => number = Date.now,
  ) {
    this.breaker = new CircuitBreaker(options.breakerThreshold, options.breakerOpenMs, now);
  }

  get circuit() {
    return this.breaker.state;
  }

  private endpoint(path: string): URL {
    const baseUrl = process.env.FEMME_INTELLIGENCE_URL;
    if (!baseUrl) throw new Error('INTELLIGENCE_SERVICE_CONFIGURATION_MISSING');
    try {
      const base = new URL(baseUrl);
      if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
        throw new Error('invalid');
      }
      return new URL(path, base);
    } catch {
      throw new Error('INTELLIGENCE_SERVICE_URL_INVALID');
    }
  }

  async postJson(call: IntelligenceCall): Promise<unknown> {
    const token = process.env.FEMME_INTELLIGENCE_TOKEN;
    if (!token) throw new Error('INTELLIGENCE_SERVICE_CONFIGURATION_MISSING');
    const url = this.endpoint(call.path);

    let lastError: Error = new IntelligenceUnavailableError('NO_ATTEMPT');
    for (let attempt = 1; attempt <= this.options.attempts; attempt += 1) {
      try {
        this.breaker.acquire();
      } catch (error) {
        if (error instanceof CircuitOpenError) throw new IntelligenceUnavailableError('CIRCUIT_OPEN');
        throw error;
      }

      try {
        const response = await this.fetcher(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Femme-Service-Token': token },
          body: new Uint8Array(call.body),
          redirect: 'error',
          signal: AbortSignal.timeout(this.options.timeoutMs),
        });

        if (response.status === 429 || response.status >= 500) {
          throw new IntelligenceUnavailableError(String(response.status));
        }
        if (!response.ok) {
          // The service answered: it is healthy, our request is wrong. Never retried.
          this.breaker.succeed();
          throw new UnrecoverableError(`INTELLIGENCE_SERVICE_REJECTED_${response.status}`);
        }

        const parsed = await this.readBounded(response);
        this.breaker.succeed();
        return parsed;
      } catch (error) {
        if (error instanceof UnrecoverableError) throw error;
        this.breaker.fail();
        lastError = error instanceof IntelligenceUnavailableError ? error : new IntelligenceUnavailableError('NETWORK');
        this.logger.warn({ msg: 'intelligence call failed', attempt, of: this.options.attempts, error: lastError.message, circuit: this.breaker.state });
        if (attempt < this.options.attempts) await this.pause(this.options.backoffMs[Math.min(attempt - 1, this.options.backoffMs.length - 1)] ?? 0);
      }
    }
    throw lastError;
  }

  private async readBounded(response: Response): Promise<unknown> {
    const type = response.headers.get('content-type')?.toLowerCase() ?? '';
    if (!type.startsWith('application/json')) throw new UnrecoverableError('INTELLIGENCE_RESPONSE_NOT_JSON');
    const declared = Number(response.headers.get('content-length') ?? 0);
    if (declared > this.options.maxResponseBytes) throw new UnrecoverableError('INTELLIGENCE_RESPONSE_TOO_LARGE');

    const reader = response.body?.getReader();
    if (!reader) throw new UnrecoverableError('INTELLIGENCE_RESPONSE_EMPTY');
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > this.options.maxResponseBytes) {
        await reader.cancel();
        throw new UnrecoverableError('INTELLIGENCE_RESPONSE_TOO_LARGE');
      }
      chunks.push(value);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
    } catch {
      throw new UnrecoverableError('INTELLIGENCE_RESPONSE_NOT_JSON');
    }
  }
}
