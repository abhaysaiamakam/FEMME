import { describe, expect, it } from 'vitest';

import { canonicalize, containsMalformedUnicode, containsNul, exceedsDepth, sha256Hex } from '../canonical-json.js';

describe('canonical JSON (INT-007)', () => {
  it('sorts keys at every depth and removes whitespace, so key order never changes the bytes', () => {
    expect(canonicalize({ b: 1, a: { d: [3, { y: 1, x: 2 }], c: null } })).toBe('{"a":{"c":null,"d":[3,{"x":2,"y":1}]},"b":1}');
    expect(canonicalize({ a: 1, b: 2 })).toBe(canonicalize({ b: 2, a: 1 }));
  });

  it('keeps array order (order is meaningful) and normalises negative zero', () => {
    expect(canonicalize([2, 1])).not.toBe(canonicalize([1, 2]));
    expect(canonicalize({ n: -0 })).toBe('{"n":0}');
  });

  it('refuses values with no single JSON form instead of guessing', () => {
    expect(() => canonicalize({ n: NaN })).toThrow(/Non-finite/);
    expect(() => canonicalize({ n: Infinity })).toThrow(/Non-finite/);
    expect(() => canonicalize({ u: undefined })).toThrow(/Unsupported value/);
    expect(() => canonicalize({ d: new Date() })).toThrow(/Unsupported object/);
    expect(() => canonicalize({ f: () => 1 })).toThrow(/Unsupported value/);
    expect(() => canonicalize({ m: new Map() })).toThrow(/Unsupported object/);
  });

  it('hashes with SHA-256 and detects NUL characters anywhere (TD-75)', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(containsNul({ a: ['x', { b: 'y\u0000' }] })).toBe(true);
    expect(containsNul({ ['k\u0000']: 'v' })).toBe(true);
    expect(containsNul({ a: ['x', { b: 'y' }], n: 1 })).toBe(false);
  });

  it('finds lone surrogates in values and keys, but not valid pairs (F3)', () => {
    expect(containsMalformedUnicode('\ud800')).toBe(true);
    expect(containsMalformedUnicode('a\udc00b')).toBe(true);
    expect(containsMalformedUnicode('\udc00\ud800')).toBe(true); // reversed pair
    expect(containsMalformedUnicode({ ['k\ud800']: 1 })).toBe(true);
    expect(containsMalformedUnicode([{ a: ['\udfff'] }])).toBe(true);
    expect(containsMalformedUnicode('\ud83d\ude00')).toBe(false);
    expect(containsMalformedUnicode({ a: 'plain', b: ['ü', 1, null] })).toBe(false);
  });

  it('measures depth with a bound, so a hostile depth cannot overflow the stack (F3)', () => {
    const deep = (levels: number) => {
      let value: Record<string, unknown> = {};
      for (let i = 0; i < levels; i += 1) value = { a: [value] };
      return value;
    };
    expect(exceedsDepth({}, 0)).toBe(true); // an empty object is one level
    expect(exceedsDepth({}, 1)).toBe(false);
    expect(exceedsDepth(5, 0)).toBe(false);
    expect(exceedsDepth({ a: 1 }, 1)).toBe(false);
    expect(exceedsDepth({ a: {} }, 1)).toBe(true);
    expect(exceedsDepth([[1]], 2)).toBe(false);
    expect(exceedsDepth([[[1]]], 2)).toBe(true);
    expect(exceedsDepth(deep(500_000), 20)).toBe(true);
  });
});
