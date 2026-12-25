import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '../..');
const sandbox = mkdtempSync(join(tmpdir(), 'femme-demo-env-'));
afterAll(() => rmSync(sandbox, { recursive: true, force: true }));

const run = () => execFileSync(process.execPath, [join(sandbox, 'scripts/make-demo-env.mjs')], { encoding: 'utf8' });
const read = () => Object.fromEntries(readFileSync(join(sandbox, '.env.demo'), 'utf8').split('\n').filter((line) => /^[A-Z_]+=/.test(line)).map((line) => [line.split('=')[0], line.slice(line.indexOf('=') + 1)]));

describe('the demonstration environment file (H0)', () => {
  mkdirSync(join(sandbox, 'scripts'));
  copyFileSync(join(ROOT, 'scripts/make-demo-env.mjs'), join(sandbox, 'scripts/make-demo-env.mjs'));
  copyFileSync(join(ROOT, '.env.demo.example'), join(sandbox, '.env.demo.example'));

  it('writes fresh random secrets, keeps everything else, and says what is left to do', () => {
    expect(run()).toContain('Still to fill in');
    const env = read();
    for (const key of ['JWT_ACCESS_SECRET', 'STAFF_JWT_SECRET', 'MFA_ENCRYPTION_KEY', 'FEMME_INTELLIGENCE_TOKEN', 'FEMME_STORAGE_MASTER_KEYS']) expect(env[key], key).toBeTruthy();
    expect(env.JWT_ACCESS_SECRET).not.toBe(env.STAFF_JWT_SECRET);
    expect(env.JWT_ACCESS_SECRET).not.toContain('change-me');
    expect(env.FEMME_STORAGE_MASTER_KEYS).toMatch(/^demo:[A-Za-z0-9+/]{43}=$/);
    expect(Buffer.from(env.MFA_ENCRYPTION_KEY!, 'base64')).toHaveLength(32);
    expect(env).toMatchObject({ FEMME_DEMO: 'on', NODE_ENV: 'development', FEMME_CONTENT_PUBLISHING: 'enabled', FEMME_AI_PROVIDER: 'disabled' });
    expect(env.DATABASE_URL).toContain('/femme_demo');
    expect(statSync(join(sandbox, '.env.demo')).mode & 0o777).toBe(0o600);
  });

  it('never overwrites an existing file', () => {
    const before = readFileSync(join(sandbox, '.env.demo'), 'utf8');
    writeFileSync(join(sandbox, '.env.demo'), `${before}# mine\n`);
    expect(run()).toContain('already exists');
    expect(readFileSync(join(sandbox, '.env.demo'), 'utf8')).toContain('# mine');
  });

  it('makes different secrets each time', () => {
    const first = read().JWT_ACCESS_SECRET;
    rmSync(join(sandbox, '.env.demo'));
    run();
    expect(read().JWT_ACCESS_SECRET).not.toBe(first);
  });

  it('is an example the application accepts: it names the demonstration database and no production setting', () => {
    const example = readFileSync(join(ROOT, '.env.demo.example'), 'utf8');
    expect(example).toMatch(/DATABASE_URL="postgresql:\/\/[^"]*\/femme_demo\?/);
    expect(example).not.toMatch(/^NODE_ENV=production/m);
    expect(example).not.toMatch(/DATABASE_URL="[^"]*:5433/);
  });
});
