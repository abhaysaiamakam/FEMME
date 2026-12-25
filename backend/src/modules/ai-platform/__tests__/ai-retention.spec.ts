import { describe, expect, it } from 'vitest';

import { DEFAULT_AI_RETENTION, expiryOf, RETENTION_PERIOD_MS } from '../ai-retention.js';

const DAY = 86_400_000;

describe('AI retention choices (M13.1, D3)', () => {
  it('holds the periods the owner approved: a day, 30, 90, or until she deletes, defaulting to 30 days', () => {
    expect(DEFAULT_AI_RETENTION).toBe('DAYS_30');
    expect(RETENTION_PERIOD_MS).toEqual({ SESSION_ONLY: DAY, DAYS_30: 30 * DAY, DAYS_90: 90 * DAY, UNTIL_DELETED: null });
  });
  it('works out when a conversation expires from its last message, or never', () => {
    const last = new Date('2026-12-01T10:00:00Z');
    expect(expiryOf(last, 'DAYS_90')?.toISOString()).toBe('2027-03-01T10:00:00.000Z');
    expect(expiryOf(last, 'SESSION_ONLY')?.toISOString()).toBe('2026-12-02T10:00:00.000Z');
    expect(expiryOf(last, 'UNTIL_DELETED')).toBeNull();
  });
});
