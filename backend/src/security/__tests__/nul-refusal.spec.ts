import { BadRequestException, type ExecutionContext } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { NulRefusalGuard, NulRefusalPipe, containsNul } from '../nul-refusal.js';

const context = (request: object, type = 'http') =>
  ({ getType: () => type, switchToHttp: () => ({ getRequest: () => request }) }) as unknown as ExecutionContext;

describe('containsNul', () => {
  it.each([
    ['a string', 'a\u0000b'],
    ['a NUL alone', '\u0000'],
    ['a nested value', { a: { b: [1, { c: 'x\u0000' }] } }],
    ['an object key', { ['k\u0000']: 1 }],
    ['an array', ['ok', 'no\u0000']],
    ['an upload name', { originalname: 'a\u0000.pdf', buffer: Buffer.from('x'), size: 1 }],
    ['an upload field name', { originalname: 'a.pdf', fieldname: 'f\u0000', buffer: Buffer.from('x') }],
  ])('finds it in %s', (_label, value) => {
    expect(containsNul(value)).toBe(true);
  });

  it.each([
    ['ordinary text', 'Cramps, worse today'],
    ['newlines and tabs', 'a\nb\tc\r\n'],
    ['emoji and Indian scripts', '🩸 पेट दर्द தலைவலி'],
    ['a literal backslash-zero and a literal percent-00', '\\0 and %00'],
    ['other control characters', '\u0001\u001f\u007f'],
    ['non-text values', { n: 0, b: false, z: null, u: undefined, d: new Date(0) }],
    ['a file whose bytes hold zeros', { originalname: 'scan.pdf', buffer: Buffer.from([0, 0, 1]), size: 3 }],
    ['raw bytes', Buffer.from([0, 1, 2])],
    ['nothing', undefined],
  ])('does not flag %s', (_label, value) => {
    expect(containsNul(value)).toBe(false);
  });

  it('survives very deep and circular values', () => {
    let deep: unknown = 'x\u0000';
    for (let i = 0; i < 100_000; i += 1) deep = [deep];
    expect(containsNul(deep)).toBe(true);
    const loop: Record<string, unknown> = { a: 'ok' };
    loop.self = loop;
    expect(containsNul(loop)).toBe(false);
  });
});

describe('the guard and the pipe', () => {
  it.each(['body', 'query', 'params', 'cookies'])('refuse a NUL in the %s with the same 400', (part) => {
    expect(() => new NulRefusalGuard().canActivate(context({ [part]: { a: '\u0000' } }))).toThrow(BadRequestException);
    expect(() => new NulRefusalGuard().canActivate(context({ [part]: { a: '\u0000' } }))).toThrow('Text must not contain the NUL character');
  });

  it('let a clean request and a non-HTTP context through', () => {
    expect(new NulRefusalGuard().canActivate(context({ body: { a: 'ok' }, query: {}, params: {} }))).toBe(true);
    expect(new NulRefusalGuard().canActivate(context({ body: '\u0000' }, 'rpc'))).toBe(true);
  });

  it('pass a clean value through unchanged and refuse the rest', () => {
    const value = { a: 'ok' };
    expect(new NulRefusalPipe().transform(value, { type: 'body' })).toBe(value);
    expect(() => new NulRefusalPipe().transform({ a: '\u0000' }, { type: 'body' })).toThrow(BadRequestException);
  });
});
