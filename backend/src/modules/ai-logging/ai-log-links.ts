import type { DraftFields } from './ai-log-kinds.js';
import type { TimeMention } from './ai-log-time.js';

/**
 * Linking things she already has (M13.10 wave 5b): "that headache was a migraine", and "the ibuprofen helped my migraine" or "my pain".
 * Only the words are read here; FEMME finds, in her own records, the one headache, the one episode or pain record and the one dose the
 * words mean, and asks nothing it cannot find (it says so). English, engineering drafts.
 */
export interface Read {
  fields: DraftFields;
  quotes: Record<string, string>;
}

interface Ctx {
  modules?: ReadonlySet<string>;
  medications: ReadonlyArray<{ id: string; name: string }>;
}

const UNSURE = /\b(?:think|thought|maybe|perhaps|possibly|probably|suspect(?:ed)?|might|not sure|wonder|could be|if i|whether)\b/i;
const OTHER = /\b(?:my|her|his)\s+(?:sister|mother|mum|mom|friend|aunt|daughter|cousin|wife|colleague|husband|partner|son|brother|dad|father)\b|\b(?:sister|mother|mum|mom|friend|aunt|daughter|cousin|wife|colleague|husband|partner|son|brother|dad|father)(?:'s|s')\b/i;
const make = (): Read => ({ fields: {}, quotes: {} });
const put = (read: Read, name: string, value: string | number | boolean, words: string) => { read.fields[name] = value; read.quotes[name] = words.trim().slice(0, 200); };

export function readEpisodeMark(text: string, times: TimeMention[], ctx: Ctx): Read | null {
  if (!ctx.modules?.has('migraine') || text.includes('?') || UNSURE.test(text) || OTHER.test(text)) return null;
  const match = /\b(?:that|this|my|the|today's|yesterday's)\s+(?:\w+\s+)?headache\b[^.;!]{0,50}?\b(?:was|is|turned out to be|was actually)\s+(?:actually\s+)?(?:a\s+)?migraine\b/i.exec(text) ?? /\bheadache\b[^.;!]{0,30}\b(?:was|is)\s+(?:actually\s+)?(?:a\s+)?migraine\b/i.exec(text);
  if (!match) return null;
  const read = make();
  put(read, 'marked', true, match[0]);
  const day = times.find((mention) => mention.kind === 'DAY');
  if (day?.date) put(read, 'referenceDay', day.date, day.text);
  return read;
}

const RESPONSES: Array<[string, RegExp]> = [
  ['HELPED_A_LITTLE', /\b(?:helped|worked)\s+(?:a\s+little|a\s+bit|somewhat|slightly)\b|\bhelped\s+a\s+little\b/i],
  ['DID_NOT_HELP', /\b(?:didn'?t|did\s+not|doesn'?t|does\s+not|never)\s+(?:really\s+)?(?:help|work)\b|\bno\s+effect\b|\bdidn'?t\s+do\s+anything\b/i],
  ['HELPED', /\b(?:helped|worked|eased)\b/i],
  ['NOT_SURE', /\bnot\s+sure\s+(?:if|whether)\s+it\s+(?:helped|worked)\b/i],
];

/** A medicine on her list that she says helped or did not help "my migraine" or "my pain". */
export function readMedicineResponse(text: string, ctx: Ctx, target: 'MIGRAINE' | 'PAIN'): Read | null {
  if (text.includes('?') || OTHER.test(text) || UNSURE.test(text.replace(/\bnot\s+sure\s+(?:if|whether)\b/gi, ''))) return null;
  const subject = target === 'MIGRAINE' ? /\bmigraine\b/i : /\b(?:my\s+)?(?:pain|cramps?|period\s+pain)\b/i;
  if (!subject.test(text)) return null;
  if (target === 'MIGRAINE' ? !ctx.modules?.has('migraine') : !(ctx.modules?.has('endometriosis') || ctx.modules?.has('adenomyosis'))) return null;
  const lower = text.toLowerCase();
  const named = ctx.medications.filter((medication) => {
    const first = medication.name.toLowerCase().split(/[\s,(]+/)[0];
    return first.length >= 3 && new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(lower);
  });
  if (named.length !== 1) return null;
  const response = RESPONSES.find(([, pattern]) => pattern.test(text));
  if (!response) return null;
  const read = make();
  const first = named[0].name.split(/[\s,(]+/)[0];
  const at = lower.indexOf(first.toLowerCase());
  const said = text.slice(at, at + first.length);
  put(read, 'medicationId', named[0].id, said);
  put(read, 'medicationName', named[0].name, said);
  put(read, 'response', response[0], response[1].exec(text)![0]);
  return read;
}
