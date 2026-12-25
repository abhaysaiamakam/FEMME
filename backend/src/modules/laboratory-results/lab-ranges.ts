/**
 * The reference range a report printed, read as numbers only when it plainly is an interval (M5.5 stage B; DOC-051,
 * DOC-054). Nothing is invented: a range that is not a plain interval is not read, and where a value falls is said only
 * when both the value and its own printed range are plain numbers in the same printed unit.
 */
export interface PrintedRange {
  low: string | null;
  high: string | null;
  /** True for "<5" or "up to 5" style upper limits that exclude the limit itself. */
  highExclusive: boolean;
  lowExclusive: boolean;
}

const NUMBER = String.raw`-?\d+(?:\.\d+)?`;
const BETWEEN = new RegExp(String.raw`^(${NUMBER})\s*(?:-|–|—|to)\s*(${NUMBER})$`, 'i');
const BELOW = new RegExp(String.raw`^(?:<|less than|below)\s*(${NUMBER})$`, 'i');
const AT_MOST = new RegExp(String.raw`^(?:<=|≤|up to|upto|max|maximum)\s*(${NUMBER})$`, 'i');
const ABOVE = new RegExp(String.raw`^(?:>|more than|above|greater than)\s*(${NUMBER})$`, 'i');
const AT_LEAST = new RegExp(String.raw`^(?:>=|≥|min|minimum|at least)\s*(${NUMBER})$`, 'i');

export function parsePrintedRange(text: string | null | undefined): PrintedRange | null {
  if (!text) return null;
  const plain = text.replace(/,(?=\d)/g, '.').replace(/\s+/g, ' ').trim();
  if (plain.length > 64) return null;
  let match = BETWEEN.exec(plain);
  if (match) return Number(match[1]) <= Number(match[2]) ? { low: match[1], high: match[2], lowExclusive: false, highExclusive: false } : null;
  if ((match = BELOW.exec(plain))) return { low: null, high: match[1], lowExclusive: false, highExclusive: true };
  if ((match = AT_MOST.exec(plain))) return { low: null, high: match[1], lowExclusive: false, highExclusive: false };
  if ((match = ABOVE.exec(plain))) return { low: match[1], high: null, lowExclusive: true, highExclusive: false };
  if ((match = AT_LEAST.exec(plain))) return { low: match[1], high: null, lowExclusive: false, highExclusive: false };
  return null;
}

export type RangePosition = 'BELOW' | 'WITHIN' | 'ABOVE' | 'NOT_READ';

/** Where a value falls against its own printed range: a position, never a judgement. */
export function positionInRange(value: string | null, range: PrintedRange | null): RangePosition {
  if (value === null || range === null || !/^-?\d+(?:\.\d+)?$/.test(value)) return 'NOT_READ';
  const number = Number(value);
  if (range.low !== null) {
    const low = Number(range.low);
    if (range.lowExclusive ? number <= low : number < low) return 'BELOW';
  }
  if (range.high !== null) {
    const high = Number(range.high);
    if (range.highExclusive ? number >= high : number > high) return 'ABOVE';
  }
  return 'WITHIN';
}
