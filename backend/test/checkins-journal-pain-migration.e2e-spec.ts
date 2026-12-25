import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough, type ScratchDatabase } from './helpers/scratch-database.js';

const MIGRATION = '20261207180000_checkins_journal_pain';

/**
 * M10.1 stage D migration on a scratch database with an existing symptom: two new tables and three nullable columns, no
 * existing record changed or revised, the rules held by the database, and rollback refused while it would lose anything.
 */
describe('Check-ins, journal and pain migration (e2e)', () => {
  let db: ScratchDatabase;
  const provenance = `'USER_ENTERED','UNVERIFIED','FORM'`;
  const symptoms = `SELECT "id", "name", "updatedAt"::text AS u, "revision" FROM "SymptomEntry" ORDER BY 1`;
  let before: unknown[];
  const tables = async () =>
    (await db.query<{ t: string }>(`SELECT table_name AS t FROM information_schema.tables WHERE table_name IN ('WellbeingCheckIn','JournalEntry') ORDER BY 1`)).map((row) => row.t);
  const painColumns = async () =>
    (await db.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'SymptomEntry' AND column_name LIKE 'pain%'`)).length;
  const listed = async () => (await db.query<{ t: string[] }>(`SELECT "femme_finding_revisioned_tables"() AS t`))[0].t;
  const insert = (table: string, id: string, columns: string, values: string) =>
    db.exec(`INSERT INTO "${table}" ("id","userId","updatedAt","source","verification","inputChannel",${columns}) VALUES ('${id}','u1',NOW(),${provenance},${values})`);
  const checkIn = (id: string, columns: string, values: string) => insert('WellbeingCheckIn', id, columns, values);

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m101d_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollbackThrough(db, MIGRATION);
    expect(await tables()).toEqual([]);
    expect(await painColumns()).toBe(0);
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

  it('leaves the existing symptom untouched, with no pain value and no revision', async () => {
    expect(await db.query(symptoms)).toEqual(before);
    expect(await db.query(`SELECT "painScore", "painLocations", "painLocationsVersion" FROM "SymptomEntry"`)).toEqual([{ painScore: null, painLocations: null, painLocationsVersion: null }]);
    expect(await db.query(`SELECT 1 FROM "RecordRevision"`)).toEqual([]);
    expect(await listed()).toContain('WellbeingCheckIn');
    expect(await listed()).not.toContain('JournalEntry');
  });

  it('holds the record rules in the database itself', async () => {
    const columns = '"kind","rating","occurredAt"';
    await checkIn('ok', columns, `'MOOD',3,'2026-01-01'`);
    await expectDbError(checkIn('a', columns, `'MOOD',6,'2026-01-01'`), /WellbeingCheckIn_rating_check/);
    await expectDbError(checkIn('b', columns, `'STRESS',3,'2026-01-01'`), /WellbeingCheckIn_rating_check/);
    await expectDbError(checkIn('c', '"kind","occurredAt"', `'MOOD','2026-01-01'`), /WellbeingCheckIn_rating_check/);
    await expectDbError(checkIn('d', '"kind","rating","occurredOn","occurredPrecision"', `'MOOD',3,'2026-01-01','MONTH'`), /WellbeingCheckIn_occurred_required/);
    await expectDbError(checkIn('e', '"kind","rating"', `'MOOD',3`), /WellbeingCheckIn_occurred_required/);

    await insert('JournalEntry', 'ok', '"content","occurredAt"', `'words','2026-01-01'`);
    await expectDbError(insert('JournalEntry', 'f', '"content","occurredAt"', `'   ','2026-01-01'`), /JournalEntry_content_length/);
    await expectDbError(db.exec(`UPDATE "JournalEntry" SET "content"='x' WHERE "id"='ok'`), /revision|context/i);

    // On a new row, so that the constraint itself answers (an update would be stopped first by revision capture).
    const symptom = (id: string, columns: string, values: string) => insert('SymptomEntry', id, `"name","startedAt","termMapping",${columns}`, `'Pain','2026-01-01','UNMAPPED',${values}`);
    await expectDbError(symptom('g', '"painScore"', '11'), /SymptomEntry_pain_score_range/);
    await expectDbError(symptom('h', '"painScore"', '-1'), /SymptomEntry_pain_score_range/);
    await expectDbError(symptom('i', '"painLocations"', `ARRAY['HEAD']`), /SymptomEntry_pain_locations_check/);
  });

  it('refuses rollback while it would lose anything, then rolls back and applies again', async () => {
    await expectDbError(rollbackThrough(db, MIGRATION), /Rollback refused/);
    await db.exec(`DELETE FROM "WellbeingCheckIn"; DELETE FROM "JournalEntry"`);
    await db.exec(`ALTER TABLE "SymptomEntry" DISABLE TRIGGER "SymptomEntry_revision_capture"; UPDATE "SymptomEntry" SET "painScore"=4 WHERE "id"='s1'; ALTER TABLE "SymptomEntry" ENABLE TRIGGER "SymptomEntry_revision_capture"`);
    await expectDbError(rollbackThrough(db, MIGRATION), /Rollback refused/);
    await db.exec(`ALTER TABLE "SymptomEntry" DISABLE TRIGGER "SymptomEntry_revision_capture"; UPDATE "SymptomEntry" SET "painScore"=NULL WHERE "id"='s1'; ALTER TABLE "SymptomEntry" ENABLE TRIGGER "SymptomEntry_revision_capture"`);
    await rollbackThrough(db, MIGRATION);
    expect(await tables()).toEqual([]);
    expect(await painColumns()).toBe(0);
    expect(await listed()).not.toContain('WellbeingCheckIn');
    expect(migrateDeploy(db.url).ok).toBe(true);
    expect(await tables()).toEqual(['JournalEntry', 'WellbeingCheckIn']);
  }, 240_000);
});
