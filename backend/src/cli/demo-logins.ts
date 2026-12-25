import { randomInt } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

/**
 * The fixed sign-ins of the demonstration women. They are made once, kept in a private file that git ignores, and used again after every reset,
 * so whoever shows FEMME can sign in directly. Made-up accounts on a demonstration database only; never a real person's password.
 */
export const DEMO_LOGINS_FILE = '.env.demo-logins';
export const DEMO_LOGIN_EMAILS = { asha: 'asha.menon@example.com', meera: 'meera.iyer@example.com', priya: 'priya.nair@example.com', lakshmi: 'lakshmi.rao@example.com', kavya: 'kavya.pillai@example.com' } as const;
export type DemoLoginKey = keyof typeof DEMO_LOGIN_EMAILS;
const KEYS = Object.keys(DEMO_LOGIN_EMAILS) as DemoLoginKey[];

/** The passwords in the file, with one made for any woman who has none yet. */
export function demoPasswords(file: string = DEMO_LOGINS_FILE): Record<DemoLoginKey, string> {
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const found = (key: DemoLoginKey) => new RegExp(`^${key.toUpperCase()}_PASSWORD=(\\S+)$`, 'm').exec(text)?.[1];
  const out = Object.fromEntries(KEYS.map((key) => [key, found(key) ?? `${key[0]!.toUpperCase()}${key.slice(1)}-Demo-${randomInt(100_000, 1_000_000)}`])) as Record<DemoLoginKey, string>;
  if (KEYS.some((key) => !found(key))) {
    writeFileSync(file, `# Sign-ins of the made-up demonstration women. Demonstration database only. Git ignores this file.\n${KEYS.map((key) => `\n${key.toUpperCase()}_EMAIL=${DEMO_LOGIN_EMAILS[key]}\n${key.toUpperCase()}_PASSWORD=${out[key]}\n`).join('')}`, { mode: 0o600 });
    chmodSync(file, 0o600);
  }
  return out;
}
