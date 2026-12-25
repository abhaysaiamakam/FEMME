import type { PolicyConfig } from './config.js';

export interface KindStatLike {
  shown: number;
  opened: number;
  acted: number;
  dismissed: number;
  snoozed: number;
  withdrawn: number;
  dismissStreak: number;
  pausedUntil: Date | null;
  openHours: number[];
}

export type StatAction = 'SHOWN' | 'OPENED' | 'ACTED' | 'DISMISSED' | 'SNOOZED' | 'WITHDRAWN';

export const emptyStat = (): KindStatLike => ({ shown: 0, opened: 0, acted: 0, dismissed: 0, snoozed: 0, withdrawn: 0, dismissStreak: 0, pausedUntil: null, openHours: Array.from({ length: 24 }, () => 0) });

export interface StatChange {
  stat: KindStatLike;
  /** Set when this dismissal made the kind pause: she is told (D6), the engine never turns a kind off silently. */
  newlyPaused: boolean;
}

/**
 * What an action does to the counts of one kind for one woman (M14.4 D6, D28). Three dismissals in a row, with no open between, pause the
 * kind for 30 days; opening or acting ends the run. Pure: the store only saves the result.
 */
export function applyAction(stat: KindStatLike, action: StatAction, now: Date, localHourOfAction: number, cfg: PolicyConfig): StatChange {
  const next: KindStatLike = { ...stat, openHours: [...stat.openHours] };
  let newlyPaused = false;
  switch (action) {
    case 'SHOWN': next.shown += 1; break;
    case 'OPENED':
      next.opened += 1;
      next.dismissStreak = 0;
      next.openHours[localHourOfAction % 24] = (next.openHours[localHourOfAction % 24] ?? 0) + 1;
      break;
    case 'ACTED': next.acted += 1; next.dismissStreak = 0; break;
    case 'DISMISSED':
      next.dismissed += 1;
      next.dismissStreak += 1;
      if (next.dismissStreak >= cfg.pause.dismissStreak) {
        next.pausedUntil = new Date(now.getTime() + cfg.pause.days * 86_400_000);
        next.dismissStreak = 0;
        newlyPaused = true;
      }
      break;
    case 'SNOOZED': next.snoozed += 1; break;
    case 'WITHDRAWN': next.withdrawn += 1; break;
  }
  return { stat: next, newlyPaused };
}

export const isPaused = (stat: Pick<KindStatLike, 'pausedUntil'> | undefined, now: Date): boolean => !!stat?.pausedUntil && stat.pausedUntil.getTime() > now.getTime();
