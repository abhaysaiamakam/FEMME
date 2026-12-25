import { randomInt } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

import * as argon2 from 'argon2';

import { PASSWORD_HASH_OPTIONS } from '../modules/identity/password-hashing.js';

/**
 * The fixed sign-ins of the demonstration women. They are made once, kept in a private file that git ignores, and used again after every reset,
 * so whoever shows FEMME can sign in directly. Made-up accounts on a demonstration database only; never a real person's password.
 *
 * The evaluators' copy (docker-compose.yml) sets `FEMME_DEMO_WOMEN_PASSWORD` instead: one public password, written in the README, for accounts that
 * hold only made-up records and live only on the evaluator's own computer.
 */
export const DEMO_LOGINS_FILE = '.env.demo-logins';
export const DEMO_LOGIN_EMAILS = { asha: 'asha.menon@example.com', meera: 'meera.iyer@example.com', priya: 'priya.nair@example.com', lakshmi: 'lakshmi.rao@example.com', kavya: 'kavya.pillai@example.com' } as const;
export type DemoLoginKey = keyof typeof DEMO_LOGIN_EMAILS;
const KEYS = Object.keys(DEMO_LOGIN_EMAILS) as DemoLoginKey[];

/** The passwords in the file, with one made for any woman who has none yet; or the one public password, when the copy has one. */
export function demoPasswords(file: string = DEMO_LOGINS_FILE, shared: string | undefined = process.env.FEMME_DEMO_WOMEN_PASSWORD || undefined): Record<DemoLoginKey, string> {
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const kept = (key: DemoLoginKey) => new RegExp(`^${key.toUpperCase()}_PASSWORD=(\\S+)$`, 'm').exec(text)?.[1];
  const found = (key: DemoLoginKey) => (shared ? (kept(key) === shared ? shared : undefined) : kept(key));
  const out = Object.fromEntries(KEYS.map((key) => [key, found(key) ?? shared ?? `${key[0]!.toUpperCase()}${key.slice(1)}-Demo-${randomInt(100_000, 1_000_000)}`])) as Record<DemoLoginKey, string>;
  if (KEYS.some((key) => !found(key))) {
    writeFileSync(file, `# Sign-ins of the made-up demonstration women. Demonstration database only. Git ignores this file.\n${KEYS.map((key) => `\n${key.toUpperCase()}_EMAIL=${DEMO_LOGIN_EMAILS[key]}\n${key.toUpperCase()}_PASSWORD=${out[key]}\n`).join('')}`, { mode: 0o600 });
    chmodSync(file, 0o600);
  }
  return out;
}

/** Women made before the copy had one public password get it too, so that the sign-ins in the README always work. Returns how many were changed. */
export async function sharePassword(users: { findMany(args: object): Promise<Array<{ id: string; passwordHash: string | null }>>; update(args: object): Promise<unknown> }, password: string): Promise<number> {
  let changed = 0;
  for (const user of await users.findMany({ where: { email: { in: Object.values(DEMO_LOGIN_EMAILS) }, status: 'ACTIVE' }, select: { id: true, passwordHash: true } })) {
    if (user.passwordHash && (await argon2.verify(user.passwordHash, password))) continue;
    await users.update({ where: { id: user.id }, data: { passwordHash: await argon2.hash(password, PASSWORD_HASH_OPTIONS), passwordChangedAt: new Date() } });
    changed += 1;
  }
  return changed;
}
