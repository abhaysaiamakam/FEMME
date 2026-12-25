import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough, type ScratchDatabase } from './helpers/scratch-database.js';

const MIGRATION = '20261207190000_bleeding_days';

/** M7.4 stage C migration on a scratch database: one new table, its rules held by the database, guarded rollback. */
describe('Daily bleeding migration (e2e)', () => {
  let db: ScratchDatabase;
  const provenance = `'USER_ENTERED','UNVERIFIED','FORM'`;
  const exists = async () => (await db.query(`SELECT 1 FROM information_schema.tables WHERE table_name = 'BleedingDay'`)).length === 1;
  const insert = (id: string, day: string, intensity = 'LIGHT') =>
    db.exec(`INSERT INTO "BleedingDay" ("id","userId","updatedAt","source","verification","inputChannel","day","intensity") VALUES ('${id}','u1',NOW(),${provenance},'${day}','${intensity}')`);

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m74c_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollbackThrough(db, MIGRATION);
    expect(await exists()).toBe(false);
    await db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@legacy.test','x','ACTIVE',NOW())`);
    const applied = migrateDeploy(db.url);
    expect(applied.ok, applied.output).toBe(true);
  }, 240_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('holds the record rules in the database itself', async () => {
    await insert('ok', '2026-03-01');
    await expectDbError(insert('a', '2026-03-01'), /BleedingDay_userId_day_key|duplicate key/);
    await expectDbError(insert('b', '1899-12-31'), /BleedingDay_day_range/);
    await expectDbError(insert('c', '2026-03-02', 'FLOODING'), /invalid input value/);
    await expectDbError(db.exec(`UPDATE "BleedingDay" SET "intensity"='HEAVY' WHERE "id"='ok'`), /revision|context/i);
    await expectDbError(db.exec(`UPDATE "BleedingDay" SET "inputChannel"='VOICE' WHERE "id"='ok'`), /immutable/);
  });

  it('refuses rollback while an entry exists, then rolls back and applies again', async () => {
    await expectDbError(rollbackThrough(db, MIGRATION), /Rollback refused/);
    await db.exec(`DELETE FROM "User" WHERE "id"='u1'`);
    await rollbackThrough(db, MIGRATION);
    expect(await exists()).toBe(false);
    expect(migrateDeploy(db.url).ok).toBe(true);
    expect(await exists()).toBe(true);
  }, 240_000);
});
