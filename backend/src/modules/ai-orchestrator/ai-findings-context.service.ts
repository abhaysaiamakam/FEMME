import { Injectable } from '@nestjs/common';

import type { AiCategory } from '../../generated/prisma/client.js';
import { ConsentService } from '../consent/consent.service.js';
import { CONSENT_PURPOSES, type ConsentPurposeDefinition } from '../consent/consent-purposes.js';
import type { EstimateRow } from '../cycle-calendar/calendar-assembly.js';
import { FindingsReadService, type FindingView } from '../findings/findings-read.service.js';
import { CYCLE_PREDICTION_ANALYSIS_KEY } from '../reproductive-analysis/cycle-prediction.analysis.js';
import { FERTILITY_ANALYSIS_KEY } from '../reproductive-analysis/fertility-estimate.analysis.js';
import { dataText, type AiFact } from './ai-facts.js';
import { categoryOfInputTable } from './ai-category-registry.js';

export type FindingDropReason = 'NOT_CURRENT' | 'PURPOSE_WITHDRAWN' | 'CONSENT_NOT_CURRENT' | 'UNMAPPED_INPUT' | 'CATEGORY_NOT_USED';

export interface FindingsContext {
  facts: Array<Omit<AiFact, 'token'>>;
  dropped: Array<{ findingId: string; reason: FindingDropReason }>;
  /** The current cycle estimates among the findings she permits, in the form the cycle calendar's own rules read (amendment 1, D19). */
  estimates: EstimateRow[];
}

const DAY_TEXT = /^\d{4}-\d{2}-\d{2}$/;
const day = (value: unknown): string | null => (typeof value === 'string' && DAY_TEXT.test(value) ? value : null);
const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/** The estimates a current cycle-prediction or fertility-estimate finding states, as the calendar reads them. */
export function estimatesOf(view: FindingView): EstimateRow[] {
  const result = record(view.result);
  const base = { findingId: view.id, findingStatus: 'CURRENT' as const, engineVersion: typeof result.engineVersion === 'string' ? result.engineVersion : null, staleSince: null };
  const rows: EstimateRow[] = [];
  if (view.analysisKey === CYCLE_PREDICTION_ANALYSIS_KEY) {
    const date = day(result.predictedDate);
    const first = Array.isArray(result.intervals) ? record(result.intervals[0]) : {};
    if (date) rows.push({ ...base, type: 'NEXT_PERIOD', date, lower: day(first.lower), upper: day(first.upper) });
  } else if (view.analysisKey === FERTILITY_ANALYSIS_KEY) {
    const ovulation = day(record(result.ovulation).date);
    const window = record(result.fertileWindow);
    const start = day(record(window.start).date);
    const end = day(record(window.end).date);
    if (ovulation) rows.push({ ...base, type: 'OVULATION', date: ovulation, lower: null, upper: null });
    if (start) rows.push({ ...base, type: 'FERTILE_WINDOW_START', date: start, lower: null, upper: null });
    if (end) rows.push({ ...base, type: 'FERTILE_WINDOW_END', date: end, lower: null, upper: null });
  }
  return rows;
}

const MAX_FINDINGS = 12;
const MAX_RESULT_CHARACTERS = 400;

/** The scalar parts of a stored result as short "name value" pairs: numbers, flags and short words only, two levels deep. */
export function resultText(result: unknown): string {
  const pairs: string[] = [];
  const scalar = (value: unknown): string | null => (typeof value === 'number' && Number.isFinite(value) ? String(Math.round(value * 1000) / 1000) : typeof value === 'boolean' ? (value ? 'yes' : 'no') : typeof value === 'string' && value.length > 0 ? dataText(value) : null);
  const walk = (value: unknown, path: string, depth: number) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      const text = scalar(value);
      if (text !== null && path) pairs.push(`${path} ${text}`);
      return;
    }
    if (depth > 2) return;
    for (const [key, inner] of Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))) {
      if (Array.isArray(inner)) {
        const items = inner.slice(0, 8).map(scalar).filter((item): item is string => item !== null);
        if (items.length > 0) pairs.push(`${dataText(key)} ${items.join(', ')}`);
      } else walk(inner, path ? `${path} ${dataText(key)}` : dataText(key), depth + 1);
    }
  };
  walk(result, '', 0);
  const joined = pairs.join('; ');
  return joined.length > MAX_RESULT_CHARACTERS ? `${joined.slice(0, MAX_RESULT_CHARACTERS - 1)}…` : joined;
}

/**
 * Her stored findings as facts, for the kinds of records FEMME AI may use (M13.2 plan D8). A finding is used only while it is current, its
 * purpose has not been withdrawn, her consent for that purpose is in force, and **every** kind of record it rests on is one FEMME AI used
 * for this request: permissions win. A finding that rests on a table of an unknown kind is never used. It carries its rule versions.
 */
@Injectable()
export class AiFindingsContext {
  constructor(
    private readonly findings: FindingsReadService,
    private readonly consent: ConsentService,
  ) {}

  private async consentInForce(userId: string, purposeKey: string): Promise<boolean> {
    const purpose = (CONSENT_PURPOSES as Record<string, ConsentPurposeDefinition | undefined>)[purposeKey];
    // a purpose this registry does not know cannot be shown to be in force
    return purpose ? (await this.consent.checkConsent(userId, purpose.consentType, purpose.key)).authorized : false;
  }

  async facts(userId: string, used: readonly AiCategory[]): Promise<FindingsContext> {
    const usedSet = new Set(used);
    const dropped: FindingsContext['dropped'] = [];
    const facts: FindingsContext['facts'] = [];
    const estimates: EstimateRow[] = [];
    for (const view of await this.findings.list(userId, { take: 100 })) {
      const reason = await this.refusal(userId, view, usedSet);
      if (reason) {
        dropped.push({ findingId: view.id, reason });
        continue;
      }
      estimates.push(...estimatesOf(view));
      if (facts.length >= MAX_FINDINGS) continue;
      facts.push(this.fact(view));
    }
    return { facts, dropped, estimates };
  }

  private async refusal(userId: string, view: FindingView, used: ReadonlySet<AiCategory>): Promise<FindingDropReason | null> {
    if (!view.current) return 'NOT_CURRENT';
    if (view.permissionWithdrawn) return 'PURPOSE_WITHDRAWN';
    if (!(await this.consentInForce(userId, view.consentPurpose))) return 'CONSENT_NOT_CURRENT';
    const categories = view.inputs.map((input) => categoryOfInputTable(input.recordTable));
    if (categories.some((category) => category === null)) return 'UNMAPPED_INPUT';
    if (categories.some((category) => !used.has(category!))) return 'CATEGORY_NOT_USED';
    return null;
  }

  private fact(view: FindingView): Omit<AiFact, 'token'> {
    const categories = [...new Set(view.inputs.map((input) => categoryOfInputTable(input.recordTable)!))].sort();
    const outcome = view.outcome.toLowerCase().replace(/_/g, ' ');
    const parts = [outcome];
    const result = resultText(view.result);
    if (result) parts.push(result);
    if (view.insufficientReasons.length > 0) parts.push(`not enough information: ${view.insufficientReasons.map((reason) => reason.toLowerCase().replace(/_/g, ' ')).join(', ')}`);
    if (view.limitations.length > 0) parts.push(`limits: ${view.limitations.slice(0, 3).map(dataText).join(' | ')}`);
    return {
      category: categories[0] ?? null,
      categories,
      origin: 'FINDING',
      rank: 1,
      domain: view.analysisKey,
      kind: view.findingType,
      text: `Finding ${dataText(view.analysisKey)} / ${dataText(view.findingType)} (${dataText(view.subjectKey) || 'overall'}): ${parts.join('; ')}`,
      when: view.computedAt.slice(0, 10),
      ref: { table: 'Finding', id: view.id, revision: null },
      provenance: view.provenance,
      rules: view.rules.map((rule) => `${rule.key}@${rule.version}`),
      flags: [],
    };
  }
}
