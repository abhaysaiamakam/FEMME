import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { DEMO_LOGIN_EMAILS, demoPasswords } from '../demo-logins.js';

describe('demo sign-ins', () => {
  const file = () => join(mkdtempSync(join(tmpdir(), 'femme-logins-')), 'logins');

  it('makes one password for each woman, once, in a file only its owner can read', () => {
    const path = file();
    const first = demoPasswords(path);
    expect(new Set(Object.values(first)).size).toBe(Object.keys(DEMO_LOGIN_EMAILS).length);
    expect(Object.values(first).every((p) => p.length >= 12)).toBe(true);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(demoPasswords(path)).toEqual(first);
  });

  it('keeps a password the owner wrote and fills in only what is missing', () => {
    const path = file();
    writeFileSync(path, 'ASHA_PASSWORD=chosen-by-the-owner\n');
    const got = demoPasswords(path);
    expect(got.asha).toBe('chosen-by-the-owner');
    expect(readFileSync(path, 'utf8')).toContain(`MEERA_PASSWORD=${got.meera}`);
  });
});
