import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import type { INestApplicationContext } from '@nestjs/common';
import { Pool } from 'pg';

/**
 * Throwaway PostgreSQL databases for migration and fresh-bootstrap tests.
 * Created next to femme_test (same server and role) and always dropped.
 */
export interface ScratchDatabase {
  name: string;
  url: string;
  query: <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>;
  /** Runs a multi-statement SQL script (simple protocol). */
  exec: (sql: string) => Promise<void>;
  drop: () => Promise<void>;
}

function baseUrl(): URL {
  const url = process.env.DATABASE_URL;

  if (!url) {
    throw new Error('DATABASE_URL is not set');
  }

  return new URL(url);
}

export async function createScratchDatabase(prefix: string): Promise<ScratchDatabase> {
  const admin = baseUrl();
  const name = `${prefix}_${randomBytes(4).toString('hex')}`;

  if (!/^[a-z0-9_]+$/.test(name)) {
    throw new Error('Unsafe scratch database name');
  }

  const adminPool = new Pool({ connectionString: admin.toString(), max: 1 });
  await adminPool.query(`CREATE DATABASE "${name}"`);
  await adminPool.end();

  const target = new URL(admin.toString());
  target.pathname = `/${name}`;
  const url = target.toString();
  const pool = new Pool({ connectionString: url, max: 2 });

  return {
    name,
    url,
    query: async (sql, params) => (await pool.query(sql, params as unknown[])).rows,
    exec: async (sql) => {
      await pool.query(sql);
    },
    drop: async () => {
      await pool.end();
      const dropPool = new Pool({ connectionString: admin.toString(), max: 1 });
      await dropPool.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      await dropPool.end();
    },
  };
}

/** `prisma migrate deploy` against the database; returns status and output. */
export function migrateDeploy(url: string): { ok: boolean; output: string } {
  try {
    const output = execFileSync(
      process.execPath,
      ['./node_modules/prisma/build/index.js', 'migrate', 'deploy'],
      { env: { ...process.env, DATABASE_URL: url }, encoding: 'utf8', stdio: 'pipe' },
    );
    return { ok: true, output };
  } catch (error) {
    const failure = error as { stdout?: string; stderr?: string };
    return { ok: false, output: `${failure.stdout ?? ''}${failure.stderr ?? ''}` };
  }
}

export function migrateResolveRolledBack(url: string, migration: string): void {
  execFileSync(
    process.execPath,
    ['./node_modules/prisma/build/index.js', 'migrate', 'resolve', '--rolled-back', migration],
    { env: { ...process.env, DATABASE_URL: url }, encoding: 'utf8', stdio: 'pipe' },
  );
}

export async function readRollbackScript(migration: string): Promise<string> {
  return readFile(`prisma/rollback/${migration}.down.sql`, 'utf8');
}

/**
 * Rolls back `migration` and, first, every later migration that is applied
 * and has a rollback script (newest first), so a migration test keeps working
 * when later migrations build on it. Stops at the first refusal.
 */
export async function rollbackThrough(
  db: Pick<ScratchDatabase, 'query' | 'exec'>,
  migration: string,
): Promise<void> {
  const applied = await db.query<{ name: string }>(
    `SELECT "migration_name" AS name FROM "_prisma_migrations"
     WHERE "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL AND "migration_name" >= $1
     ORDER BY "migration_name" DESC`,
    [migration],
  );

  for (const { name } of applied) {
    await db.exec(await readRollbackScript(name));
  }
}

/**
 * Creates a Nest context whose PrismaService connects to `url` (it reads
 * DATABASE_URL when constructed) with extra environment for its lifetime.
 */
export async function withEnvironment<T>(
  env: Record<string, string | undefined>,
  run: () => Promise<T>,
): Promise<T> {
  const saved: Record<string, string | undefined> = {};

  for (const [key, value] of Object.entries(env)) {
    saved[key] = process.env[key];

    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }

  try {
    return await run();
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

export type ContextFactory = () => Promise<INestApplicationContext>;
