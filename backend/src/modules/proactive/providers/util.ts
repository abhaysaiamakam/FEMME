import { buildCandidate, type Candidate, type CandidateInput } from '../candidate.js';
import type { SensitivityTag } from '../proactive-kinds.js';
import type { TopicCode } from '../copy/templates.js';
import type { RefState } from '../policy/support.js';
import type { SupportRef } from '../candidate.js';

export const DAY_MS = 86_400_000;

/** Whole days from an earlier instant to a later one, never negative. */
export const daysBetween = (from: Date, to: Date): number => Math.max(0, Math.floor((to.getTime() - from.getTime()) / DAY_MS));

export const isoDate = (date: Date): string => date.toISOString().slice(0, 10);

/** A date as the records report it ("2027-03-01", a partial "2027-03", or an instant) as a day, or null when only a month or a year is known. */
export function dayOf(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    const date = new Date(value.length === 10 ? `${value}T00:00:00.000Z` : value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

/** The day inside a record's declared-date view `{ value, precision }`; only an exact day counts as a day. */
export function viewDay(view: unknown): Date | null {
  if (!view || typeof view !== 'object') return null;
  const { value, precision } = view as { value?: unknown; precision?: unknown };
  if (precision !== 'DAY' && precision !== 'DATETIME') return null;
  return dayOf(value);
}

/** A candidate that is built only when it can be: a provider never lets one bad record stop the others. */
export function tryBuild(input: CandidateInput): Candidate | null {
  try {
    return buildCandidate(input);
  } catch {
    return null;
  }
}

/** Topic words for what a finding is about, by the words in its subject key; never read from her text. */
export function topicOf(subject: string): TopicCode {
  const s = subject.toLowerCase();
  if (/migraine|headache/.test(s)) return 'MIGRAINE';
  if (/sleep/.test(s)) return 'SLEEP';
  if (/thyroid|tsh/.test(s)) return 'THYROID';
  if (/mood|pmdd|anxiety|depress/.test(s)) return 'MOOD';
  if (/pain|endometri|adenomy|cramp/.test(s)) return 'PAIN';
  if (/fertile|ovulat/.test(s)) return 'FERTILE_WINDOW';
  if (/period|bleed|menstru/.test(s)) return 'PERIOD';
  if (/cycle|luteal|follicular/.test(s)) return 'CYCLE';
  if (/medic|drug/.test(s)) return 'MEDICINES';
  if (/lab|test/.test(s)) return 'LAB_REPORT';
  if (/symptom/.test(s)) return 'SYMPTOMS';
  return 'RECORDS';
}

export function sensitivityOf(subject: string): SensitivityTag[] {
  const s = subject.toLowerCase();
  const tags: SensitivityTag[] = [];
  if (/pregnan|trimester|antenatal/.test(s)) tags.push('PREGNANCY');
  if (/fertil|ovulat|conceiv|trying/.test(s)) tags.push('FERTILITY');
  if (/mood|pmdd|anxiety|depress/.test(s)) tags.push('MOOD');
  if (/postpartum|lactation|breastfeed/.test(s)) tags.push('POSTPARTUM');
  return tags;
}

/** The state of a set of references that a list of a woman's current records can answer: found and unchanged, found and changed, or gone. */
export function statesFromList(support: readonly SupportRef[], type: SupportRef['type'], current: ReadonlyMap<string, { revision?: number; open?: boolean }>, requireOpen = false): Map<string, RefState> {
  const out = new Map<string, RefState>();
  for (const ref of support) {
    if (ref.type !== type) continue;
    const found = current.get(ref.id);
    const key = `${ref.type}:${ref.id}`;
    if (!found) out.set(key, { status: 'DELETED' });
    else if (requireOpen && found.open === false) out.set(key, { status: 'EDITED', revision: found.revision });
    else out.set(key, { status: 'CURRENT', revision: found.revision });
  }
  return out;
}
