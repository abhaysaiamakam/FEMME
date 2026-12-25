import type { AiContext } from '../ai-orchestrator/ai-context.service.js';
import { provenanceLabel } from './ai-prompt.js';

/** A record an answer cited, as the screen needs it to link to the original (M13.4 D1). Built by FEMME from the context, never by a model. */
export interface CitedSource {
  token: string;
  kind: string;
  category: string | null;
  when: string | null;
  provenance: string;
  ref: { table: string; id: string };
}

export interface UsedSummary {
  used: Array<{ category: string; state: string; records: number; lastRecordedOn: string | null; awaitingConfirmation: number }>;
  leftOut: Array<{ category: string; reason: string }>;
  /** One plain sentence for the screen (AI-093): what was used and what was not. */
  text: string;
}

export function citedSources(context: AiContext, cited: readonly string[]): CitedSource[] {
  const facts = new Map(context.facts.map((fact) => [fact.token, fact]));
  return cited.flatMap((token) => {
    const fact = facts.get(token);
    return fact ? [{ token, kind: fact.domain, category: fact.category, when: fact.when, provenance: provenanceLabel(fact), ref: { table: fact.ref.table, id: fact.ref.id } }] : [];
  });
}

const name = (value: string): string => value.toLowerCase().replace(/_/g, ' ');

/** What the answer used and what it did not, from the context's own coverage (AI-093). */
export function usedSummary(context: AiContext): UsedSummary {
  const coverage = new Map(context.coverage.map((entry) => [entry.category, entry]));
  const used = context.categories.used.map((category) => {
    const entry = coverage.get(category);
    return { category, state: entry?.state ?? 'UNKNOWN', records: entry?.records ?? 0, lastRecordedOn: entry?.lastRecordedOn ?? null, awaitingConfirmation: entry?.awaitingConfirmation ?? 0 };
  });
  const leftOut = context.categories.leftOut.map((entry) => ({ category: entry.category, reason: entry.reason }));
  const usedText = used.length === 0 ? 'No records were used.' : `Used: ${used.map((entry) => `${name(entry.category)} (${entry.records} ${entry.records === 1 ? 'record' : 'records'}${entry.lastRecordedOn ? `, latest ${entry.lastRecordedOn}` : ''})`).join(', ')}.`;
  const leftText = leftOut.length === 0 ? '' : ` Not used: ${leftOut.map((entry) => `${name(entry.category)} (${name(entry.reason)})`).join(', ')}.`;
  return { used, leftOut, text: `${usedText}${leftText}` };
}
