import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import type { ProviderKey } from './ai-provider.js';

/** US dollars per million tokens (input, output) as published for each model (Anthropic pricing page, 2026-12-20). */
export const PRICES_PER_MTOK: Readonly<Record<string, readonly [number, number]>> = {
  'claude-haiku-5-5': [0.1, 0.5],
  'claude-sonnet-5-5': [2, 10],
  'claude-opus-5-5': [4, 20],
  'claude-fable-5-2': [8, 40],
};
/** A model not in the table is charged at the dearest known price, so the cap can only err on the side of stopping early. */
const DEAREST: readonly [number, number] = [8, 40];
/** Used when a paid provider is chosen and no budget is set, so a forgotten setting cannot spend without limit. */
export const DEFAULT_BUDGET_USD = 3;
/** Characters per token assumed when counting a prompt before sending it: low on purpose (Telugu and Kannada use many tokens per character). */
const CHARACTERS_PER_TOKEN = 2;
const WARN_AT = 0.8;

export interface BudgetSnapshot {
  limitUsd: number;
  spentUsd: number;
  remainingUsd: number;
  calls: number;
}

interface Ledger {
  spentUsd: number;
  calls: number;
}

/**
 * A hard spending cap for a paid model, kept across restarts in a small file (so no database change). Before each call the worst-case
 * cost (the prompt as sent plus the whole output allowance) is set aside; if it would pass the cap the call is refused and FEMME
 * falls back to her plain records. After the call the real cost, from the tokens the provider reports, replaces the set-aside amount.
 * It holds no content, only two numbers. One process at a time: two servers sharing one file could together pass the cap.
 */
export class AiBudget {
  private spent = 0;
  private calls = 0;
  private reserved = 0;
  private warned = false;

  constructor(
    readonly limitUsd: number,
    private readonly price: readonly [number, number],
    private readonly file: string | null,
  ) {
    const saved = file ? readLedger(file) : null;
    if (saved) {
      this.spent = saved.spentUsd;
      this.calls = saved.calls;
    }
  }

  /** Sets aside the worst case for one call. Returns a release function, or null when the cap would be passed. */
  reserve(promptCharacters: number, maxOutputTokens: number): ((actual?: { inputTokens: number; outputTokens: number }) => void) | null {
    const worst = this.cost(Math.ceil(promptCharacters / CHARACTERS_PER_TOKEN), maxOutputTokens);
    if (this.spent + this.reserved + worst > this.limitUsd) return null;
    this.reserved += worst;
    let done = false;
    return (actual) => {
      if (done) return;
      done = true;
      this.reserved = Math.max(0, this.reserved - worst);
      // a call that failed after being sent may still have been charged: count the worst case unless the provider said otherwise
      this.spent += actual ? this.cost(actual.inputTokens, actual.outputTokens) : 0;
      if (actual) this.calls += 1;
      this.save();
      if (!this.warned && this.spent >= this.limitUsd * WARN_AT) {
        this.warned = true;
        console.warn(`[AiBudget] ${Math.round((this.spent / this.limitUsd) * 100)}% of the AI spending cap is used`);
      }
    };
  }

  snapshot(): BudgetSnapshot {
    const round = (value: number) => Math.round(value * 100_000_000) / 100_000_000;
    return { limitUsd: this.limitUsd, spentUsd: round(this.spent), remainingUsd: round(Math.max(0, this.limitUsd - this.spent)), calls: this.calls };
  }

  private cost(inputTokens: number, outputTokens: number): number {
    return (inputTokens * this.price[0] + outputTokens * this.price[1]) / 1_000_000;
  }

  private save(): void {
    if (!this.file) return;
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      const temporary = `${this.file}.tmp`;
      writeFileSync(temporary, JSON.stringify({ spentUsd: this.spent, calls: this.calls }));
      renameSync(temporary, this.file);
    } catch {
      // the in-memory total still protects this run; a file that cannot be written must not break an answer
    }
  }
}

function readLedger(file: string): Ledger | null {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8')) as Partial<Ledger>;
    return typeof value.spentUsd === 'number' && value.spentUsd >= 0 && typeof value.calls === 'number' ? { spentUsd: value.spentUsd, calls: value.calls } : null;
  } catch {
    return null;
  }
}

/**
 * The cap for the chosen provider, or null when none applies (a free local model, or no provider). A paid provider always gets one:
 * FEMME_AI_BUDGET_USD, else {@link DEFAULT_BUDGET_USD}. FEMME_AI_PRICE_INPUT_PER_MTOK and FEMME_AI_PRICE_OUTPUT_PER_MTOK override the table.
 */
export function resolveBudget(provider: ProviderKey, env: NodeJS.ProcessEnv = process.env): AiBudget | null {
  if (provider !== 'claude') return null;
  const asked = Number(env.FEMME_AI_BUDGET_USD);
  const limit = env.FEMME_AI_BUDGET_USD !== undefined && Number.isFinite(asked) && asked > 0 ? asked : DEFAULT_BUDGET_USD;
  const model = (env.FEMME_AI_MODEL ?? '').trim();
  const input = Number(env.FEMME_AI_PRICE_INPUT_PER_MTOK);
  const output = Number(env.FEMME_AI_PRICE_OUTPUT_PER_MTOK);
  const price: readonly [number, number] =
    Number.isFinite(input) && Number.isFinite(output) && input > 0 && output > 0 ? [input, output] : (PRICES_PER_MTOK[model] ?? DEAREST);
  const file = env.FEMME_AI_BUDGET_FILE?.trim() || '.ai-budget.json';
  return new AiBudget(limit, price, file);
}
