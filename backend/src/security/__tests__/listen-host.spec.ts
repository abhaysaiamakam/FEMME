import { describe, expect, it } from 'vitest';

import { resolveListenHost } from '../http-security.js';

describe('resolveListenHost (M6.1 F-06)', () => {
  it('listens on the loopback address unless told otherwise', () => {
    expect(resolveListenHost({})).toBe('127.0.0.1');
  });

  it('takes the address from LISTEN_HOST, so a container can listen on all interfaces', () => {
    expect(resolveListenHost({ LISTEN_HOST: '0.0.0.0' })).toBe('0.0.0.0');
    expect(resolveListenHost({ LISTEN_HOST: ' ::1 ' })).toBe('::1');
  });

  it('refuses an empty or malformed value instead of falling back to all interfaces', () => {
    for (const value of ['', '  ', 'a b', 'host/x']) expect(() => resolveListenHost({ LISTEN_HOST: value }), JSON.stringify(value)).toThrow();
  });
});
