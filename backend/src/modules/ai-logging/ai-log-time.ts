/**
 * What a woman's time words mean, in her own zone (M13.5 D5). FEMME's code resolves them, never a model: "today", "yesterday",
 * "last night", "two days ago", a weekday, a date, a clock time with am or pm. **A part of a day is not a time**: "this morning" is
 * that day, and a clock time exists only when she said one. A bare "at 9" has no am or pm, so it is not read (it is asked).
 * A date in the future is never read.
 */
export interface TimeMention {
  /** Where the words are in her message. */
  start: number;
  end: number;
  text: string;
  kind: 'DAY' | 'CLOCK';
  /** DAY: the civil day in her zone, YYYY-MM-DD. */
  date?: string;
  /** DAY: she named a part of the day ("this morning", "last night"); it is context, never a time. */
  part?: 'MORNING' | 'AFTERNOON' | 'EVENING' | 'NIGHT';
  /** CLOCK: 24-hour time she stated. */
  hh?: number;
  mm?: number;
}

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, a: 1 };
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

export function civilDay(instant: Date, zone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);
}

export function addDays(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

/** The UTC instant at which a wall-clock time happens in a zone. */
export function zonedInstant(day: string, hh: number, mm: number, zone: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const offsetAt = (at: number) => {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(at));
    const get = (type: string) => Number(parts.find((part) => part.type === type)!.value);
    return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) - at;
  };
  const first = guess - offsetAt(guess);
  return new Date(guess - offsetAt(first));
}

const isoDay = (y: number, m: number, d: number): string | null => {
  const text = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const back = new Date(`${text}T00:00:00Z`);
  return Number.isNaN(back.getTime()) || back.toISOString().slice(0, 10) !== text ? null : text;
};

/** Every time expression in the text, in order, resolved for her day and zone. A mention that cannot be resolved safely is left out. */
export function findTimes(text: string, now: Date, zone: string, options: { future?: boolean } = {}): TimeMention[] {
  const today = civilDay(now, zone);
  const found: TimeMention[] = [];
  const add = (match: RegExpMatchArray, mention: Omit<TimeMention, 'start' | 'end' | 'text'>) => {
    const start = match.index!;
    found.push({ start, end: start + match[0].length, text: match[0], ...mention });
  };
  // a due date is ahead of her: only then are days after today read (the next such date, not a past one)
  const notFuture = (day: string | null): day is string => day !== null && (options.future === true || day <= today);

  for (const m of text.matchAll(/\bthe day before yesterday\b/gi)) add(m, { kind: 'DAY', date: addDays(today, -2) });
  for (const m of text.matchAll(/\b(?<!the day before )yesterday(?:\s+(morning|afternoon|evening|night))?\b/gi)) add(m, { kind: 'DAY', date: addDays(today, -1), ...(m[1] ? { part: m[1].toUpperCase() as TimeMention['part'] } : {}) });
  for (const m of text.matchAll(/\b(?:today|this\s+(morning|afternoon|evening)|tonight)\b/gi)) {
    const part = m[1] ? (m[1].toUpperCase() as TimeMention['part']) : /tonight/i.test(m[0]) ? 'NIGHT' : undefined;
    add(m, { kind: 'DAY', date: today, ...(part ? { part } : {}) });
  }
  for (const m of text.matchAll(/\bsince\s+(?:the\s+)?(morning|afternoon|evening)\b/gi)) add(m, { kind: 'DAY', date: today, part: m[1].toUpperCase() as TimeMention['part'] });
  for (const m of text.matchAll(/\blast\s+night\b/gi)) add(m, { kind: 'DAY', date: addDays(today, -1), part: 'NIGHT' });
  for (const m of text.matchAll(/\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|a)\s+days?\s+ago\b/gi)) {
    const n = /^\d/.test(m[1]) ? Number(m[1]) : NUMBER_WORDS[m[1].toLowerCase()];
    if (n >= 1 && n <= 60) add(m, { kind: 'DAY', date: addDays(today, -n) });
  }
  // a weekday: the most recent one before today; "on Monday" said on a Monday is ambiguous and is not read
  for (const m of text.matchAll(/\b(?:on|last)\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/gi)) {
    const target = WEEKDAYS.indexOf(m[1].toLowerCase());
    const back = (weekdayOf(today) - target + 7) % 7;
    if (back > 0) add(m, { kind: 'DAY', date: addDays(today, -back) });
  }
  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    const day = isoDay(Number(m[1]), Number(m[2]), Number(m[3]));
    if (notFuture(day)) add(m, { kind: 'DAY', date: day });
  }
  const monthPattern = MONTHS.map((name) => name.slice(0, 3)).join('|');
  const year = Number(today.slice(0, 4));
  const resolveMonthDay = (name: string, d: number): string | null => {
    const month = MONTHS.findIndex((full) => full.startsWith(name.slice(0, 3).toLowerCase())) + 1;
    const thisYear = isoDay(year, month, d);
    if (options.future) return thisYear && thisYear >= today ? thisYear : isoDay(year + 1, month, d);
    return thisYear && thisYear <= today ? thisYear : isoDay(year - 1, month, d);
  };
  for (const m of text.matchAll(new RegExp(`\\b(?:on\\s+)?(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?\\s+(${monthPattern})[a-z]*\\b`, 'gi'))) {
    const day = resolveMonthDay(m[2], Number(m[1]));
    if (day) add(m, { kind: 'DAY', date: day });
  }
  for (const m of text.matchAll(new RegExp(`\\b(${monthPattern})[a-z]*\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!\\s*(?:am|pm|:))`, 'gi'))) {
    const day = resolveMonthDay(m[1], Number(m[2]));
    if (day) add(m, { kind: 'DAY', date: day });
  }

  // clock times: only with am or pm, or in 24-hour form with minutes
  for (const m of text.matchAll(/\b(?:at\s+)?(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)\b/gi)) {
    let hh = Number(m[1]) % 12;
    if (m[3].toLowerCase() === 'pm') hh += 12;
    add(m, { kind: 'CLOCK', hh, mm: m[2] ? Number(m[2]) : 0 });
  }
  for (const m of text.matchAll(/\bat\s+([01]?\d|2[0-3]):([0-5]\d)\b(?!\s*(?:am|pm))/gi)) add(m, { kind: 'CLOCK', hh: Number(m[1]), mm: Number(m[2]) });

  // overlapping matches (a month and day inside a longer date): keep the longest
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  const kept: TimeMention[] = [];
  for (const mention of found) if (!kept.some((other) => mention.start < other.end && other.start < mention.end)) kept.push(mention);
  return kept;
}

/**
 * A date she may know only in part: "in 2019" is a year, "in March 2019" a month, "on 3 March 2019" a day. Never after today. Returns the
 * value as "2019", "2019-03" or "2019-03-05" with her words, or null. A bare number is not a year: it needs a word before it.
 */
export function findPartial(text: string, now: Date, zone: string): { value: string; words: string } | null {
  const today = civilDay(now, zone);
  const thisYear = Number(today.slice(0, 4));
  const names = MONTHS.map((name) => name.slice(0, 3)).join('|');
  const explicit = (y: number, m: number, d: number, words: string) => {
    const value = isoDay(y, m, d);
    return value && value <= today && y >= 1900 ? { value, words } : null;
  };
  const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(text);
  if (iso) { const hit = explicit(Number(iso[1]), Number(iso[2]), Number(iso[3]), iso[0]); if (hit) return hit; }
  const dmy = new RegExp(`\\b(?:on\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${names})[a-z]*\\s+(\\d{4})\\b`, 'i').exec(text);
  if (dmy) { const hit = explicit(Number(dmy[3]), MONTHS.findIndex((full) => full.startsWith(dmy[2].toLowerCase())) + 1, Number(dmy[1]), dmy[0].trim()); if (hit) return hit; }
  const mdy = new RegExp(`\\b(${names})[a-z]*\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'i').exec(text);
  if (mdy) { const hit = explicit(Number(mdy[3]), MONTHS.findIndex((full) => full.startsWith(mdy[1].toLowerCase())) + 1, Number(mdy[2]), mdy[0].trim()); if (hit) return hit; }
  const month = /\b(?:in\s+|since\s+|from\s+)?(january|february|march|april|may|june|july|august|september|october|november|december)\s+(?:of\s+)?(\d{4})\b/i.exec(text);
  if (month) {
    const number = MONTHS.indexOf(month[1].toLowerCase()) + 1;
    const value = `${month[2]}-${String(number).padStart(2, '0')}`;
    if (Number(month[2]) >= 1900 && value <= today.slice(0, 7)) return { value, words: month[0].trim() };
  }
  const year = /\b(?:in|since|from|back in|during|around|about)\s+(\d{4})\b/i.exec(text);
  if (year && Number(year[1]) >= 1900 && Number(year[1]) <= thisYear) return { value: year[1], words: year[0] };
  if (/\blast year\b/i.test(text)) return { value: String(thisYear - 1), words: 'last year' };
  if (/\bthis year\b/i.test(text)) return { value: String(thisYear), words: 'this year' };
  const ago = /\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s+years?\s+ago\b/i.exec(text);
  if (ago) {
    const n = /^\d/.test(ago[1]) ? Number(ago[1]) : NUMBER_WORDS[ago[1].toLowerCase()];
    if (n >= 1 && n <= 80) return { value: String(thisYear - n), words: ago[0] };
  }
  const near = findTimes(text, now, zone).find((mention) => mention.kind === 'DAY');
  return near?.date ? { value: near.date, words: near.text } : null;
}
