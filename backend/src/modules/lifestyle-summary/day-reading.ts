/** Her calendar day for an instant in her own zone, YYYY-MM-DD; an unknown zone falls back to UTC. */
export function dayInZone(at: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  } catch {
    return at.toISOString().slice(0, 10);
  }
}

export const addDays = (day: string, days: number): string => new Date(new Date(`${day}T00:00:00.000Z`).getTime() + days * 86_400_000).toISOString().slice(0, 10);

/**
 * The day an entry belongs to, from the dates a log entry declares (`startedAt` / `startedOn`, or `occurredAt` / `occurredOn`): an instant is read in her own
 * time zone, a date she gave is kept as she gave it. An entry whose date she does not know has no day (null) and is counted as undated, never guessed.
 */
export function entryDay(row: Record<string, unknown>, prefix: 'started' | 'occurred', timeZone: string): string | null {
  const at = row[`${prefix}At`];
  if (typeof at === 'string' || at instanceof Date) {
    const instant = new Date(at as string);
    if (!Number.isNaN(instant.getTime())) return dayInZone(instant, timeZone);
  }
  const on = row[`${prefix}On`];
  const value = typeof on === 'string' ? on : on && typeof on === 'object' && typeof (on as { value?: unknown }).value === 'string' ? (on as { value: string }).value : null;
  return value && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null;
}
