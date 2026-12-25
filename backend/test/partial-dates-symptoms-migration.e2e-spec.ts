import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough, type ScratchDatabase } from './helpers/scratch-database.js';

const MIGRATION = '20261207140000_partial_dates_symptoms_reactions';

/**
 * M2.8 stage C migration through the real `prisma migrate deploy` on a scratch database with legacy rows: every instant
 * becomes DATETIME with NOT_CAPTURED, unmoved; a missing end stays "not ended"; no revision or outbox event; a start stays
 * required; rollback restores NOT NULL while unused and is refused once a partial date exists.
 */
describe('Partial dates on symptoms and reactions migration (e2e)', () => {
  let db: ScratchDatabase;
  const provenance = `'USER_ENTERED','UNVERIFIED','FORM'`;
  const instants = `SELECT "id", "startedAt"::text AS s, "endedAt"::text AS e, "updatedAt"::text AS u, "revision" FROM "SymptomEntry"
    UNION ALL SELECT "id", "startedAt"::text, "endedAt"::text, "updatedAt"::text, "revision" FROM "MedicationReaction" ORDER BY 1`;
  let before: unknown[];

  const columnExists = async (table: string, column: string) =>
    (await db.query(`SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = $2`, [table, column])).length > 0;
  const nullable = async (table: string) =>
    (await db.query<{ n: string }>(`SELECT is_nullable AS n FROM information_schema.columns WHERE table_name = '${table}' AND column_name = 'startedAt'`))[0].n;

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m28c_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollbackThrough(db, MIGRATION);
    expect(await columnExists('SymptomEntry', 'startedPrecision')).toBe(false);
    expect(await nullable('SymptomEntry')).toBe('NO');
    await db.exec(`
      INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@legacy.test','x','ACTIVE',NOW());
      INSERT INTO "SymptomEntry" ("id","userId","name","startedAt","endedAt","updatedAt","source","verification","inputChannel") VALUES
        ('s1','u1','A','2019-05-04 22:30:00.123','2019-05-06 01:00:00','2020-01-02 00:00:00',${provenance}),
        ('s2','u1','B','1899-01-01 00:00:00',NULL,'2020-01-02 00:00:00',${provenance});
      INSERT INTO "Medication" ("id","userId","name","updatedAt","source","verification","inputChannel") VALUES ('m1','u1','M',NOW(),${provenance});
      INSERT INTO "MedicationReaction" ("id","userId","medicationId","name","startedAt","updatedAt","source","verification","inputChannel") VALUES
        ('r1','u1','m1','Rash','2021-02-03 04:05:06','2020-01-02 00:00:00',${provenance});
    `);
    before = await db.query(instants);
    await db.exec(`DELETE FROM "OutboxEvent"`);
    const applied = migrateDeploy(db.url);
    expect(applied.ok, applied.output).toBe(true);
  }, 240_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('records every instant as DATETIME with NOT_CAPTURED without moving it, and leaves "not ended" alone', async () => {
    expect(await db.query(instants)).toEqual(before);
    const read = (table: string) => db.query(`SELECT "id","startedPrecision"::text AS s,"startedTimeZoneSource"::text AS z,"endedPrecision"::text AS e FROM "${table}" ORDER BY 1`);
    expect(await read('SymptomEntry')).toEqual([{ id: 's1', s: 'DATETIME', z: 'NOT_CAPTURED', e: 'DATETIME' }, { id: 's2', s: 'DATETIME', z: 'NOT_CAPTURED', e: null }]);
    expect(await read('MedicationReaction')).toEqual([{ id: 'r1', s: 'DATETIME', z: 'NOT_CAPTURED', e: null }]);
    expect(await db.query(`SELECT 1 FROM "RecordRevision"`)).toEqual([]);
    expect(await db.query(`SELECT 1 FROM "OutboxEvent"`)).toEqual([]);
    const triggers = await db.query<{ tgenabled: string }>(`SELECT tgenabled FROM pg_trigger WHERE tgname IN ('SymptomEntry_revision_capture', 'MedicationReaction_revision_capture')`);
    expect(triggers.map((trigger) => trigger.tgenabled)).toEqual(['O', 'O']);
  });

  it('keeps a start required, gives a writer of the instant alone a consistent date, and refuses an inconsistent one', async () => {
    await db.exec(`ALTER TABLE "SymptomEntry" DISABLE TRIGGER "SymptomEntry_revision_capture"`);
    const insert = (columns: string, values: string) => `INSERT INTO "SymptomEntry" ("id","userId","name","updatedAt","source","verification","inputChannel"${columns}) VALUES ('w','u1','W',NOW(),${provenance}${values})`;
    await expectDbError(db.exec(insert('', '')), /started_required/);
    await db.exec(insert(',"startedAt"', `,'2024-01-01 00:00:00'`));
    expect(await db.query(`SELECT "startedPrecision"::text AS p FROM "SymptomEntry" WHERE "id" = 'w'`)).toEqual([{ p: 'DATETIME' }]);
    await expectDbError(db.exec(`UPDATE "SymptomEntry" SET "startedAt" = NULL WHERE "id" = 'w'`), /started_required/);
    await expectDbError(db.exec(`UPDATE "SymptomEntry" SET "startedPrecision" = 'DAY' WHERE "id" = 'w'`), /started_date/);
    await expectDbError(db.exec(`UPDATE "SymptomEntry" SET "endedPrecision" = 'MONTH', "endedOn" = '2024-02-02' WHERE "id" = 'w'`), /ended_date/);
    await db.exec(`UPDATE "SymptomEntry" SET "startedAt" = NULL, "startedPrecision" = 'UNKNOWN', "startedTimeZoneSource" = NULL WHERE "id" = 'w'`);
    await db.exec(`DELETE FROM "SymptomEntry" WHERE "id" = 'w'; ALTER TABLE "SymptomEntry" ENABLE TRIGGER "SymptomEntry_revision_capture"`);
  });

  it('rolls back to NOT NULL while unused, refuses once a partial date exists, and re-applies to the same result', async () => {
    await db.exec(`ALTER TABLE "SymptomEntry" DISABLE TRIGGER "SymptomEntry_revision_capture";
      UPDATE "SymptomEntry" SET "startedAt" = NULL, "startedPrecision" = 'UNKNOWN', "startedTimeZoneSource" = NULL WHERE "id" = 's2';`);
    await expectDbError(rollbackThrough(db, MIGRATION), /Rollback refused/);
    expect(await columnExists('SymptomEntry', 'startedPrecision')).toBe(true);
    await db.exec(`UPDATE "SymptomEntry" SET "startedAt" = '1899-01-01 00:00:00', "startedPrecision" = 'DATETIME', "startedTimeZoneSource" = 'NOT_CAPTURED' WHERE "id" = 's2';
      ALTER TABLE "SymptomEntry" ENABLE TRIGGER "SymptomEntry_revision_capture";`);

    await rollbackThrough(db, MIGRATION);
    expect(await columnExists('SymptomEntry', 'startedOn')).toBe(false);
    expect(await columnExists('MedicationReaction', 'endedPrecision')).toBe(false);
    expect(await nullable('SymptomEntry')).toBe('NO');
    expect(await nullable('MedicationReaction')).toBe('NO');
    expect(await db.query(instants)).toEqual(before);

    const again = migrateDeploy(db.url);
    expect(again.ok, again.output).toBe(true);
    expect(await nullable('SymptomEntry')).toBe('YES');
    expect(await db.query(instants)).toEqual(before);
  }, 240_000);
});
