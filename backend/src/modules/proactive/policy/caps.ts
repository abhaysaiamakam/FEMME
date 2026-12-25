import type { PolicyConfig } from './config.js';

export interface HistoryEntry {
  createdAt: Date;
}

export type CapReason = 'CAP_DAY' | 'CAP_WEEK' | 'GAP';

export interface CapStatus {
  /** Whether one more may be made now. */
  open: boolean;
  reasons: CapReason[];
  remainingToday: number;
  remainingThisWeek: number;
}

/** Her calendar day for an instant in her own zone, YYYY-MM-DD. An unknown zone falls back to UTC. */
export function localDay(at: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  } catch {
    return at.toISOString().slice(0, 10);
  }
}

/** Her local hour (0 to 23) for an instant. */
export function localHour(at: Date, timeZone: string): number {
  try {
    const hour = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(at);
    return Number.parseInt(hour, 10) % 24;
  } catch {
    return at.getUTCHours();
  }
}

const HOUR = 3_600_000;

/**
 * The caps (M14.4 D6, PRO-044): at most `perDay` items in her own calendar day, `perWeek` in any rolling 7 days and `gapHours` between them.
 * A digest counts each item. The caps are the **hard ceiling**: nothing the engine learns can raise them (D28).
 */
export function capStatus(history: readonly HistoryEntry[], now: Date, timeZone: string, cfg: PolicyConfig): CapStatus {
  const today = localDay(now, timeZone);
  const inDay = history.filter((entry) => localDay(entry.createdAt, timeZone) === today).length;
  const weekStart = now.getTime() - 7 * 24 * HOUR;
  const inWeek = history.filter((entry) => entry.createdAt.getTime() > weekStart && entry.createdAt.getTime() <= now.getTime()).length;
  const last = history.reduce<number | null>((latest, entry) => (latest === null || entry.createdAt.getTime() > latest ? entry.createdAt.getTime() : latest), null);
  const reasons: CapReason[] = [];
  if (inDay >= cfg.caps.perDay) reasons.push('CAP_DAY');
  if (inWeek >= cfg.caps.perWeek) reasons.push('CAP_WEEK');
  if (last !== null && now.getTime() - last < cfg.caps.gapHours * HOUR) reasons.push('GAP');
  return { open: reasons.length === 0, reasons, remainingToday: Math.max(0, cfg.caps.perDay - inDay), remainingThisWeek: Math.max(0, cfg.caps.perWeek - inWeek) };
}

/** Whether `now` falls in her chosen local window (D25), end exclusive. */
export function inWindow(now: Date, timeZone: string, cfg: PolicyConfig, window?: { startHour: number; endHour: number }): boolean {
  const start = window?.startHour ?? cfg.window.startHour;
  const end = window?.endHour ?? cfg.window.endHour;
  const hour = localHour(now, timeZone);
  return start <= end ? hour >= start && hour < end : hour >= start || hour < end;
}
