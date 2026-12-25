import { describe, expect, it } from 'vitest';

import { isExactInstant } from '../dto/exact-instant.js';

describe('the plain time fields of the M10.1 records', () => {
  it('accept a real date and time with an offset', () => {
    for (const value of ['2026-03-01T10:00:00Z', '2026-03-01T10:00:00.123+05:30', '2024-02-29T23:59:59-08:00']) {
      expect(isExactInstant(value), value).toBe(true);
    }
  });

  it('refuse anything vaguer, without an offset, or impossible, so no precision is invented', () => {
    for (const value of ['2026', '2026-03', '2026-03-01', '2026-03-01T10:00', '2026-03-01T10:00:00', '2026-001', '2026-W10', '20260301', '2026-02-30T10:00:00Z', '2025-02-29T10:00:00Z', '2026-03-01T24:00:00Z', '2026-03-01T25:00:00Z', '', ' ', 5, null, undefined, ['2026-03-01T10:00:00Z'], 'x'.repeat(5000)]) {
      expect(isExactInstant(value), String(value).slice(0, 30)).toBe(false);
    }
  });
});
