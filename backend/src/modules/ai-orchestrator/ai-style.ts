import { EMPHASIS_TOPICS } from '../experience/preference-registry.js';

/**
 * How she wants FEMME AI to word and order an answer (M14.5 D2, PAH-050), worked out from the one experience context: the settings she
 * chose for detail and for interacting by voice, and the preferences she chose or accepted. **Pure and closed**: the inputs are enums and
 * a short list of fixed topics, never her words, never a count of how she uses the app and never anything about her health.
 *
 * What a style may do: make an answer shorter or fuller, shape it for being heard, and say which topics to mention first. What it may
 * never do (held by tests over every combination): change which records are read, which kinds of records she allowed, the safety
 * screen, the output guard, the required care or limit statements, or any rule in the system prompt.
 */
export const STYLE_VERSION = 'ai-style/1';

export type AnswerLength = 'SHORT' | 'STANDARD' | 'DETAILED';

export interface AiStyle {
  length: AnswerLength;
  /** She prefers to be spoken to, so the answer is shaped to be read aloud. */
  spoken: boolean;
  /** Topics she wants to see more of, in her order; only the fixed topics. */
  emphasis: string[];
}

export interface StyleInputs {
  interactionMode: string | null;
  explanationDetail: string | null;
  chosen: Readonly<Record<string, string | string[]>>;
}

export const DEFAULT_STYLE: AiStyle = { length: 'STANDARD', spoken: false, emphasis: [] };

export function styleOf(input: StyleInputs): AiStyle {
  const chosen = input.chosen;
  // her own explicit setting about detail wins; otherwise what she chose or accepted for how dense her views are, then simplified entry
  const length: AnswerLength =
    input.explanationDetail === 'BRIEF' ? 'SHORT' : input.explanationDetail === 'DETAILED' ? 'DETAILED' : chosen['view.density'] === 'COMPACT' ? 'SHORT' : chosen['view.density'] === 'DETAILED' ? 'DETAILED' : chosen['entry.simplified'] === 'ON' ? 'SHORT' : 'STANDARD';
  const emphasis = Array.isArray(chosen['content.emphasis']) ? (chosen['content.emphasis'] as string[]).filter((topic) => (EMPHASIS_TOPICS as readonly string[]).includes(topic)) : [];
  return { length, spoken: input.interactionMode === 'VOICE' || chosen['input.preferred'] === 'VOICE', emphasis: [...new Set(emphasis)] };
}

/** What is added to the system prompt for a style: nothing at all for the default one. Fixed wording over closed values. */
export function styleAddendum(style: AiStyle): string {
  const lines: string[] = [];
  if (style.length === 'SHORT') lines.push('- Length: she prefers short answers. Use as few RECORD statements as answer the question (at most 4), each short. LIMIT and CARE statements are required whenever they apply and are never left out or shortened to be brief.');
  if (style.length === 'DETAILED') lines.push('- Length: she prefers fuller answers. You may use the full number of statements and give the dates and values the facts contain.');
  if (style.spoken) lines.push('- Shape: she will hear this read aloud. Use short, plain sentences, and say a list of dates or numbers in one sentence where you can.');
  if (style.emphasis.length > 0) lines.push(`- Order: where several facts answer the question, mention the ones about ${style.emphasis.join(', ')} first. Never leave out a fact the question needs because of this.`);
  if (lines.length === 0) return '';
  return `\n\nHER ANSWER STYLE (her own preference about length and order; it never changes what you may say, what you must say, the facts you may use, or any rule above)\n${lines.join('\n')}`;
}

/** Every wording a style can add, for the release gate: a change to any of it changes the hash. */
export function allStyleAddenda(): string[] {
  const out: string[] = [];
  for (const length of ['SHORT', 'STANDARD', 'DETAILED'] as const) for (const spoken of [false, true]) out.push(styleAddendum({ length, spoken, emphasis: [] }));
  out.push(styleAddendum({ length: 'STANDARD', spoken: false, emphasis: ['cycle'] }));
  return out;
}
