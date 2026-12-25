import { Injectable } from '@nestjs/common';

import type { FallbackReason } from './ai-fallback.js';

export interface AiSafetySnapshot {
  answers: { model: number; fallback: number; fixed: number };
  fallbackReasons: Record<string, number>;
  guardReasons: Record<string, number>;
  screens: { matched: number; notAssessed: number; byLevel: Record<string, number> };
}

export interface AiSafetyAlert {
  rule: 'GUARD_REJECTION_RATE_HIGH' | 'SCREEN_NOT_RUNNING';
  message: string;
}

/**
 * Counts of what the safety pipeline did (AI-080: safety failures): answers by source, why a model answer was replaced, which guard
 * reasons fired, and what the input screen found. In memory per process; numbers only, never a question, an answer or a person.
 */
@Injectable()
export class AiSafetyMetrics {
  private model = 0;
  private fallback = 0;
  private fixed = 0;
  private fallbackReasons: Record<string, number> = {};
  private guardReasons: Record<string, number> = {};
  private matched = 0;
  private notAssessed = 0;
  private byLevel: Record<string, number> = {};
  private noRules = 0;

  recordScreen(state: 'MATCHED' | 'NOT_ASSESSED', level: string | null, reasons: readonly string[]): void {
    if (state === 'MATCHED') {
      this.matched += 1;
      if (level) this.byLevel[level] = (this.byLevel[level] ?? 0) + 1;
    } else {
      this.notAssessed += 1;
      if (reasons.includes('NO_APPROVED_TEXT_RULES') || reasons.includes('CHECK_FAILED')) this.noRules += 1;
    }
  }

  recordAnswer(source: 'MODEL' | 'FALLBACK' | 'FIXED', fallbackReason: FallbackReason | null, guardReasons: readonly string[]): void {
    if (source === 'MODEL') this.model += 1;
    else if (source === 'FIXED') this.fixed += 1;
    else {
      this.fallback += 1;
      if (fallbackReason) this.fallbackReasons[fallbackReason] = (this.fallbackReasons[fallbackReason] ?? 0) + 1;
    }
    for (const reason of guardReasons) this.guardReasons[reason] = (this.guardReasons[reason] ?? 0) + 1;
  }

  snapshot(): AiSafetySnapshot {
    return {
      answers: { model: this.model, fallback: this.fallback, fixed: this.fixed },
      fallbackReasons: { ...this.fallbackReasons },
      guardReasons: { ...this.guardReasons },
      screens: { matched: this.matched, notAssessed: this.notAssessed, byLevel: { ...this.byLevel } },
    };
  }

  alerts(): AiSafetyAlert[] {
    const alerts: AiSafetyAlert[] = [];
    const rejected = this.fallbackReasons.GUARD_REJECTED ?? 0;
    const attempted = this.model + rejected;
    if (attempted >= 20 && rejected / attempted > 0.3) alerts.push({ rule: 'GUARD_REJECTION_RATE_HIGH', message: 'More than 30% of model answers were replaced by the safety guard' });
    const screens = this.matched + this.notAssessed;
    if (screens >= 20 && this.noRules / screens > 0.5) alerts.push({ rule: 'SCREEN_NOT_RUNNING', message: 'The urgent-symptom screen could not run for more than half of questions' });
    return alerts;
  }
}
