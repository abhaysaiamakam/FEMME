import { describe, expect, it } from 'vitest';

import {
  getRequestId,
  isValidRequestId,
  resolveRequestId,
  runWithRequestContext,
} from '../request-context.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('request IDs', () => {
  it.each([
    'c2061f78-e7c1-4db0-8b0d-4700d7c25e14',
    '01J9ZQ3H4K5M6N7P8Q9R0S1T2V',
    'trace:abc.def-123',
  ])('accepts a well-formed client ID %s', (value) => {
    expect(isValidRequestId(value)).toBe(true);
    expect(resolveRequestId(value)).toBe(value);
  });

  it.each([
    ['too short', 'abc'],
    ['too long', 'a'.repeat(129)],
    ['log injection', 'abc12345\n{"level":"fatal"}'],
    ['spaces', 'abc 12345 xyz'],
    ['html', '<script>alert(1)</script>'],
    ['non-string', 12345678],
    ['missing', undefined],
  ])('replaces an unsafe ID (%s) with a generated UUID', (_label, value) => {
    expect(resolveRequestId(value)).toMatch(UUID_PATTERN);
  });

  it('uses the first value of a repeated header only if it is valid', () => {
    expect(resolveRequestId(['valid-id-0001', 'other-id-0002'])).toBe('valid-id-0001');
    expect(resolveRequestId(['bad id', 'valid-id-0002'])).toMatch(UUID_PATTERN);
  });
});

describe('request context isolation', () => {
  it('keeps each concurrent async flow on its own request ID', async () => {
    const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    const results = await Promise.all(
      Array.from({ length: 200 }, (_, index) => {
        const requestId = `concurrent-${String(index).padStart(4, '0')}`;

        return runWithRequestContext({ requestId }, async () => {
          const seen: Array<string | undefined> = [getRequestId()];
          await delay(Math.floor(Math.random() * 5));
          seen.push(getRequestId());
          await Promise.resolve();
          seen.push(getRequestId());
          return { requestId, seen };
        });
      }),
    );

    for (const { requestId, seen } of results) {
      expect(seen).toEqual([requestId, requestId, requestId]);
    }
    expect(getRequestId()).toBeUndefined();
  });

  it('nested contexts override and then restore the outer ID', () => {
    runWithRequestContext({ requestId: 'outer-000001' }, () => {
      runWithRequestContext({ requestId: 'inner-000001' }, () => {
        expect(getRequestId()).toBe('inner-000001');
      });
      expect(getRequestId()).toBe('outer-000001');
    });
  });
});
