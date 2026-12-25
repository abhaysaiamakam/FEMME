import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { APPROVAL_VARIABLE, APPROVED_DATABASE_COMMANDS, guardPrismaDatabase, isTestDatabase, prismaCommand } from '../prisma-database-guard.mjs';

/**
 * TD-57 / ADR-053: Prisma never loads .env and refuses unapproved databases.
 * Every URL used by the CLI tests points at 127.0.0.1:1, where nothing
 * listens, so even a broken guard could not reach a real database.
 */
const backendDir = fileURLToPath(new URL('../..', import.meta.url));
const PASSWORD = 'not-a-real-secret';
const url = (database: string) => `postgresql://femme_app:${PASSWORD}@127.0.0.1:1/${database}?schema=public`;
const argv = (...command: string[]) => ['node', 'prisma', ...command];
const guard = (command: string[], env: Record<string, string | undefined>) => guardPrismaDatabase({ argv: argv(...command), env });

describe('prisma database guard', () => {
  it('reads the command and its subcommand, and treats unknown shapes as needing a database', () => {
    expect(prismaCommand(argv('migrate', 'deploy', '--config', 'prisma7.config.ts'))).toEqual({ name: 'migrate deploy', needsDatabase: true });
    expect(prismaCommand(argv('db', 'execute', '--file', 'x.sql'))).toEqual({ name: 'db execute', needsDatabase: true });
    expect(prismaCommand(argv('generate', '--config', 'prisma7.config.ts'))).toEqual({ name: 'generate', needsDatabase: false });
    expect(prismaCommand(argv('studio'))).toEqual({ name: 'studio', needsDatabase: true });
    expect(prismaCommand(argv('migrate', '--help'))).toEqual({ name: 'migrate', needsDatabase: true });
  });

  it.each(['generate', 'format', 'validate', 'version'])('lets %s run without a database', (command) => {
    expect(guard([command], {})).toBeUndefined();
  });

  it.each([
    ['migrate', 'deploy'],
    ['migrate', 'status'],
    ['migrate', 'diff'],
    ['db', 'push'],
    ['studio'],
    ['an-unknown-command'],
  ])('refuses %s %s without DATABASE_URL (no .env fallback)', (...command) => {
    expect(() => guard(command, {})).toThrow(/refused: DATABASE_URL is not set\. There is no fallback to \.env/);
    expect(() => guard(command, { DATABASE_URL: '  ' })).toThrow(/DATABASE_URL is not set/);
  });

  it('approves femme_test and scratch databases for every command', () => {
    for (const name of ['femme_test', 'femme_m15b_migration_1a2b3c4d', 'femme_m13_fresh_00ff00ff']) {
      expect(isTestDatabase(name)).toBe(true);
      expect(guard(['migrate', 'reset', '--force'], { DATABASE_URL: url(name) })).toBe(url(name));
    }
  });

  it.each(['femme', 'femme_test2', 'femme_m15b_migration', 'femme_x_1A2B3C4D', 'femme_x_1a2b3c4', 'femmetest_x_1a2b3c4d', 'postgres'])(
    'refuses %s without explicit approval',
    (name) => {
      expect(isTestDatabase(name)).toBe(false);
      expect(() => guard(['migrate', 'deploy'], { DATABASE_URL: url(name) })).toThrow(new RegExp(`database "${name}" is not approved`));
    },
  );

  it('accepts an approved non-test database only for deploy, status and resolve', () => {
    const env = { DATABASE_URL: url('femme'), [APPROVAL_VARIABLE]: 'femme' };
    expect(APPROVED_DATABASE_COMMANDS).toEqual(['migrate deploy', 'migrate status', 'migrate resolve']);
    for (const command of APPROVED_DATABASE_COMMANDS) expect(guard(command.split(' '), env)).toBe(url('femme'));
    for (const command of [['migrate', 'diff'], ['migrate', 'dev'], ['migrate', 'reset'], ['db', 'push'], ['db', 'pull'], ['db', 'execute'], ['studio']]) {
      expect(() => guard(command, env)).toThrow(/never runs against a non-test database/);
    }
  });

  it('accepts an approval only for the exact database it names', () => {
    expect(() => guard(['migrate', 'deploy'], { DATABASE_URL: url('femme'), [APPROVAL_VARIABLE]: 'femme_prod' })).toThrow(/"femme" is not approved/);
    expect(() => guard(['migrate', 'deploy'], { DATABASE_URL: url('femme'), [APPROVAL_VARIABLE]: '' })).toThrow(/"femme" is not approved/);
  });

  it('never includes the URL or its password in a refusal', () => {
    for (const env of [{ DATABASE_URL: url('femme') }, { DATABASE_URL: url('femme'), [APPROVAL_VARIABLE]: 'femme' }]) {
      try {
        guard(['migrate', 'diff'], env);
        expect.unreachable();
      } catch (error) {
        expect(String(error)).not.toContain(PASSWORD);
        expect(String(error)).not.toContain('127.0.0.1');
      }
    }
  });
});

describe('the Prisma CLI with prisma7.config.ts', () => {
  const prisma = (args: string[], env: Record<string, string>) => {
    const base = Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== 'DATABASE_URL' && key !== APPROVAL_VARIABLE));
    const result = spawnSync(process.execPath, [join(backendDir, 'node_modules/prisma/build/index.js'), ...args], {
      cwd: backendDir,
      env: { ...base, ...env },
      encoding: 'utf8',
      timeout: 90_000,
    });
    return { status: result.status, output: `${result.stdout}${result.stderr}` };
  };

  it('refuses a database command without DATABASE_URL, even with a .env file in the directory, before connecting', () => {
    for (const args of [['migrate', 'status'], ['migrate', 'status', '--config', 'prisma7.config.ts']]) {
      const { status, output } = prisma(args, {});
      expect(status).not.toBe(0);
      expect(output).toMatch(/Prisma migrate status refused: DATABASE_URL is not set/);
      expect(output).not.toMatch(/Datasource "db"/);
    }
  });

  it('refuses the development database before connecting and never prints its password', () => {
    const { status, output } = prisma(['migrate', 'status'], { DATABASE_URL: url('femme') });
    expect(status).not.toBe(0);
    expect(output).toMatch(/database "femme" is not approved/);
    expect(output).not.toMatch(/Datasource "db"/);
    expect(output).not.toContain(PASSWORD);
  });

  it('refuses a schema diff against an approved non-test database', () => {
    const { status, output } = prisma(['migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma'], {
      DATABASE_URL: url('femme'),
      [APPROVAL_VARIABLE]: 'femme',
    });
    expect(status).not.toBe(0);
    expect(output).toMatch(/Prisma migrate diff refused: it never runs against a non-test database/);
    expect(output).not.toContain(PASSWORD);
  });

  it('runs commands that need no database without one', () => {
    const { status, output } = prisma(['validate'], {});
    expect(status).toBe(0);
    expect(output).toMatch(/is valid/);
  });

  it('lets a test database through the guard (the unreachable address then fails to connect)', () => {
    for (const name of ['femme_test', 'femme_m15b_migration_1a2b3c4d']) {
      const { status, output } = prisma(['migrate', 'status'], { DATABASE_URL: url(name) });
      expect(status).not.toBe(0);
      expect(output).not.toMatch(/refused/);
      expect(output).toMatch(new RegExp(`Datasource "db": PostgreSQL database "${name}"`));
    }
  });
});
