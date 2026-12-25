/** The midnight UTC of `YYYY-MM-DD`, or null when no such day exists: 31 February is refused, never moved to March. */
export function calendarDay(value: string): Date | null {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}
