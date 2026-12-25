import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough, type ScratchDatabase } from './helpers/scratch-database.js';

const MIGRATION = '20261214010000_skin_hair_details';

/** M10.4 stage A migration on a scratch database: one new table, ownership held by the database, guarded rollback. */
describe('Skin and hair details migration (e2e)', () => {
  let db: ScratchDatabase;
  const provenance = `'USER_ENTERED','UNVERIFIED','FORM'`;
  const exists = async () => (await db.query(`SELECT 1 FROM information_schema.tables WHERE table_name = 'SkinHairDetail'`)).length === 1;
  const detail = (id: string, userId: string, symptom: string, areas = `ARRAY['FACE']`) =>
    db.exec(`INSERT INTO "SkinHairDetail" ("id","userId","symptomEntryId","areas","listsVersion","updatedAt","source","verification","inputChannel") VALUES ('${id}','${userId}','${symptom}',${areas},1,NOW(),${provenance})`);

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m104_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollbackThrough(db, MIGRATION);
    expect(await exists()).toBe(false);
    await db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@legacy.test','x','ACTIVE',NOW()),('u2','u2@legacy.test','x','ACTIVE',NOW())`);
    await db.exec(`INSERT INTO "SymptomEntry" ("id","userId","name","updatedAt","source","verification","inputChannel","startedOn","startedPrecision") VALUES ('s1','u1','Acne',NOW(),${provenance},'2026-03-01','DAY')`);
    const applied = migrateDeploy(db.url);
    expect(applied.ok, applied.output).toBe(true);
  }, 240_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('holds ownership and the record rules in the database itself', async () => {
    await expectDbError(detail('a', 'u2', 's1'), /SkinHairDetail_symptomEntryId_userId_fkey/);
    await expectDbError(detail('b', 'u1', 's1', `ARRAY[]::text[]`), /SkinHairDetail_areas/);
    await detail('d', 'u1', 's1');
    await expectDbError(detail('e', 'u1', 's1'), /duplicate key/);
    await expectDbError(db.exec(`UPDATE "SkinHairDetail" SET "areas"=ARRAY['CHIN'] WHERE "id"='d'`), /revision|context/i);
  });

  it('refuses rollback while a detail exists, then rolls back and applies again', async () => {
    await expectDbError(rollbackThrough(db, MIGRATION), /Rollback refused/);
    await db.exec(`DELETE FROM "SymptomEntry" WHERE "id"='s1'`);
    expect(await db.query(`SELECT 1 FROM "SkinHairDetail"`)).toHaveLength(0);
    await rollbackThrough(db, MIGRATION);
    expect(await exists()).toBe(false);
    expect(migrateDeploy(db.url).ok).toBe(true);
    expect(await exists()).toBe(true);
  }, 240_000);
});
