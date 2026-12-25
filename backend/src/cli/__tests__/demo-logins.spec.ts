import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import * as argon2 from 'argon2';
import { describe, expect, it } from 'vitest';

import { DEMO_LOGIN_EMAILS, demoPasswords, sharePassword } from '../demo-logins.js';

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

  it('uses the one public password of the evaluators’ copy, also where a random one was kept before', () => {
    const path = file();
    demoPasswords(path);
    expect(new Set(Object.values(demoPasswords(path, 'one-public-password')))).toEqual(new Set(['one-public-password']));
    expect(readFileSync(path, 'utf8')).toContain('KAVYA_PASSWORD=one-public-password');
  });

  it('gives that password to women who had another one, and leaves the others alone', async () => {
    const rows = [{ id: 'a', passwordHash: await argon2.hash('before-this-one') }, { id: 'b', passwordHash: await argon2.hash('one-public-password') }], updated: string[] = [];
    const users = { findMany: async () => rows, update: async (args: object) => updated.push((args as { where: { id: string } }).where.id) };
    expect(await sharePassword(users, 'one-public-password')).toBe(1);
    expect(updated).toEqual(['a']);
  });
});
