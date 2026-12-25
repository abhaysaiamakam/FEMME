import { isKindKey, type KindKey } from './proactive-kinds.js';
import type { Switches } from './policy/decide.js';

/** The local hours of each window she may choose (M14.4 D25), end exclusive. */
export const WINDOWS: Readonly<Record<string, { startHour: number; endHour: number }>> = {
  MORNING: { startHour: 9, endHour: 12 },
  AFTERNOON: { startHour: 13, endHour: 17 },
  EVENING: { startHour: 18, endHour: 21 },
};

export interface ProactiveSettings {
  switches: Switches;
  discreet: boolean;
  sensitiveNotify: ReadonlySet<KindKey>;
}

const list = (value: unknown): KindKey[] => (Array.isArray(value) ? value.filter((item): item is KindKey => typeof item === 'string' && isKindKey(item)) : []);

/**
 * Her chosen settings (all off until she says), read from what the one preference store holds for her. Anything missing or unreadable is the
 * safe default: the master switch off, no kind, no notification, a weekly digest, the morning window.
 */
export function readSettings(chosen: Readonly<Record<string, string | string[]>>): ProactiveSettings {
  const digest = chosen['proactive.digestEvery'];
  const window = WINDOWS[typeof chosen['proactive.window'] === 'string' ? (chosen['proactive.window'] as string) : 'MORNING'] ?? WINDOWS.MORNING;
  return {
    switches: {
      master: chosen['proactive.master'] === 'ON',
      kinds: new Set(list(chosen['proactive.kinds'])),
      notifyKinds: new Set(list(chosen['proactive.notify'])),
      digest: digest === 'EACH' || digest === 'DAILY' || digest === 'WEEKLY' ? digest : 'WEEKLY',
      window,
    },
    discreet: chosen['proactive.discreet'] === 'ON',
    sensitiveNotify: new Set(list(chosen['proactive.sensitiveNotify'])),
  };
}
