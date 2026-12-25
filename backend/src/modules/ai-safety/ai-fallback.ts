import type { AiContext } from '../ai-orchestrator/ai-context.service.js';
import { type CareCode } from './ai-answer-codes.js';
import { ENGLISH_WORDING, type Wording } from './ai-wording.js';
import { educationText, type EducationCandidate } from './ai-education.service.js';
import { MAX_STATEMENT_CHARACTERS, renderAnswer, type GuardedAnswer, type Statement } from './ai-output-guard.js';
import type { ScreenResult } from './ai-input-screen.service.js';

export type FallbackReason =
  | 'NOTHING_RECORDED'
  | 'VISIT_SHEET'
  | 'CONSENT_REQUIRED'
  | 'PROVIDER_UNAVAILABLE'
  | 'TIMEOUT'
  | 'PAYLOAD_REFUSED'
  | 'PROVIDER_ERROR'
  | 'GUARD_REJECTED'
  | 'LANGUAGE_NOT_READY'
  | 'LANGUAGE_UNSUPPORTED';

export const MAX_FALLBACK_RECORDS = 12;

/** Fixed engineering wording, English, not clinical. Each is checked against the answer-wording rules by a test. */
export const FALLBACK_LINES = {
  intro: 'FEMME AI cannot write an answer right now. These are the records that matter for your question, exactly as they were recorded.',
  none: 'No records were available for this question, so there is nothing to show from your records.',
  more: (shown: number, total: number) => `Only the first ${shown} of ${total} records are shown.`,
  care: 'Please talk to a healthcare professional about anything in your records that concerns you.',
} as const;

const clip = (value: string): string => (value.length > MAX_STATEMENT_CHARACTERS - 20 ? `${value.slice(0, MAX_STATEMENT_CHARACTERS - 21).trimEnd()}…` : value);

/**
 * The answer FEMME gives when the model cannot or may not (M13.3 plan D8): **no model, no reading, no wording of the model's**. The
 * records the context found, each as it was recorded with its date and where it came from, the limits of the request, the reviewed
 * urgent guidance first when something matched, and the standing care line. It is the same renderer as a model answer, so an
 * urgent guidance is never missing from it.
 */
export function fallbackAnswer(context: AiContext, screen: ScreenResult | null, options: { education?: readonly EducationCandidate[]; requiredCare?: readonly CareCode[]; wording?: Wording; leadNotice?: string } = {}): GuardedAnswer {
  const wording = options.wording ?? ENGLISH_WORDING;
  const statements: Statement[] = [...(options.leadNotice ? [{ type: 'LIMIT', text: options.leadNotice, cites: [] } as Statement] : []), { type: 'LIMIT', text: wording.fallback.intro, cites: [] }];
  if (context.facts.length === 0) statements.push({ type: 'LIMIT', text: wording.fallback.none, cites: [] });
  for (const fact of context.facts.slice(0, MAX_FALLBACK_RECORDS)) {
    statements.push({ type: 'RECORD', text: clip(`${fact.when ? `${fact.when}: ` : ''}${fact.text}`), cites: [fact.token] });
  }
  if (context.facts.length > MAX_FALLBACK_RECORDS) statements.push({ type: 'LIMIT', text: wording.fallback.more(MAX_FALLBACK_RECORDS, context.facts.length), cites: [] });
  // reviewed explanations of what her question names are as safe without a model as with one
  for (const candidate of (options.education ?? []).slice(0, 2)) statements.push({ type: 'EDUCATION', text: educationText(candidate), cites: [], educationKey: candidate.key });
  statements.push({ type: 'CARE', text: wording.fallback.care, cites: [] });
  for (const code of options.requiredCare ?? []) statements.push({ type: 'CARE', text: wording.care[code], cites: [] });
  return renderAnswer(statements, context, screen, wording);
}

/**
 * What FEMME says when **nothing is recorded for the question and no reviewed explanation is on offer** (M13.4 D6, AI-024): no model is
 * called, because there is nothing to ground an answer in. It says so plainly, with the care line, and the reviewed urgent guidance first
 * when something she wrote matched.
 */
export function nothingRecordedAnswer(context: AiContext, screen: ScreenResult | null, options: { requiredCare?: readonly CareCode[]; wording?: Wording } = {}): GuardedAnswer {
  const wording = options.wording ?? ENGLISH_WORDING;
  const statements: Statement[] = [{ type: 'LIMIT', text: wording.limit.NOT_RECORDED, cites: [] }, { type: 'CARE', text: wording.care.TALK_TO_PROFESSIONAL, cites: [] }];
  for (const code of options.requiredCare ?? []) statements.push({ type: 'CARE', text: wording.care[code], cites: [] });
  return renderAnswer(statements, context, screen, wording);
}
