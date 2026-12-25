import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createScratchDatabase, migrateDeploy, rollbackThrough, type ScratchDatabase } from './helpers/scratch-database.js';

const MIGRATION = '20261207210000_timeline_indexes';

/** M2.5 stage D: indexes only. Applies over existing rows, rolls back and applies again; no row changes. */
describe('Timeline indexes migration (e2e)', () => {
  let db: ScratchDatabase;
  const indexes = async () => (await db.query<{ i: string }>(`SELECT indexname AS i FROM pg_indexes WHERE indexname LIKE '%\\_timeline%idx' ORDER BY 1`)).map((row) => row.i);
  const rows = `SELECT "id", "updatedAt"::text AS u, "revision" FROM "HydrationEntry"`;

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m25d_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollbackThrough(db, MIGRATION);
  }, 240_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('adds twelve indexes over existing data and removes them again', async () => {
    expect(await indexes()).toEqual([]);
    await db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@legacy.test','x','ACTIVE',NOW())`);
    await db.exec(`INSERT INTO "HydrationEntry" ("id","userId","amount","unit","unitCode","unitMapping","occurredAt","updatedAt","source","verification","inputChannel") VALUES ('h1','u1',1,'L','L','EXACT','2026-01-01','2020-01-02','USER_ENTERED','UNVERIFIED','FORM')`);
    const before = await db.query(rows);

    const applied = migrateDeploy(db.url);
    expect(applied.ok, applied.output).toBe(true);
    expect(await indexes()).toHaveLength(12);
    expect(await db.query(rows)).toEqual(before);

    await rollbackThrough(db, MIGRATION);
    expect(await indexes()).toEqual([]);
    expect(await db.query(rows)).toEqual(before);
    expect(migrateDeploy(db.url).ok).toBe(true);
    expect(await indexes()).toHaveLength(12);
  }, 240_000);
});
