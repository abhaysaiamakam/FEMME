/**
 * What the intelligence service says beside the rows (M5.3 stage C): dates the document prints, and a confidence level
 * with reasons for each row. Both are optional and untrusted: anything that does not fit is dropped, never repaired,
 * and neither can change a record by itself.
 */
export type DateKind = 'COLLECTED' | 'REPORTED';

export interface DateSuggestion {
  kind: DateKind;
  /** Exactly as printed. */
  printed: string;
  /** A calendar date, only when the printed text has one reading. */
  date: string | null;
  /** Both readings when it has two (03/04/2026): she chooses. */
  readings: string[];
  sourcePage: number;
  evidence: string;
  note: string | null;
}

export interface RowHints {
  confidence: { level: 'HIGH' | 'LOW'; reasons: string[] } | null;
  notes: string[];
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar day, written YYYY-MM-DD. */
export function isCalendarDay(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = DAY.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (year < 1900 || year > 2100) return false;
  const built = new Date(Date.UTC(year, month - 1, day));
  return built.getUTCFullYear() === year && built.getUTCMonth() === month - 1 && built.getUTCDate() === day;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, max: number): string | null => (typeof value === 'string' && value.length > 0 && value.length <= max ? value : null);

/** At most one suggestion of each kind, each well formed; the rest is ignored. */
export function readDateSuggestions(data: unknown): DateSuggestion[] {
  if (!isRecord(data) || !Array.isArray(data.dates)) return [];
  const result = new Map<DateKind, DateSuggestion>();
  for (const entry of data.dates.slice(0, 8)) {
    if (!isRecord(entry) || (entry.kind !== 'COLLECTED' && entry.kind !== 'REPORTED') || result.has(entry.kind)) continue;
    const printed = text(entry.printed, 64);
    const evidence = text(entry.evidence, 240);
    const sourcePage = entry.sourcePage;
    if (!printed || !evidence || !Number.isSafeInteger(sourcePage) || (sourcePage as number) < 1) continue;
    const date = entry.date === null || entry.date === undefined ? null : isCalendarDay(entry.date) ? entry.date : undefined;
    if (date === undefined) continue;
    const readings = Array.isArray(entry.readings) ? entry.readings : [];
    if (readings.length > 2 || !readings.every(isCalendarDay)) continue;
    // one reading or two, never both
    if (date !== null && readings.length > 0) continue;
    result.set(entry.kind, {
      kind: entry.kind,
      printed,
      date,
      readings: [...readings] as string[],
      sourcePage: sourcePage as number,
      evidence,
      note: text(entry.note, 200),
    });
  }
  return [...result.values()];
}

/** The confidence and notes of one row, or nothing when the service did not give them (an older service). */
export function readRowHints(entry: unknown): RowHints {
  const none: RowHints = { confidence: null, notes: [] };
  if (!isRecord(entry)) return none;
  const reasons = Array.isArray(entry.confidenceReasons) ? entry.confidenceReasons.slice(0, 12).map((reason) => text(reason, 200)) : [];
  const notes = Array.isArray(entry.readingNotes) ? entry.readingNotes.slice(0, 8).map((note) => text(note, 300)) : [];
  return {
    confidence:
      (entry.confidence === 'HIGH' || entry.confidence === 'LOW') && reasons.every((reason) => reason !== null)
        ? { level: entry.confidence, reasons: reasons as string[] }
        : null,
    notes: notes.filter((note): note is string => note !== null),
  };
}
