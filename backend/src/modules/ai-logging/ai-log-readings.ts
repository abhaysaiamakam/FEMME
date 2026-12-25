import { groundProposals, mergeReadings, type Proposal } from './ai-log-extraction.js';
import { CONFIRMABLE, stillNeeded, toAsk } from './ai-log-kinds.js';
import { QUESTION_START, readStatement, type ReadDraft, type ReaderContext } from './ai-log-reader.js';
import { findTimes } from './ai-log-time.js';

/** A message holds at most this many entries (a bad night and a headache and a drink). */
export const MAX_PER_MESSAGE = 3;
/** A message of this many words or fewer that the reader finished is not sent to a model. */
export const SHORT_STATEMENT_WORDS = 10;

const isReference = (rules: ReadDraft | null): boolean => rules !== null && (rules.kind === 'SYMPTOM_UPDATE' || rules.kind === 'PERIOD_END' || rules.kind === 'CORRECTION');

/**
 * Whether a model is asked to point at her words. Not for a question, not for something that changes a record she has, and not for a short
 * message the reader finished: a longer one may hold more than one thing.
 */
export function needsModel(text: string, rules: ReadDraft | null): boolean {
  const mayAsk = !text.includes('?') && !QUESTION_START.test(text) && text.trim().split(/\s+/).length >= 3 && text.length <= 2000;
  const finished = rules !== null && !isReference(rules) && stillNeeded(rules.kind, rules.fields).length === 0 && toAsk(rules.kind, rules.fields).length === 0 && rules.alsoMentioned.length === 0 && text.trim().split(/\s+/).length <= SHORT_STATEMENT_WORDS;
  return mayAsk && !finished && !isReference(rules);
}

/** The rules' reading and the model's, brought together: what she would be shown, in order, at most three, only kinds that can be confirmed. */
export function combineReadings(rules: ReadDraft | null, model: readonly ReadDraft[]): ReadDraft[] {
  return mergeReadings(rules, model).filter((reading) => CONFIRMABLE.has(reading.kind)).slice(0, MAX_PER_MESSAGE);
}

/**
 * Everything FEMME reads from one message, with the model's pointing given as `proposals` (null: no model). The same function the service
 * uses, so that the evaluation measures what a woman would get.
 */
export function readEverything(text: string, context: ReaderContext, proposals: readonly Proposal[] | null): { rules: ReadDraft | null; readings: ReadDraft[]; askedModel: boolean } {
  const rules = readStatement(text, context);
  const askedModel = needsModel(text, rules);
  const today = findTimes('today', context.now, context.zone)[0]?.date;
  const model = askedModel && proposals ? groundProposals(proposals, text, context, today) : [];
  return { rules, readings: combineReadings(rules, model), askedModel };
}
