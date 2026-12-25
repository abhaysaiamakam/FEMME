import { CandidateError, type Params } from '../candidate.js';
import type { KindKey } from '../proactive-kinds.js';
import { isLanguage, PLACEHOLDERS, POINTER, TOPICS, WORDING, type Language, type TopicCode, TOPIC_CODES } from './templates.js';

export interface Rendered {
  title: string;
  lines: [string, string];
  why: string;
  spoken: string;
  /** The language the words are in: English when hers has no wording (said, never hidden). */
  language: Language;
  fallback: boolean;
}

const isTopic = (value: string): value is TopicCode => (TOPIC_CODES as readonly string[]).includes(value);

/** Replaces each {name}; a missing value, an unknown name or an unknown topic code is an error, never a blank. */
export function fill(text: string, params: Params, language: Language): string {
  return text.replace(/\{([a-z]+)\}/g, (_match, name: string) => {
    if (!(PLACEHOLDERS as readonly string[]).includes(name)) throw new CandidateError('PLACEHOLDER', `unknown placeholder ${name}`);
    const value = params[name];
    if (value === undefined) throw new CandidateError('PARAM_MISSING', `template needs ${name}`);
    if (name === 'topic') {
      if (typeof value !== 'string' || !isTopic(value)) throw new CandidateError('TOPIC', 'topic must be a known code');
      return TOPICS[language][value];
    }
    return String(value);
  });
}

/** The words of one item (D32). Her language, English as a labelled fallback. */
export function render(kind: KindKey, requested: string, params: Params): Rendered {
  const language: Language = isLanguage(requested) ? requested : 'en';
  const wording = WORDING[kind][language];
  const f = (text: string) => fill(text, params, language);
  return { title: f(wording.title), lines: [f(wording.lines[0]), f(wording.lines[1])], why: f(wording.why), spoken: f(wording.spoken), language, fallback: language !== requested };
}

/** The pointer notification: the same generic words whatever the item is. */
export function pointer(requested: string, digest: boolean): { subject: string; body: string; language: Language } {
  const language: Language = isLanguage(requested) ? requested : 'en';
  const words = POINTER[language];
  return { subject: digest ? words.digestSubject : words.subject, body: words.body, language };
}
