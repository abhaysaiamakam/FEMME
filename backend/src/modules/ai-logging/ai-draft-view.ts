import { ACTION_KINDS, CLINICAL_KINDS, EFFECTS, FIELD_LABELS, KINDS, QUESTIONS, stillNeeded, toAsk, type DraftFields, type DraftKind } from './ai-log-kinds.js';

export type DraftStatus = 'PENDING' | 'CONFIRMED' | 'DISCARDED' | 'EXPIRED';

export interface DraftViewField {
  name: string;
  label: string;
  value: string | number | boolean | string[];
  /** The words of hers this value came from; null for a value she typed in an edit. */
  words: string | null;
}

/** What the app shows for a draft. Built by FEMME from the stored fields; no model words. */
export interface DraftView {
  id: string;
  kind: DraftKind;
  label: string;
  status: DraftStatus;
  revision: number;
  expiresAt: string;
  fields: DraftViewField[];
  /** What is still needed before she can confirm (field names). */
  missing: string[];
  /** The one thing FEMME asks next, in its own words; null when nothing more is asked. */
  question: string | null;
  canConfirm: boolean;
  /** Fixed: a draft is not a record. */
  notice: string;
  confirmed: { table: string; id: string } | null;
  /** The other kinds of record in her message that were not prepared. */
  alsoMentioned: DraftKind[];
  /** What FEMME tells her about what it left out, in its own words. */
  notices: string[];
  /** A clinical statement: shown with what it will change, and it needs a second, separate confirm. */
  clinical: boolean;
  /** An action on a reminder or a setting (M13.6): it runs only with the confirmation token the app issues to her for this draft. */
  action: boolean;
  /** What it will change in the app, in FEMME's words; null for an ordinary record. */
  effects: string | null;
  /** The first confirm of a clinical statement has been given; the next one writes it. */
  reviewed: boolean;
}

export const DRAFT_NOTICE = 'This is a draft. Nothing is saved until you confirm it.';

export interface StoredDraft {
  id: string;
  kind: DraftKind;
  fields: DraftFields;
  quotes: Record<string, string>;
  revision: number;
  status: DraftStatus;
  expiresAt: Date;
  confirmedTable: string | null;
  confirmedId: string | null;
}

const HIDDEN = new Set(['reviewed', 'skipped', 'asked', 'asking', 'alsoMentioned', 'referenceDay', 'candidates', 'targetId', 'notices']);

/** The field FEMME is waiting for an answer to, or null. */
export const askingOf = (fields: DraftFields): string | null => (typeof fields.asking === 'string' ? fields.asking : null);

export function viewOf(draft: StoredDraft): DraftView {
  const spec = KINDS[draft.kind];
  const missing = stillNeeded(draft.kind, draft.fields);
  const asking = draft.status === 'PENDING' ? askingOf(draft.fields) : null;
  const fields: DraftViewField[] = Object.entries(draft.fields)
    .filter(([name, value]) => !HIDDEN.has(name) && value !== null && value !== undefined && spec.fields[name])
    .map(([name, value]) => ({ name, label: FIELD_LABELS[name] ?? name, value: value as DraftViewField['value'], words: draft.quotes[name] ?? null }));
  return {
    id: draft.id,
    kind: draft.kind,
    label: spec.label,
    status: draft.status,
    revision: draft.revision,
    expiresAt: draft.expiresAt.toISOString(),
    fields,
    missing,
    question: asking ? (QUESTIONS[asking] ?? null) : null,
    canConfirm: draft.status === 'PENDING' && missing.length === 0,
    notice: DRAFT_NOTICE,
    confirmed: draft.confirmedTable && draft.confirmedId ? { table: draft.confirmedTable, id: draft.confirmedId } : null,
    alsoMentioned: Array.isArray(draft.fields.alsoMentioned) ? (draft.fields.alsoMentioned as DraftKind[]) : [],
    notices: Array.isArray(draft.fields.notices) ? (draft.fields.notices as string[]) : [],
    clinical: CLINICAL_KINDS.has(draft.kind),
    effects: CLINICAL_KINDS.has(draft.kind) || ACTION_KINDS.has(draft.kind) ? (EFFECTS[draft.kind] ?? null) : null,
    action: ACTION_KINDS.has(draft.kind),
    reviewed: draft.fields.reviewed === true,
  };
}

/** The next question for a draft, recorded so that no more than three are ever asked. */
export function nextQuestion(kind: DraftKind, fields: DraftFields): { fields: DraftFields; asking: string | null } {
  const asked = Array.isArray(fields.asked) ? (fields.asked as string[]) : [];
  const next = toAsk(kind, fields, asked)[0] ?? null;
  const updated: DraftFields = { ...fields };
  if (next) { updated.asked = [...asked, next]; updated.asking = next; } else delete updated.asking;
  return { fields: updated, asking: next };
}

/** What FEMME says beneath one or several drafts from one message: fixed words, the values as she said them, the question if there is one. */
export function draftsReply(views: readonly DraftView[]): string {
  const block = (view: DraftView) => `${view.label}\n${view.fields.map((field) => `${field.label}: ${Array.isArray(field.value) ? field.value.join(', ') : typeof field.value === 'boolean' ? (field.value ? 'yes' : 'no') : field.value}${field.words ? ` (you said "${field.words}")` : ''}`).join('\n')}`;
  const parts = [`Here is what I understood from what you wrote. ${DRAFT_NOTICE}`, ...views.map(block)];
  for (const effect of views.flatMap((view) => (view.effects ? [view.effects] : []))) parts.push(`What this will change: ${effect}`);
  for (const notice of [...new Set(views.flatMap((view) => view.notices))]) parts.push(notice);
  if (views.some((view) => view.alsoMentioned.length > 0)) parts.push('You mentioned more than I could prepare in one go. Tell me the rest separately.');
  const asking = views.find((view) => view.question);
  if (asking) parts.push(asking.question!);
  else if (views.some((view) => view.missing.length > 0)) parts.push('Something is still needed before one of these can be saved. You can add it yourself in the entry.');
  else if (views.some((view) => view.clinical)) parts.push(views.find((view) => view.clinical)!.reviewed ? 'You have reviewed this. Confirm again to save it, or change or discard it.' : 'Please read what this will change. It needs two confirms: the first marks it as reviewed, the second saves it.');
  else parts.push(views.length > 1 ? 'If these are right, confirm each one to save it. You can also change or discard any of them.' : 'If this is right, confirm it to save it. You can also change it or discard it.');
  return parts.join('\n\n');
}

export const draftReply = (view: DraftView): string => draftsReply([view]);
