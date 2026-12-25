/**
 * The phone signals FEMME may take with her permission (M17.1, BEH-010 to BEH-022). Daily totals only: no hour, no app name, no message,
 * no keystroke, no location (BEH-054). What a platform does not give is refused, never guessed (BEH-051).
 */
export const PLATFORMS = ['ANDROID', 'IOS'] as const;
export type Platform = (typeof PLATFORMS)[number];

export const APP_CATEGORIES = ['SOCIAL', 'ENTERTAINMENT', 'PRODUCTIVITY', 'COMMUNICATION', 'HEALTH', 'OTHER'] as const;
export type AppCategory = (typeof APP_CATEGORIES)[number];

export interface SignalSpec {
  title: string;
  /** What is kept, in words she is shown before she switches it on. */
  keeps: string;
  max: number;
  platforms: readonly Platform[];
  /** The smallest difference from her usual, in this signal's unit, worth asking about. */
  floor: number;
  /** A change may be put to her as a question. Charging and battery never are (BEH-034), nor is how she uses FEMME. */
  asks: boolean;
}

const BOTH = PLATFORMS;
const ANDROID: readonly Platform[] = ['ANDROID'];
const spec = (title: string, keeps: string, max: number, platforms: readonly Platform[], floor: number, asks: boolean): SignalSpec => ({ title, keeps, max, platforms, floor, asks });

export const SIGNALS = {
  SCREEN_MINUTES: spec('Screen time', 'minutes of screen use each day', 1440, ANDROID, 60, true),
  NIGHT_MINUTES: spec('Late-night phone use', 'minutes of use during your night hours', 1440, ANDROID, 30, true),
  PICKUPS: spec('Phone pickups', 'how many times a day you picked up your phone', 2000, ANDROID, 20, true),
  APP_CATEGORY_MINUTES: spec('Time by kind of app', 'minutes per kind of app, never which app or what you did in it', 1440, ANDROID, 45, false),
  ACTIVE_MINUTES: spec('Daily movement', 'minutes of movement from a health source you allow', 1440, BOTH, 20, true),
  STEPS: spec('Steps', 'the number of steps your phone counted each day', 100000, BOTH, 1500, true),
  CHARGING_SESSIONS: spec('Charging times', 'how many times a day you charged your phone', 100, BOTH, 2, false),
  CHARGING_MINUTES: spec('Charging duration', 'minutes your phone was charging each day', 1440, BOTH, 60, false),
  BATTERY_USED_PERCENT: spec('Battery use', 'how much battery was used each day', 1000, ANDROID, 30, false),
  NOTIFICATIONS_OPENED: spec('FEMME notifications', 'how many FEMME notifications you opened', 500, BOTH, 3, false),
  FEMME_USES: spec('FEMME use', 'how many times a day you used a FEMME feature', 5000, BOTH, 5, false),
} as const satisfies Record<string, SignalSpec>;

export type SignalKey = keyof typeof SIGNALS;
export const SIGNAL_KEYS = Object.keys(SIGNALS) as SignalKey[];
export const isSignalKey = (value: string): value is SignalKey => Object.hasOwn(SIGNALS, value);
