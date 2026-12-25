import { describe, expect, it } from 'vitest';

import { IntelligenceResponseError, calendarDate } from '../validation-helpers.js';

describe('calendarDate (TD-81: an impossible date is a refusal, never a RangeError)', () => {
  it('accepts real dates, including a leap day and a year end', () => {
    for (const value of ['2026-01-01', '2024-02-29', '2025-12-31', '0001-01-01', '9999-12-31']) expect(calendarDate(value, 'd')).toBe(value);
  });

  it.each(['2026-13-01', '2026-00-10', '2026-02-30', '2025-02-29', '2026-04-31', '2026-01-32', '2026-1-1', '26-01-01', '2026-01-01T00:00:00Z', ' 2026-01-01', '', 'not a date', '٢٠٢٦-٠١-٠١'])('refuses %j with the validator\'s own error', (value) => {
    expect(() => calendarDate(value, 'd')).toThrow(IntelligenceResponseError);
  });

  it.each([null, undefined, 20260101, true, [], {}, ['2026-01-01']])('refuses the non-text value %j with the validator\'s own error', (value) => {
    expect(() => calendarDate(value, 'd')).toThrow(IntelligenceResponseError);
  });
});
