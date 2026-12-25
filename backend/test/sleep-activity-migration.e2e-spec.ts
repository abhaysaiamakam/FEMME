import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough, type ScratchDatabase } from './helpers/scratch-database.js';

const MIGRATION = '20261207160000_sleep_activity';

/**
 * M10.1 stage B migration through the real `prisma migrate deploy` on a scratch database: it adds two tables and changes
 * no existing row; the database itself holds the record rules; rollback is refused while an entry exists.
 */
describe('Sleep and activity migration (e2e)', () => {
  let db: ScratchDatabase;
  const provenance = `'USER_ENTERED','UNVERIFIED','FORM'`;
  const symptoms = `SELECT "id", "updatedAt"::text AS u, "revision" FROM "SymptomEntry" ORDER BY 1`;
  const tables = async () =>
    (await db.query<{ t: string }>(`SELECT table_name AS t FROM information_schema.tables WHERE table_name IN ('SleepEntry','ActivityEntry') ORDER BY 1`)).map((row) => row.t);
  const listed = async () => (await db.query<{ t: string[] }>(`SELECT "femme_finding_revisioned_tables"() AS t`))[0].t;
  let before: unknown[];

  const sleep = (id: string, columns: string, values: string) =>
    db.exec(`INSERT INTO "SleepEntry" ("id","userId","updatedAt","source","verification","inputChannel",${columns}) VALUES ('${id}','u1',NOW(),${provenance},${values})`);
  const activity = (id: string, columns: string, values: string) =>
    db.exec(`INSERT INTO "ActivityEntry" ("id","userId","updatedAt","source","verification","inputChannel",${columns}) VALUES ('${id}','u1',NOW(),${provenance},${values})`);

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m101b_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollbackThrough(db, MIGRATION);
    expect(await tables()).toEqual([]);
    expect(await listed()).not.toContain('SleepEntry');
    await db.exec(`
      INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@legacy.test','x','ACTIVE',NOW());
      INSERT INTO "SymptomEntry" ("id","userId","name","startedAt","updatedAt","source","verification","inputChannel","termMapping")
        VALUES ('s1','u1','Cramps','2021-01-01 08:00:00','2020-01-02 00:00:00',${provenance},'UNMAPPED');
    `);
    before = await db.query(symptoms);
    const applied = migrateDeploy(db.url);
    expect(applied.ok, applied.output).toBe(true);
  }, 240_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('adds the two tables, lists them for staleness and changes no existing record', async () => {
    expect(await tables()).toEqual(['ActivityEntry', 'SleepEntry']);
    expect(await listed()).toEqual(expect.arrayContaining(['SymptomEntry', 'SleepEntry', 'ActivityEntry']));
    expect(await db.query(symptoms)).toEqual(before);
  });

  it('holds the record rules in the database itself', async () => {
    await sleep('ok', '"startedAt","quality"', `'2026-01-01 22:00:00','GOOD'`);
    expect((await db.query<{ p: string }>(`SELECT "startedPrecision"::text AS p FROM "SleepEntry" WHERE "id"='ok'`))[0].p).toBe('DATETIME');
    await expectDbError(sleep('a', '"quality"', `'GOOD'`), /SleepEntry_started_required/);
    await expectDbError(sleep('b', '"startedAt"', `'2026-01-01'`), /SleepEntry_content_required/);
    await expectDbError(sleep('c', '"startedAt","durationMinutes"', `'2026-01-01',0`), /SleepEntry_duration_range/);
    await expectDbError(sleep('d', '"startedAt","durationMinutes"', `'2026-01-01',10081`), /SleepEntry_duration_range/);
    await expectDbError(sleep('e', '"startedPrecision","startedAt","quality"', `'DAY','2026-01-01','GOOD'`), /SleepEntry_started_date|SleepEntry_date|check/i);
    await expectDbError(db.exec(`UPDATE "SleepEntry" SET "inputChannel"='QUICK_LOG' WHERE "id"='ok'`), /immutable/);
    await expectDbError(db.exec(`UPDATE "SleepEntry" SET "quality"='POOR' WHERE "id"='ok'`), /revision|context/i);

    const unmapped = `'Walking','UNMAPPED','2026-01-01'`;
    await activity('ok', '"name","termMapping","startedAt"', unmapped);
    await expectDbError(activity('f', '"name","termMapping","startedAt"', `'  ','UNMAPPED','2026-01-01'`), /ActivityEntry_name_length/);
    await expectDbError(activity('g', '"name","termMapping","startedAt"', `'Walking','LEGACY_UNCHECKED','2026-01-01'`), /ActivityEntry_term_mapping_check/);
    await expectDbError(activity('h', '"name","termMapping","startedAt"', `'Walking','MAPPED','2026-01-01'`), /ActivityEntry_term_mapping_check/);
    await expectDbError(
      db.exec(`INSERT INTO "ActivityEntry" ("id","userId","updatedAt","source","verification","inputChannel","name","termMapping","startedAt") VALUES ('i','u1',NOW(),'USER_ENTERED','USER_CONFIRMED','FORM',${unmapped})`),
      /ActivityEntry_provenance_valid/,
    );
  });

  it('refuses rollback while an entry exists, then rolls back and applies again', async () => {
    await expectDbError(rollbackThrough(db, MIGRATION), /Rollback refused/);
    expect(await tables()).toEqual(['ActivityEntry', 'SleepEntry']);
    await db.exec(`DELETE FROM "User" WHERE "id"='u1'`);
    expect(await db.query(`SELECT 1 FROM "SleepEntry" UNION ALL SELECT 1 FROM "ActivityEntry"`)).toEqual([]);
    await rollbackThrough(db, MIGRATION);
    expect(await tables()).toEqual([]);
    expect(await listed()).not.toContain('ActivityEntry');
    expect(migrateDeploy(db.url).ok).toBe(true);
    expect(await tables()).toEqual(['ActivityEntry', 'SleepEntry']);
  }, 240_000);
});
