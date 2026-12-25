import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { AiBudget, DEFAULT_BUDGET_USD, resolveBudget } from '../ai-budget.js';
import { AiGateway } from '../ai-gateway.service.js';
import { AiMetrics } from '../ai-metrics.service.js';
import { AiFailure, type AiProvider } from '../ai-provider.js';
import { CircuitBreaker } from '../circuit-breaker.js';

const HAIKU: readonly [number, number] = [0.1, 0.5];

describe('the AI spending cap', () => {
  it('sets the worst case aside, refuses a call that would pass the cap and replaces the worst case with the real cost', () => {
    const budget = new AiBudget(0.001, HAIKU, null);
    // 4000 characters is 2000 tokens at the low estimate; 2000 in + 1000 out costs 0.0002 + 0.0005 = 0.0007
    const first = budget.reserve(4000, 1000);
    expect(first).not.toBeNull();
    expect(budget.reserve(4000, 1000)).toBeNull(); // 0.0007 + 0.0007 > 0.001
    first!({ inputTokens: 1000, outputTokens: 100 }); // really 0.0001 + 0.00005
    expect(budget.snapshot().spentUsd).toBeCloseTo(0.00015, 6);
    expect(budget.reserve(4000, 1000)).not.toBeNull(); // room again
  });

  it('counts a settled call once, however often it is settled', () => {
    const budget = new AiBudget(1, HAIKU, null);
    const done = budget.reserve(100, 10)!;
    done({ inputTokens: 1_000_000, outputTokens: 0 });
    done({ inputTokens: 1_000_000, outputTokens: 0 });
    expect(budget.snapshot()).toMatchObject({ spentUsd: 0.1, calls: 1 });
  });

  it('remembers the total across restarts, and a damaged ledger starts again from zero rather than blocking', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'femme-budget-'));
    const file = join(dir, 'ledger.json');
    const one = new AiBudget(5, HAIKU, file);
    one.reserve(100, 10)!({ inputTokens: 2_000_000, outputTokens: 0 });
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ spentUsd: 0.2, calls: 1 });
    expect(new AiBudget(5, HAIKU, file).snapshot().spentUsd).toBe(0.2);
    expect(existsSync(`${file}.tmp`)).toBe(false);
    const { writeFileSync } = await import('node:fs');
    writeFileSync(file, 'not json');
    expect(new AiBudget(5, HAIKU, file).snapshot().spentUsd).toBe(0);
  });

  it('applies to the paid provider only, defaults to a small cap, and charges an unknown model at the dearest price', () => {
    expect(resolveBudget('ollama', {} as never)).toBeNull();
    expect(resolveBudget('disabled', {} as never)).toBeNull();
    expect(resolveBudget('claude', { FEMME_AI_MODEL: 'claude-haiku-5-5', FEMME_AI_BUDGET_FILE: join(tmpdir(), 'a-b-c.json') } as never)!.snapshot().limitUsd).toBe(DEFAULT_BUDGET_USD);
    expect(resolveBudget('claude', { FEMME_AI_BUDGET_USD: 'nonsense' } as never)!.snapshot().limitUsd).toBe(DEFAULT_BUDGET_USD);
    expect(resolveBudget('claude', { FEMME_AI_BUDGET_USD: '1.5' } as never)!.snapshot().limitUsd).toBe(1.5);
    const unknown = resolveBudget('claude', { FEMME_AI_MODEL: 'something-new', FEMME_AI_BUDGET_USD: '1', FEMME_AI_BUDGET_FILE: join(mkdtempSync(join(tmpdir(), 'b-')), 'l.json') } as never)!;
    unknown.reserve(10, 1)!({ inputTokens: 1_000_000, outputTokens: 0 });
    expect(unknown.snapshot().spentUsd).toBe(8);
    const haiku = resolveBudget('claude', { FEMME_AI_MODEL: 'claude-haiku-5-5', FEMME_AI_BUDGET_USD: '1', FEMME_AI_BUDGET_FILE: join(mkdtempSync(join(tmpdir(), 'c-')), 'l.json') } as never)!;
    haiku.reserve(10, 1)!({ inputTokens: 1_000_000, outputTokens: 1_000_000 });
    expect(haiku.snapshot().spentUsd).toBeCloseTo(0.6, 6);
  });
});

describe('the gateway under a spending cap', () => {
  const make = (budget: AiBudget, provider: AiProvider) =>
    new AiGateway(provider, new CircuitBreaker(), new AiMetrics(), { checkConsent: async () => ({ authorized: true }) } as never, { record: async () => undefined } as never, {} as never, budget);
  const counting = () => {
    const state = { calls: 0 };
    const provider: AiProvider = {
      key: 'claude',
      terms: { retention: 'ZERO', training: 'NEVER', region: 'X', realData: false },
      generate: async () => { state.calls += 1; return { text: 'ok', inputTokens: 1000, outputTokens: 100, model: 'm' }; },
      deleteVendorData: async () => 'NOTHING_STORED',
    };
    return { state, provider };
  };
  const request = { system: 'S', messages: [{ role: 'user' as const, content: 'hello' }], maxOutputTokens: 600 };

  it('stops calling the model once the cap is reached, shows it as unavailable, and never trips the breaker', async () => {
    const { state, provider } = counting();
    const budget = new AiBudget(0.0005, HAIKU, null);
    const gateway = make(budget, provider);
    await gateway.complete('u', request); // worst case 0.0003 + tiny, real cost 0.00015
    await gateway.complete('u', request);
    await expect(gateway.complete('u', request)).rejects.toMatchObject({ code: 'AI_UNAVAILABLE', status: 503 });
    expect(state.calls).toBe(2);
    expect(gateway.snapshot().calls.BUDGET_REFUSED).toBe(1);
    expect(gateway.snapshot().breaker).toBe('CLOSED');
    expect(gateway.snapshot().budget).toMatchObject({ limitUsd: 0.0005, calls: 2 });
  });

  it('counts a timed-out call for its prompt and a plainly failed call for nothing', async () => {
    const budget = new AiBudget(1, HAIKU, null);
    const timeout: AiProvider = { key: 'claude', terms: { retention: 'ZERO', training: 'NEVER', region: 'X', realData: false }, generate: async () => { throw new AiFailure('AI_TIMEOUT', 504); }, deleteVendorData: async () => 'NOTHING_STORED' };
    await expect(make(budget, timeout).complete('u', request)).rejects.toMatchObject({ code: 'AI_TIMEOUT' });
    expect(budget.snapshot().spentUsd).toBeGreaterThan(0);
    const after = budget.snapshot().spentUsd;
    const broken: AiProvider = { ...timeout, generate: async () => { throw new AiFailure('AI_UNAVAILABLE', 503); } };
    await expect(make(budget, broken).complete('u', request)).rejects.toMatchObject({ code: 'AI_UNAVAILABLE' });
    expect(budget.snapshot().spentUsd).toBe(after);
  });

  it('is unchanged when there is no cap (a free or disabled provider)', async () => {
    const { state, provider } = counting();
    const gateway = new AiGateway(provider, new CircuitBreaker(), new AiMetrics(), { checkConsent: async () => ({ authorized: true }) } as never, { record: async () => undefined } as never, {} as never);
    await gateway.complete('u', request);
    expect(state.calls).toBe(1);
    expect(gateway.snapshot().budget).toBeNull();
  });
});
