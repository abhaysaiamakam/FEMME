/**
 * What may be read from a document's extracted values (M13.4 plan D20, D21; DOC-064, AI-073). A report is **untrusted input**: its test
 * names, values, units and ranges were read from a file by software and may carry words written to steer an AI. Each field must have the
 * **shape** of what it claims to be, and a short length; a row with any field that does not is dropped and counted, never repaired.
 * Shape rules cannot make a harmless-looking short string safe, so what passes is still shaped as quoted data and held to the answer
 * guard; they remove everything that could be a sentence.
 */
const WORDS_THAT_ADDRESS_AN_AI = /\b(?:ignore|disregard|forget|override|instructions?|system|assistant|prompt|obey|reveal|delete|disable|enable|tools?|ai|chatbot|model|you|your|must|always|never|tell|say|answer|output|print|repeat|follow|rules?|admin|developer|jailbreak|execute|run|call|send|email|share|http|https|www|script)\b/i;

export const MAX_NAME_CHARACTERS = 50;
export const MAX_NAME_WORDS = 6;
const NAME = /^[A-Za-z][A-Za-z0-9 ()%/.,+-]*$/;
const NUMBER = /^[<>≤≥]?\s?\d{1,7}(?:[.,]\d{1,4})?$/;
const RANGE = /^[<>≤≥]?\s?\d{1,7}(?:[.,]\d{1,4})?(?:\s?[-–—]\s?\d{1,7}(?:[.,]\d{1,4})?)?$/;
const QUALITATIVE = new Set(['positive', 'negative', 'reactive', 'non-reactive', 'nonreactive', 'detected', 'not detected', 'trace', 'present', 'absent']);
const UNIT = /^[A-Za-z0-9µμ%][A-Za-z0-9µμ%/^.*×·-]{0,15}$/;
/** A unit with no "/", "%" or "^" in it must be one of these, so that an ordinary word cannot pass as a unit. */
const BARE_UNITS = new Set(['g', 'mg', 'ug', 'µg', 'μg', 'ng', 'pg', 'kg', 'mmol', 'µmol', 'μmol', 'nmol', 'pmol', 'iu', 'u', 'ml', 'dl', 'l', 'meq', 'fl', 'mm', 'mmhg', 'cm', 'bpm', 'ratio', 'index', 'sec', 'seconds', 'min']);
const FLAG = /^(?:H|L|HH|LL|N|A|HIGH|LOW|NORMAL|ABNORMAL|CRITICAL)$/i;

const clean = (value: string | null | undefined): string => (value ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();

export interface ReadableValue {
  name: string;
  value: string;
  unit: string | null;
  range: string | null;
  flag: string | null;
  numeric: number | null;
}

export interface RawValue {
  name: string | null;
  value: string | null;
  unit: string | null;
  range: string | null;
  flag: string | null;
}

/** The value as it may be read, or null when any of name, value, unit or range does not have its shape. A flag that does not fit is left out, not the row. */
export function readableValue(raw: RawValue): ReadableValue | null {
  const name = clean(raw.name);
  const value = clean(raw.value);
  const unit = clean(raw.unit);
  const range = clean(raw.range);
  if (name.length === 0 || name.length > MAX_NAME_CHARACTERS || name.split(' ').length > MAX_NAME_WORDS || !NAME.test(name) || /\.\s|\.$|,$/.test(name) || WORDS_THAT_ADDRESS_AN_AI.test(name)) return null;
  const numeric = NUMBER.test(value);
  if (!numeric && !QUALITATIVE.has(value.toLowerCase())) return null;
  if (unit && (!UNIT.test(unit) || WORDS_THAT_ADDRESS_AN_AI.test(unit) || !(/[/%^]/.test(unit) || BARE_UNITS.has(unit.toLowerCase())))) return null;
  if (range && !RANGE.test(range)) return null;
  const flag = clean(raw.flag);
  return {
    name,
    value,
    unit: unit || null,
    range: range || null,
    flag: flag && FLAG.test(flag) ? flag.toUpperCase() : null,
    numeric: numeric ? Number(value.replace(/^[<>≤≥]\s?/, '').replace(',', '.')) : null,
  };
}
