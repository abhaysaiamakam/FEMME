import type { AiRetention } from '../../generated/prisma/client.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** What she gets when she has chosen nothing (plan D3, DD-031). */
export const DEFAULT_AI_RETENTION: AiRetention = 'DAYS_30';

/**
 * How long a conversation is kept after its last message, by her choice. "This conversation only" keeps it for the day it happens in
 * (24 hours after its last message) so a reply can be read back; null means it stays until she deletes it. Engineering placeholders
 * for the retention policy: not legally reviewed (M6.4).
 */
export const RETENTION_PERIOD_MS: Record<AiRetention, number | null> = {
  SESSION_ONLY: DAY,
  DAYS_30: 30 * DAY,
  DAYS_90: 90 * DAY,
  UNTIL_DELETED: null,
};

/** When a conversation ends up removed by her choice, or null if it never is. */
export function expiryOf(lastMessageAt: Date, retention: AiRetention): Date | null {
  const period = RETENTION_PERIOD_MS[retention];
  return period === null ? null : new Date(lastMessageAt.getTime() + period);
}
