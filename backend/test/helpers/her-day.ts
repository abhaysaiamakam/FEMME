/**
 * The civil day in the zone the app gives a woman who has set none (Asia/Kolkata, `DEFAULT_TIME_ZONE`). Tests that build records "n days ago"
 * must count days the way the app does for her, not in UTC: between 18:30 and 24:00 UTC her day is already the next one, and a test that
 * counts in UTC is one day off exactly then (found in M13.4 when a full run crossed that hour).
 */
export const HER_TEST_ZONE = 'Asia/Kolkata';

export const dayIn = (instant: Date, zone: string = HER_TEST_ZONE): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);

/** The day `days` days before today, in her zone. */
export const ago = (days: number, now: Date = new Date()): string => dayIn(new Date(now.getTime() - days * 86_400_000));
