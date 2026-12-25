import type { AiContext } from '../ai-orchestrator/ai-context.service.js';
import { dataText, type AiFact } from '../ai-orchestrator/ai-facts.js';
import { renderAnswer, type GuardedAnswer, type Statement } from './ai-output-guard.js';
import type { ScreenResult } from './ai-input-screen.service.js';
import { type CareCode } from './ai-answer-codes.js';
import { ENGLISH_WORDING, type Wording } from './ai-wording.js';

/** Engineering limits (plan D12). */
export const MAX_PER_GROUP = 4;
export const MAX_SHEET_QUESTIONS = 8;

/** Fixed engineering wording, English, not clinical. Each line is checked against the answer-wording rules by a test. */
export const SHEET_LINES = {
  intro: 'This is a sheet of what you have recorded, to bring to your visit. Each line says where it came from.',
  questionsHeading: 'Questions you may want to ask:',
  condition: (name: string) => `About ${name}: how is it being managed, and what should I watch for?`,
  medicine: (name: string) => `About ${name}: is it still right for me, and which side effects should I report?`,
  result: (name: string) => `About my ${name} result: what does it mean for me, and when should it be checked again?`,
  report: (name: string) => `About ${name}, read from my report and not yet confirmed: can we check it together?`,
  symptoms: 'Which symptoms should make me contact you or seek urgent care?',
  update: 'Is there anything in my records that should be updated before we start?',
} as const;

const GROUPS: ReadonlyArray<{ title: string; match: (fact: AiFact) => boolean }> = [
  { title: 'Your conditions and symptoms:', match: (fact) => ['conditions', 'symptoms', 'migraine-episodes', 'pain-details', 'health-events'].includes(fact.domain) },
  { title: 'Your medicines:', match: (fact) => ['medications', 'medication-schedules', 'medication-reactions'].includes(fact.domain) },
  { title: 'Your allergies, profile and family history:', match: (fact) => ['allergies', 'profile', 'goals', 'family-history'].includes(fact.domain) },
  { title: 'Your confirmed results and measurements:', match: (fact) => ['laboratory-results', 'measurements'].includes(fact.domain) },
  { title: 'Values read from your reports and not yet confirmed:', match: (fact) => fact.origin === 'DOCUMENT' },
  { title: 'Your cycle, reproductive history and pregnancy:', match: (fact) => ['cycles', 'reproductive-observations', 'reproductive-history', 'contraception', 'pregnancy', 'pregnancy-dating', 'cycle-position'].includes(fact.domain) },
  { title: 'Patterns FEMME found in your records:', match: (fact) => fact.origin === 'FINDING' || fact.origin === 'SERIES' },
];

const clip = (value: string): string => (value.length > 380 ? `${value.slice(0, 379).trimEnd()}…` : value);

/** Her own names for what the questions are about, once each, made safe to place in a question. */
const namesOf = (facts: readonly AiFact[], pick: (fact: AiFact) => boolean): string[] => [...new Set(facts.filter((fact) => pick(fact) && fact.subject).map((fact) => dataText(fact.subject!)))].slice(0, 3);

/**
 * The sheet FEMME AI gives when she is preparing for a visit (M13.4 D12, AI-008): **her recorded information, grouped, each line with
 * its date and where it came from, and questions people often bring**, assembled without a model. Nothing is added to a record, nothing
 * is interpreted, and what is read from a report and not confirmed is its own group. The questions are fixed engineering templates with
 * her own words in them, not clinical advice. The full clinician summary and sharing remain M9.3.
 */
export function visitSheet(context: AiContext, screen: ScreenResult | null, requiredCare: readonly CareCode[] = [], wording: Wording = ENGLISH_WORDING): GuardedAnswer {
  // the sheet's headings and questions are English templates: in another language the care lines and the standing line are hers, and a line says the rest is in English
  const statements: Statement[] = [...(wording.language === 'en' ? [] : [{ type: 'LIMIT', text: wording.notices.answerInEnglish, cites: [] } as Statement]), { type: 'LIMIT', text: SHEET_LINES.intro, cites: [] }];
  const used = new Set<string>();
  for (const group of GROUPS) {
    const mine = context.facts.filter((fact) => !used.has(fact.token) && group.match(fact)).slice(0, MAX_PER_GROUP);
    if (mine.length === 0) continue;
    statements.push({ type: 'LIMIT', text: group.title, cites: [] });
    for (const fact of mine) {
      used.add(fact.token);
      statements.push({ type: 'RECORD', text: clip(`${fact.when ? `${fact.when}: ` : ''}${fact.text}`), cites: [fact.token] });
    }
  }
  // the question about warning signs comes first, so that the limit never cuts it
  const questions = [
    SHEET_LINES.symptoms,
    ...namesOf(context.facts, (fact) => fact.domain === 'conditions').map(SHEET_LINES.condition),
    ...namesOf(context.facts, (fact) => fact.domain === 'medications').map(SHEET_LINES.medicine),
    ...namesOf(context.facts, (fact) => fact.domain === 'laboratory-results').map(SHEET_LINES.result),
    ...namesOf(context.facts, (fact) => fact.domain === 'document-observations').map(SHEET_LINES.report),
    SHEET_LINES.update,
  ].slice(0, MAX_SHEET_QUESTIONS);
  statements.push({ type: 'LIMIT', text: SHEET_LINES.questionsHeading, cites: [] }, ...questions.map((text): Statement => ({ type: 'LIMIT', text, cites: [] })));
  for (const code of requiredCare) statements.push({ type: 'CARE', text: wording.care[code], cites: [] });
  return renderAnswer(statements, context, screen, wording);
}
