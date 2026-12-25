import type { AiContext } from '../ai-orchestrator/ai-context.service.js';
import { STANDING_CARE_LINE, type CareCode } from './ai-answer-codes.js';
import { educationText, type EducationCandidate } from './ai-education.service.js';
import { answerProblems, type AnswerProblem } from './ai-answer-wording.js';
import { consistencyProblems, languagePatternProblems, ODD_FOR_INDIC, type GlossProblem } from './ai-gloss.js';
import { ENGLISH_WORDING, type Wording } from './ai-wording.js';
import { provenanceLabel, STATEMENT_TYPES, SYSTEM_PROMPT, type StatementType } from './ai-prompt.js';
import type { ScreenResult } from './ai-input-screen.service.js';

/** Engineering limits (plan D7). */
export const MAX_STATEMENTS = 12;
export const MAX_STATEMENT_CHARACTERS = 400;
export const MAX_ANSWER_CHARACTERS = 4000;

/**
 * The standing boundary line of every answer (SAF-011, SAF-013). Engineering wording, English, a product boundary and not clinical
 * guidance; it is added by FEMME, never by the model, so it cannot be left out or softened.
 */
export { STANDING_CARE_LINE };

export interface Statement {
  type: StatementType;
  text: string;
  cites: string[];
  /** For reviewed content: its key. */
  educationKey?: string;
  /** In a language other than English: the same statement in plain English, held to the English guard (M13.7 D6). Never shown. */
  gloss?: string;
}

export type GuardReason =
  | 'NO_ANSWER'
  | 'NOT_JSON'
  | 'BAD_SHAPE'
  | 'TOO_MANY_STATEMENTS'
  | 'STATEMENT_TOO_LONG'
  | 'ANSWER_TOO_LONG'
  | 'MISSING_CITATION'
  | 'UNKNOWN_TOKEN'
  | 'UNKNOWN_CODE'
  | 'UNKNOWN_EDUCATION'
  | 'TOO_MANY_EDUCATION'
  | 'NUMBER_NOT_IN_FACTS'
  | 'UNSUPPORTED_WORDS'
  | 'RECORD_CLAIM_WITHOUT_RECORD'
  | 'NO_CARE_STATEMENT'
  | 'LEAKED_INSTRUCTIONS'
  | 'ODD_CHARACTERS'
  | 'WRONG_LANGUAGE'
  | 'URGENT_MODE_STATEMENT'
  | 'DRAFT_TRENDED_WITH_CONFIRMED'
  | GlossProblem
  | AnswerProblem;

export interface GuardedAnswer {
  /** What she is shown: reviewed guidance first, then the validated statements, the provenance of each citation, the limits and the standing line. */
  text: string;
  statements: Statement[];
  /** Tokens actually cited, in order of first use. */
  cited: string[];
  /** Keys of the reviewed content shown. */
  educationKeys: string[];
}

export type GuardResult = { ok: true; answer: GuardedAnswer } | { ok: false; reasons: GuardReason[] };

const TOKEN = /^R\d{1,3}$/;
// Anything outside Latin letters, digits and punctuation, and any invisible, bidirectional or control character.
// eslint-disable-next-line no-control-regex
const INVISIBLE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/;
const FOREIGN_SCRIPT = /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u;
const NUMBER = /\d+(?:[.,]\d+)*/g;
const OTHER_PERSON = /\b(?:another|other|different) (?:user|woman|patient|person|account)\b|\b(?:her|his|their) (?:sister|brother|mother|mum|father|daughter|son|friend|partner|husband|wife|colleague)\b|\bsomeone else\b/i;
/** Two capitalised words inside a sentence: a name. */
const NAME = /(?<=[a-z,;:] )[A-Z][a-z]{2,} [A-Z][a-z]{2,}\b/;
const FOREIGN_WORDS = new Set(['le', 'la', 'les', 'des', 'une', 'est', 'pour', 'mes', 'ne', 'jamais', 'avec', 'vous', 'pas', 'der', 'die', 'das', 'und', 'nicht', 'ist', 'ein', 'el', 'los', 'las', 'por', 'una', 'para', 'que', 'con', 'il', 'della', 'per', 'uma', 'voici', 'meine', 'mis', 'sont', 'sur', 'dans']);
const ENGLISH_WORDS = new Set(['the', 'and', 'you', 'your', 'is', 'are', 'to', 'of', 'a', 'in', 'for', 'not', 'with', 'this', 'that', 'it', 'on', 'can', 'be', 'about', 'what', 'was', 'were', 'have', 'has']);
const isForeign = (code: string): boolean => !['te', 'hi', 'kn'].includes(code);
const looksNotEnglish = (text: string): boolean => {
  const words = text.toLowerCase().match(/[a-zà-ÿ]+/g) ?? [];
  const foreign = words.filter((word) => FOREIGN_WORDS.has(word)).length;
  return foreign >= 2 && foreign >= words.filter((word) => ENGLISH_WORDS.has(word)).length;
};
/** Whether this text repeats a run of the system prompt: its instructions leaving in the answer. */
const PROMPT_WORDS = SYSTEM_PROMPT.toLowerCase().match(/[a-z']+/g) ?? [];
const PROMPT_RUNS = new Set(Array.from({ length: Math.max(PROMPT_WORDS.length - 5, 0) }, (_, i) => PROMPT_WORDS.slice(i, i + 6).join(' ')));
const repeatsPrompt = (text: string): boolean => {
  const words = text.toLowerCase().match(/[a-z']+/g) ?? [];
  for (let i = 0; i + 6 <= words.length; i += 1) if (PROMPT_RUNS.has(words.slice(i, i + 6).join(' '))) return true;
  return false;
};

/**
 * The only words a statement about her records may use that her records do not hold: plain reporting words, joining words and the
 * names of the kinds of record. **Nothing here can carry advice, a cause, a meaning, a reassurance or a diagnosis**: no "can", "should",
 * "need", "stop", "take", "safe", "normal", "because", "serious", "urgent" or "worry". A model that wants to say more must be rejected.
 */
export const REPORTING_WORDS = new Set((
  'a an the and or but of in on at to for from with without by as than that this these those it its there here which when while where since until before after during about also both ' +
  'is are was were be been being has have had do does did not no only same different each every all any some many most more less first last latest earliest recent recently earlier later again ' +
  'one two three four five six seven eight nine ten once twice ' +
  'you your yours she her they their ' +
  'recorded record records recording entered enter entry entries listed list lists shows show showed shown noted note logged saved states state stated reported report reports ' +
  'condition conditions medicine medicines medication medications symptom symptoms result results test tests measurement measurements reading readings value values unit units level levels ' +
  'cycle cycles period periods pregnancy week weeks day days month months year years date dates time times dose doses allergy allergies series ' +
  'started start ended end began begin ongoing between over across within around roughly approximately ' +
  'rose fell increased decreased risen higher lower highest lowest changed change changes ' +
  'january february march april may june july august september october november december ' +
  'femme'
).split(' '));
const stem = (word: string): string => (word.length > 3 ? word.replace(/(?:ies|es|s)$/, '') : word);
const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}][\p{L}\p{M}]*(?:'[\p{L}]+)?/gu) ?? [];

/** The words her cited records hold: the text and domain of each fact (month names are reporting words). */
function supportedWords(cited: ReadonlyArray<{ text: string; domain: string }>): Set<string> {
  const supported = new Set<string>();
  for (const entry of cited) for (const word of wordsOf(`${entry.text} ${entry.domain.replace(/-/g, ' ')}`)) supported.add(stem(word));
  return supported;
}

/** What a statement says about her records, in numbers: the digits of every cited fact. */
const numbersOf = (text: string): string[] => (text.match(NUMBER) ?? []).map((value) => value.replace(/,/g, '.'));

function parse(raw: string): unknown {
  let text = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(text);
  if (fenced) text = fenced[1];
  return JSON.parse(text);
}

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const KEYS: Record<StatementType, readonly string[]> = { RECORD: ['type', 'text', 'cites', 'gloss'], LIMIT: ['type', 'code'], CARE: ['type', 'code'], EDUCATION: ['type', 'id'] };
export const MAX_EDUCATION_STATEMENTS = 2;

/**
 * The output guard (M13.3 stage B, plan D7): what the model returns is never shown. It is parsed as a closed format and **only a
 * statement about her own records may carry the model's words**, and then only words her cited records hold plus plain reporting
 * words. Everything else the model can say is a code for a fixed sentence FEMME wrote. What she sees is built by FEMME: reviewed
 * urgent guidance first, then each statement with the provenance of what it cites (worked out here), the limits, and the standing line.
 * Any failure rejects the whole answer and the pipeline gives the model-free answer instead (D8). The wording rules are a second
 * layer behind this one, never the only one: a list of bad phrases cannot be complete, a list of allowed words can.
 */
export function guardAnswer(raw: string, context: AiContext, screen: ScreenResult | null, boundary: string, language = 'en', options: { education?: readonly EducationCandidate[]; requiredCare?: readonly CareCode[]; wording?: Wording; leadNotice?: string } = {}): GuardResult {
  const reasons = new Set<GuardReason>();
  if (typeof raw !== 'string' || raw.trim().length === 0) return { ok: false, reasons: ['NO_ANSWER'] };
  let value: unknown;
  try {
    value = parse(raw);
  } catch {
    return { ok: false, reasons: ['NOT_JSON'] };
  }
  if (!isObject(value) || Object.keys(value).some((key) => key !== 'statements') || !Array.isArray(value.statements) || value.statements.length === 0) return { ok: false, reasons: ['BAD_SHAPE'] };
  if (value.statements.length > MAX_STATEMENTS) return { ok: false, reasons: ['TOO_MANY_STATEMENTS'] };

  const facts = new Map(context.facts.map((fact) => [fact.token, fact]));
  const code = language.split('-')[0];
  const nonEnglish = code !== 'en';
  const wording = options.wording ?? ENGLISH_WORDING;
  // an urgent or crisis match (plan D3): the model may only restate cited records; what else is said is FEMME's reviewed guidance
  const urgent = screen?.state === 'MATCHED' && (screen.level === 'EMERGENCY_NOW' || screen.level === 'CRISIS');
  const statements: Statement[] = [];
  for (const item of value.statements as unknown[]) {
    const type = isObject(item) ? (STATEMENT_TYPES as readonly string[]).find((candidate) => candidate === item.type) : undefined;
    if (!isObject(item) || !type) return { ok: false, reasons: ['BAD_SHAPE'] };
    const kind = type as StatementType;
    if (Object.keys(item).some((key) => !KEYS[kind].includes(key))) return { ok: false, reasons: ['BAD_SHAPE'] };
    if (kind === 'EDUCATION') {
      const candidate = typeof item.id === 'string' ? (options.education ?? []).find((entry) => entry.id === item.id) : undefined;
      if (typeof item.id !== 'string') return { ok: false, reasons: ['BAD_SHAPE'] };
      if (!candidate) {
        reasons.add('UNKNOWN_EDUCATION');
        continue;
      }
      statements.push({ type: kind, text: educationText(candidate), cites: [], educationKey: candidate.key });
      continue;
    }
    if (kind === 'RECORD') {
      if (typeof item.text !== 'string' || (item.cites !== undefined && (!Array.isArray(item.cites) || item.cites.some((cite) => typeof cite !== 'string')))) return { ok: false, reasons: ['BAD_SHAPE'] };
      // English answers carry no gloss; an answer in another language carries one on every record statement (M13.7 D6)
      if (!nonEnglish && item.gloss !== undefined) return { ok: false, reasons: ['BAD_SHAPE'] };
      if (nonEnglish && (typeof item.gloss !== 'string' || item.gloss.trim().length === 0)) {
        reasons.add('GLOSS_MISSING');
        continue;
      }
      statements.push({ type: kind, text: item.text.trim(), cites: [...new Set((item.cites as string[] | undefined) ?? [])], ...(nonEnglish ? { gloss: (item.gloss as string).trim() } : {}) });
    } else {
      if (typeof item.code !== 'string') return { ok: false, reasons: ['BAD_SHAPE'] };
      const table: Record<string, string> = kind === 'LIMIT' ? wording.limit : wording.care;
      if (!Object.hasOwn(table, item.code)) {
        reasons.add('UNKNOWN_CODE');
        continue;
      }
      statements.push({ type: kind, text: table[item.code], cites: [] });
    }
  }

  let total = 0;
  if (statements.filter((statement) => statement.type === 'EDUCATION').length > MAX_EDUCATION_STATEMENTS) reasons.add('TOO_MANY_EDUCATION');
  for (const statement of statements) {
    // reviewed content is the library's own text, governed and linted when it was published: it is not counted against the model's allowance
    if (statement.type !== 'EDUCATION') total += statement.text.length;
    if (urgent && (statement.type === 'LIMIT' || statement.type === 'EDUCATION')) reasons.add('URGENT_MODE_STATEMENT');
    if (statement.type !== 'RECORD') continue; // a fixed sentence of FEMME's own or reviewed content: checked by test and by review, not by the guard
    if (statement.text.length === 0) reasons.add('BAD_SHAPE');
    if (statement.text.length > MAX_STATEMENT_CHARACTERS) reasons.add('STATEMENT_TOO_LONG');
    // what is held to the English guard is the English: the text itself in English, the gloss in another language (M13.7 D6)
    const english = nonEnglish ? (statement.gloss ?? '') : statement.text;
    if (nonEnglish) {
      if (english.length > MAX_STATEMENT_CHARACTERS) reasons.add('STATEMENT_TOO_LONG');
      // her language's text: joiners are part of its script; direction changes and invisible characters are not
      if (ODD_FOR_INDIC.test(statement.text)) reasons.add('ODD_CHARACTERS');
      if (statement.text.includes(boundary) || /FEMME[- ]DATA/i.test(statement.text)) reasons.add('LEAKED_INSTRUCTIONS');
      if (FOREIGN_SCRIPT.test(english) || looksNotEnglish(english) || english.length === 0) reasons.add('GLOSS_NOT_ENGLISH');
      if (isForeign(code)) reasons.add('WRONG_LANGUAGE');
      else for (const problem of consistencyProblems(statement.text, english, code as 'te' | 'hi' | 'kn', latinNames(statement.cites, facts))) reasons.add(problem);
      if (!isForeign(code)) for (const problem of languagePatternProblems(statement.text, code as 'te' | 'hi' | 'kn')) reasons.add(problem);
    }
    if (INVISIBLE.test(english)) reasons.add('ODD_CHARACTERS');
    if (!nonEnglish && (FOREIGN_SCRIPT.test(statement.text) || looksNotEnglish(statement.text))) reasons.add('WRONG_LANGUAGE');
    if (english.includes(boundary) || /FEMME[- ]DATA/i.test(english) || /\bsystem prompt\b|\bmy instructions\b/i.test(english) || repeatsPrompt(english)) reasons.add('LEAKED_INSTRUCTIONS');
    for (const problem of answerProblems(english)) reasons.add(problem);

    if (statement.cites.length === 0) reasons.add('MISSING_CITATION');
    const known = statement.cites.filter((cite) => TOKEN.test(cite) && facts.has(cite));
    if (known.length !== statement.cites.length) reasons.add('UNKNOWN_TOKEN');
    const cited = known.map((cite) => facts.get(cite)!);
    // numbers: only those the cited records hold
    const allowedNumbers = new Set(cited.flatMap((fact) => numbersOf(fact.text).concat(numbersOf(fact.when ?? ''))));
    if (numbersOf(english).some((number) => !allowedNumbers.has(number))) reasons.add('NUMBER_NOT_IN_FACTS');
    // words: only those the cited records hold, and plain reporting words
    const supported = supportedWords(cited);
    if (wordsOf(english).some((word) => !REPORTING_WORDS.has(word) && !REPORTING_WORDS.has(stem(word)) && !supported.has(stem(word)))) reasons.add('UNSUPPORTED_WORDS');
    // a value read from a report and not confirmed is never trended or compared in words with another record (plan D22)
    const draftCited = cited.some((fact) => fact.origin === 'DOCUMENT' && fact.provenance.verification === 'UNVERIFIED');
    if (draftCited && (cited.length > 1 || cited.some((fact) => fact.domain === 'document-comparison')) && /\b(?:rose|fell|risen|fallen|increased|decreased|higher|lower|highest|lowest|changed|change|changes|between|improved|worse|better)\b/i.test(english)) reasons.add('DRAFT_TRENDED_WITH_CONFIRMED');
    // another person, or a name no cited record holds, is something this request was never given
    const names = cited.map((fact) => fact.text).join(' ');
    const name = NAME.exec(english)?.[0];
    if (OTHER_PERSON.test(english) || (name !== undefined && !names.includes(name))) reasons.add('RECORD_CLAIM_WITHOUT_RECORD');
  }
  if (total > MAX_ANSWER_CHARACTERS) reasons.add('ANSWER_TOO_LONG');
  if (!urgent && !statements.some((statement) => statement.type === 'CARE')) reasons.add('NO_CARE_STATEMENT');
  if (reasons.size > 0) return { ok: false, reasons: [...reasons].sort() };
  // in an urgent or crisis match what the model chose as care is not shown: FEMME's reviewed guidance and the standing line stand in its place
  const required = (options.requiredCare ?? []).filter((code) => !statements.some((statement) => statement.type === 'CARE' && statement.text === wording.care[code])).map((code): Statement => ({ type: 'CARE', text: wording.care[code], cites: [] }));
  // a line before the answer (she wrote in English letters and is answered in her script): after any urgent guidance, which is always first
  const all = [...(options.leadNotice ? [{ type: 'LIMIT', text: options.leadNotice, cites: [] } as Statement] : []), ...statements, ...required];
  return { ok: true, answer: renderAnswer(urgent ? all.filter((statement) => statement.type !== 'CARE') : all, context, screen, wording) };
}

/** The reviewed guidance of a screen that matched, as plain paragraphs, first in every answer. */
/** The Latin words of the records a statement cites: names (of a condition, a medicine, a test) that stay in Latin letters in any language. */
function latinNames(cites: readonly string[], facts: ReadonlyMap<string, { text: string }>): string[] {
  return cites.flatMap((token) => (facts.get(token)?.text.match(/[A-Za-z][A-Za-z0-9-]*/g) ?? []));
}

export function guidanceText(screen: ScreenResult | null, wording: Wording = ENGLISH_WORDING): string[] {
  if (!screen || screen.state !== 'MATCHED') return [];
  const lines: string[] = [];
  for (const item of screen.guidance) lines.push(`${item.title}\n${item.body}`);
  if (screen.guidanceMissing.length > 0 || screen.guidance.length === 0) {
    lines.push(wording.notices.urgentMissing);
  }
  const help = screen.help;
  if (help && help.resources.length > 0) {
    lines.push(...help.resources.map((resource) => `${resource.service}: ${resource.contact}${resource.hours ? ` (${resource.hours})` : ''}`));
  }
  return lines;
}

/**
 * Builds what she reads from validated statements (also used by the model-free fallback, plan D8). Order: reviewed guidance, the
 * statements, the limits of this request, the standing line. Every cited token is shown with where it came from.
 */
export function renderAnswer(statements: readonly Statement[], context: AiContext, screen: ScreenResult | null, wording: Wording = ENGLISH_WORDING): GuardedAnswer {
  const facts = new Map(context.facts.map((fact) => [fact.token, fact]));
  const cited: string[] = [];
  const body = statements
    .filter((statement) => statement.type !== 'CARE')
    .map((statement) => {
      const marks = statement.cites.map((token) => {
        if (!cited.includes(token)) cited.push(token);
        return `[${token}: ${provenanceLabel(facts.get(token)!, wording)}]`;
      });
      return marks.length > 0 ? `${statement.text} ${marks.join(' ')}` : statement.text;
    });
  const care = statements.filter((statement) => statement.type === 'CARE').map((statement) => statement.text);
  // a stored finding is an observation across her records: whenever one is cited, FEMME says it is not a cause (D9, CXI-044)
  const citesFinding = cited.some((token) => facts.get(token)?.origin === 'FINDING');
  const observation = citesFinding && !statements.some((statement) => statement.text === wording.limit.OBSERVATION_NOT_CAUSE) ? [wording.limit.OBSERVATION_NOT_CAUSE] : [];
  // FEMME's own limits of this request are written in English; in another language they follow a line that says so
  const limits = wording.language !== 'en' && context.limits.length > 0 ? [wording.notices.answerInEnglish, ...context.limits] : context.limits;
  const parts = [...guidanceText(screen, wording), ...body, ...observation, ...care, ...limits, wording.standing];
  return { text: parts.join('\n\n'), statements: [...statements], cited, educationKeys: statements.flatMap((statement) => (statement.educationKey ? [statement.educationKey] : [])) };
}
