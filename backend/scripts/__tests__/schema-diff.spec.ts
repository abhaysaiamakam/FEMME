import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { APPROVED_TEST_DATABASES, approvedTestDatabase } from '../approved-test-database.mjs';

/**
 * TD-57: schema checks run only against an approved test database. Every
 * refused URL below points at 127.0.0.1:1, where nothing listens, so even a
 * broken guard could not reach the development database.
 */
const backendDir = fileURLToPath(new URL('../..', import.meta.url));
const PASSWORD = 'not-a-real-secret';
const DEVELOPMENT_URL = `postgresql://femme_app:${PASSWORD}@127.0.0.1:1/femme?schema=public`;

/** The parent environment without DATABASE_URL, so nothing is inherited. */
function environment(databaseUrl?: string): NodeJS.ProcessEnv {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== 'DATABASE_URL'));
  return databaseUrl === undefined ? env : { ...env, DATABASE_URL: databaseUrl };
}

function runScript(databaseUrl: string | undefined, args: string[] = []) {
  const result = spawnSync(process.execPath, [join(backendDir, 'scripts/schema-diff.mjs'), ...args], {
    cwd: backendDir,
    env: environment(databaseUrl),
    encoding: 'utf8',
    timeout: 60_000,
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

describe('approved test database guard', () => {
  it('approves only femme_test', () => {
    expect(APPROVED_TEST_DATABASES).toEqual(['femme_test']);
    expect(approvedTestDatabase('postgresql://u:p@localhost:5433/femme_test?schema=public')).toBe('femme_test');
    expect(approvedTestDatabase('postgres://u:p@localhost:5433/femme_test')).toBe('femme_test');
  });

  it.each([
    ['missing', undefined, /DATABASE_URL is not set/],
    ['empty', '  ', /DATABASE_URL is not set/],
    ['the development database', DEVELOPMENT_URL, /"femme" is not an approved test database/],
    ['a longer name', 'postgresql://u:p@localhost:5433/femme_test_copy', /"femme_test_copy" is not an approved/],
    ['a different case', 'postgresql://u:p@localhost:5433/FEMME_TEST', /"FEMME_TEST" is not an approved/],
    ['an encoded lookalike', 'postgresql://u:p@localhost:5433/femme%5Ftest2', /"femme_test2" is not an approved/],
    ['no database name', 'postgresql://u:p@localhost:5433/', /"\(none\)" is not an approved/],
    ['another protocol', 'mysql://u:p@localhost:3306/femme_test', /not a PostgreSQL URL/],
    ['a malformed value', 'femme_test', /not a valid URL/],
  ])('refuses %s', (_label, url, message) => {
    expect(() => approvedTestDatabase(url)).toThrow(message);
  });

  it('never includes the URL or its password in a refusal', () => {
    expect(() => approvedTestDatabase(DEVELOPMENT_URL)).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining(PASSWORD) as unknown as string }),
    );
  });
});

describe('npm run schema:diff (scripts/schema-diff.mjs)', () => {
  it('refuses a missing DATABASE_URL without falling back to .env, before Prisma starts', () => {
    const { status, output } = runScript(undefined);
    expect(status).toBe(3);
    expect(output).toMatch(/schema-diff refused: DATABASE_URL is not set/);
    expect(output).not.toMatch(/Loaded Prisma config/);
  });

  it('refuses the development database before Prisma starts and never prints its password', () => {
    const { status, output } = runScript(DEVELOPMENT_URL);
    expect(status).toBe(3);
    expect(output).toMatch(/schema-diff refused: Database "femme" is not an approved test database/);
    expect(output).not.toMatch(/Loaded Prisma config/);
    expect(output).not.toContain(PASSWORD);
  });

  it('refuses arguments that could point the diff at another database', () => {
    for (const arg of ['--from-config-datasource', '--config', '--to-config-datasource', '--from-migrations']) {
      const { status, output } = runScript('postgresql://u:p@127.0.0.1:1/femme_test', [arg]);
      expect(status).toBe(3);
      expect(output).toMatch(/unsupported argument/);
    }
  });

  it('refuses the development database when its Prisma config is used directly', () => {
    const result = spawnSync(
      process.execPath,
      [join(backendDir, 'node_modules/prisma/build/index.js'), 'migrate', 'diff', '--config', 'prisma.schema-diff.config.ts', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma'],
      { cwd: backendDir, env: environment(DEVELOPMENT_URL), encoding: 'utf8', timeout: 60_000 },
    );
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}${result.stderr}`).toMatch(/"femme" is not an approved test database/);
    expect(`${result.stdout}${result.stderr}`).not.toContain(PASSWORD);
  });
});
