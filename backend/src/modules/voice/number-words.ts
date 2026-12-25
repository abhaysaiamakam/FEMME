import { UNIT_PATTERN } from './voice-review.js';

/**
 * Spoken number words as digits, in English, Hindi, Telugu and Kannada (S1c D3). The Indian-language speech models write what was said, so
 * "fifty micrograms" arrives as "యాభై ఎంసిజి" or "पचास एमसीजी"; the number, dose and date flags read digits. A pure function. **The words
 * are not thrown away**: the caller keeps what was heard next to the digits so she can see both. The word tables are a draft for native
 * reviewers (like the language lexicons): they cover 0 to 99 in each language, hundreds and thousands up to 99,999. A lone "one" is left
 * alone unless a unit follows (it is often "a"), and anything that does not parse as a number is left exactly as it was.
 */
type Kind = 'n' | 'h' | 't' | 'and';
interface Entry {
  kind: Kind;
  value: number;
}

const TABLE = new Map<string, Entry>();
const fold = (word: string): string =>
  word
    .normalize('NFC')
    .toLowerCase()
    .replace(/\u093c/g, '') // the Devanagari dot (ज़ and ज are one word to a speaker)
    .replace(/\u0901/g, '\u0902') // a nasal sign (पाँच and पांच)
    .replace(/\u200c|\u200d/g, '');
const add = (words: string, kind: Kind, value: number): void => {
  for (const word of words.split('|')) if (word.trim() !== '') TABLE.set(fold(word.trim()), { kind, value });
};

// English
const EN_UNITS = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
EN_UNITS.forEach((word, value) => add(word, 'n', value));
'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ').forEach((word, i) => add(word, 'n', (i + 2) * 10));
add('hundred', 'h', 100);
add('thousand', 't', 1000);
add('and', 'and', 0);

// Hindi 0 to 99, with the spellings a speech model uses
const HI = [
  'शून्य|जीरो', 'एक', 'दो', 'तीन', 'चार', 'पाँच|पांच|पाच', 'छह|छः|छे|छै', 'सात', 'आठ', 'नौ',
  'दस', 'ग्यारह|ग्यारा', 'बारह|बारा', 'तेरह|तेरा', 'चौदह|चौदा', 'पंद्रह|पन्द्रह|पंद्रा', 'सोलह|सोला', 'सत्रह|सतरह', 'अठारह|अट्ठारह', 'उन्नीस',
  'बीस', 'इक्कीस', 'बाईस|बाइस', 'तेईस|तेइस', 'चौबीस', 'पच्चीस', 'छब्बीस', 'सत्ताईस|सत्ताइस', 'अट्ठाईस|अठाईस|अट्ठाइस', 'उनतीस|उनत्तीस',
  'तीस', 'इकतीस|इकत्तीस', 'बत्तीस', 'तैंतीस|तेंतीस|तैतीस', 'चौंतीस|चौतीस', 'पैंतीस|पैतीस', 'छत्तीस', 'सैंतीस|सैतीस', 'अड़तीस|अडतीस', 'उनतालीस|उन्तालीस',
  'चालीस', 'इकतालीस', 'बयालीस|बियालीस', 'तैंतालीस|तेतालीस|तैतालीस', 'चौवालीस|चौंतालीस|चवालीस', 'पैंतालीस|पैतालीस', 'छियालीस|छयालीस', 'सैंतालीस|सैतालीस', 'अड़तालीस|अडतालीस', 'उनचास|उनंचास',
  'पचास', 'इक्यावन', 'बावन', 'तिरपन|तिरेपन', 'चौवन|चौअन', 'पचपन', 'छप्पन', 'सत्तावन', 'अट्ठावन|अठावन', 'उनसठ',
  'साठ', 'इकसठ', 'बासठ', 'तिरसठ|तिरेसठ', 'चौंसठ|चौसठ', 'पैंसठ|पैसठ', 'छियासठ|छयासठ', 'सड़सठ|सडसठ', 'अड़सठ|अडसठ', 'उनहत्तर|उनहतर',
  'सत्तर', 'इकहत्तर|इकहतर', 'बहत्तर|बहतर', 'तिहत्तर|तिहतर', 'चौहत्तर|चौहतर', 'पचहत्तर|पचत्तर', 'छिहत्तर|छिहतर', 'सतहत्तर|सतत्तर', 'अठहत्तर|अठत्तर', 'उन्यासी|उनासी|उनयासी',
  'अस्सी', 'इक्यासी', 'बयासी', 'तिरासी', 'चौरासी', 'पचासी', 'छियासी', 'सत्तासी', 'अट्ठासी|अठासी', 'नवासी',
  'नब्बे', 'इक्यानवे|इक्यानबे', 'बानवे|बानबे', 'तिरानवे|तिरानबे', 'चौरानवे|चौरानबे', 'पचानवे|पचानबे', 'छियानवे|छियानबे', 'सत्तानवे|सत्तानबे', 'अट्ठानवे|अठानवे|अट्ठानबे', 'निन्यानवे|निन्यानबे',
];
HI.forEach((words, value) => add(words, 'n', value));
add('सौ|सो', 'h', 100);
add('हज़ार|हजार', 't', 1000);

// Telugu: the units and teens, the tens; a tens word followed by a unit is added by the run rule below, and the joined spelling is generated
const TE_UNITS = ['సున్నా|సున్న', 'ఒకటి|ఒక్కటి', 'రెండు', 'మూడు', 'నాలుగు', 'ఐదు|అయిదు', 'ఆరు', 'ఏడు', 'ఎనిమిది', 'తొమ్మిది'];
const TE_TEENS = ['పది', 'పదకొండు', 'పన్నెండు', 'పదమూడు', 'పద్నాలుగు|పధ్నాలుగు', 'పదిహేను', 'పదహారు|పదారు', 'పదిహేడు', 'పద్దెనిమిది', 'పంతొమ్మిది|పందొమ్మిది'];
const TE_TENS = ['ఇరవై|ఇరవయ్యి', 'ముప్పై|ముప్పయ్యి', 'నలభై|నలబై', 'యాభై|యాభయ్యి|ఏభై', 'అరవై|అరవయ్యి', 'డెబ్బై|డెబ్భై', 'ఎనభై|ఎనబై|ఎనభయ్యి', 'తొంభై|తొంబై|తొంభయ్యి'];
TE_UNITS.forEach((words, value) => add(words, 'n', value));
TE_TEENS.forEach((words, i) => add(words, 'n', 10 + i));
TE_TENS.forEach((words, i) => add(words, 'n', (i + 2) * 10));
TE_TENS.forEach((tens, i) => {
  for (let unit = 1; unit <= 9; unit++) for (const joined of [tens.split('|')[0] + TE_UNITS[unit].split('|')[0]]) add(joined, 'n', (i + 2) * 10 + unit);
});
add('వంద|వందల|వందలు|నూరు', 'h', 100);
add('వెయ్యి|వేయి|వేల|వేలు', 't', 1000);

// Kannada: the units, the teens, the tens and the joined spellings (a tens word loses its last vowel sign and takes the unit)
const KN_UNITS = ['ಸೊನ್ನೆ', 'ಒಂದು', 'ಎರಡು', 'ಮೂರು', 'ನಾಲ್ಕು', 'ಐದು', 'ಆರು', 'ಏಳು', 'ಎಂಟು', 'ಒಂಬತ್ತು'];
const KN_TEENS = ['ಹತ್ತು', 'ಹನ್ನೊಂದು', 'ಹನ್ನೆರಡು', 'ಹದಿಮೂರು', 'ಹದಿನಾಲ್ಕು', 'ಹದಿನೈದು', 'ಹದಿನಾರು', 'ಹದಿನೇಳು', 'ಹದಿನೆಂಟು', 'ಹತ್ತೊಂಬತ್ತು'];
const KN_TENS = ['ಇಪ್ಪತ್ತು', 'ಮೂವತ್ತು', 'ನಲವತ್ತು', 'ಐವತ್ತು', 'ಅರವತ್ತು', 'ಎಪ್ಪತ್ತು', 'ಎಂಬತ್ತು', 'ತೊಂಬತ್ತು'];
const KN_VOWEL_SIGN: Readonly<Record<string, string>> = { ಒ: 'ೊ', ಎ: 'ೆ', ಐ: 'ೈ', ಆ: 'ಾ', ಏ: 'ೇ', ಈ: 'ೀ', ಇ: 'ಿ', ಉ: 'ು' };
KN_UNITS.forEach((word, value) => add(word, 'n', value));
KN_TEENS.forEach((word, i) => add(word, 'n', 10 + i));
KN_TENS.forEach((tens, i) => {
  const base = (i + 2) * 10;
  add(tens, 'n', base);
  const stem = tens.slice(0, -1); // without the final "u" sign
  add(stem, 'n', base); // "ಇಪ್ಪತ್ತ ಮೂರು": the stem as a word of its own
  for (let unit = 1; unit <= 9; unit++) {
    const word = KN_UNITS[unit];
    const first = word[0];
    const joined = KN_VOWEL_SIGN[first] ? stem + KN_VOWEL_SIGN[first] + word.slice(1) : stem + word;
    add(joined, 'n', base + unit);
  }
});
['ಇನ್ನೂರು', 'ಮುನ್ನೂರು', 'ನಾನೂರು', 'ಐನೂರು', 'ಆರುನೂರು', 'ಏಳುನೂರು', 'ಎಂಟುನೂರು', 'ಒಂಬೈನೂರು'].forEach((word, i) => {
  add(word, 'n', (i + 2) * 100);
  add(word.slice(0, -1), 'n', (i + 2) * 100);
});
add('ನೂರು|ನೂರ', 'h', 100);
add('ಸಾವಿರ|ಸಾವಿರಾ', 't', 1000);

const WORD = /[\p{L}\p{M}]+/gu;
const UNIT_AFTER = new RegExp(String.raw`^(?:${UNIT_PATTERN})$`, 'iu');

interface Piece {
  start: number;
  end: number;
  entry: Entry;
  word: string;
}

/** May `next` be added to `current` as the rest of one spoken number ("sixty" + "two", "two hundred" + "fifty")? */
function joins(current: number, next: number): boolean {
  if (current >= 100 && current % 100 === 0) return next < 100;
  if (current >= 20 && current < 100 && current % 10 === 0) return next < 10;
  if (current > 100 && current % 100 >= 20 && current % 10 === 0) return next < 10;
  return false;
}

/** The numbers of a run of number words: each as its value and the words it covers. */
function evaluate(run: Piece[]): Array<{ from: number; to: number; value: number }> {
  const out: Array<{ from: number; to: number; value: number }> = [];
  let total = 0;
  let current = 0;
  let from = -1;
  let to = -1;
  let open = false;
  const flush = (): void => {
    if (open) out.push({ from, to, value: total + current });
    total = 0;
    current = 0;
    open = false;
  };
  for (const piece of run) {
    const { kind, value } = piece.entry;
    if (kind === 'and') continue;
    if (kind === 'n') {
      if (open && current > 0 && joins(current, value)) {
        current += value;
        to = piece.end;
        continue;
      }
      if (open && current === 0 && total > 0 && value < 1000) {
        current = value;
        to = piece.end;
        continue;
      }
      flush();
      from = piece.start;
      to = piece.end;
      current = value;
      open = true;
    } else if (kind === 'h') {
      if (!open) {
        from = piece.start;
        open = true;
        current = 100;
      } else if (current > 0 && current < 100) current *= 100;
      else if (current === 0) current = 100;
      else {
        flush();
        from = piece.start;
        open = true;
        current = 100;
      }
      to = piece.end;
    } else {
      if (!open) {
        from = piece.start;
        open = true;
        current = 1;
      }
      total += (current || 1) * 1000;
      current = 0;
      to = piece.end;
    }
  }
  flush();
  return out;
}

export interface NumberWords {
  /** The text with number words replaced by digits. */
  text: string;
  /** How many numbers were replaced. */
  changed: number;
}

export function numberWordsToDigits(input: string): NumberWords {
  const pieces: Piece[] = [];
  for (const match of input.matchAll(WORD)) {
    const entry = TABLE.get(fold(match[0]));
    pieces.push({ start: match.index!, end: match.index! + match[0].length, entry: entry ?? { kind: 'n', value: -1 }, word: match[0] });
  }
  // group the number words that follow each other, separated by spaces or hyphens only
  const replacements: Array<{ start: number; end: number; digits: string }> = [];
  let i = 0;
  while (i < pieces.length) {
    if (pieces[i].entry.value < 0 || pieces[i].entry.kind === 'and') {
      i++;
      continue;
    }
    const run: Piece[] = [pieces[i]];
    let j = i + 1;
    while (j < pieces.length && /^[\s-]+$/u.test(input.slice(pieces[j - 1].end, pieces[j].start))) {
      const entry = pieces[j].entry;
      if (entry.value < 0) break;
      // "and" joins only inside a number ("one hundred and five")
      if (entry.kind === 'and') {
        const last = run[run.length - 1].entry.kind;
        const next = pieces[j + 1];
        if ((last === 'h' || last === 't') && next && next.entry.value >= 0 && next.entry.kind === 'n' && /^[\s-]+$/u.test(input.slice(pieces[j].end, next.start))) {
          run.push(pieces[j]);
          j++;
          continue;
        }
        break;
      }
      run.push(pieces[j]);
      j++;
    }
    for (const found of evaluate(run)) {
      const covered = run.filter((piece) => piece.start >= found.from && piece.end <= found.to && piece.entry.kind !== 'and');
      // a lone "one" is often "a": read it only when a unit follows
      if (covered.length === 1 && found.value === 1) {
        const after = pieces[pieces.indexOf(covered[0]) + 1];
        if (!after || !UNIT_AFTER.test(after.word) || !/^\s+$/u.test(input.slice(covered[0].end, after.start))) continue;
      }
      replacements.push({ start: found.from, end: found.to, digits: String(found.value) });
    }
    i = j;
  }
  let text = input;
  for (const { start, end, digits } of [...replacements].sort((a, b) => b.start - a.start)) text = text.slice(0, start) + digits + text.slice(end);
  return { text, changed: replacements.length };
}
