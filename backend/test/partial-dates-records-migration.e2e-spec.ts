import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough, type ScratchDatabase } from './helpers/scratch-database.js';

const MIGRATION = '20261207130000_partial_dates_records';

/**
 * M2.8 stage B migration through the real `prisma migrate deploy` on a scratch database with legacy rows: every instant
 * (including one before 1900) becomes DATETIME with NOT_CAPTURED and is not moved; a missing date stays untouched; no
 * revision, timestamp or outbox event; the checks and the capture trigger hold; rollback restores the shape while unused.
 */
describe('Partial dates on records migration (e2e)', () => {
  let db: ScratchDatabase;

  const columnExists = async (table: string, column: string) =>
    (await db.query(`SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = $2`, [table, column])).length > 0;
  const instants = `SELECT "id", "prescribedAt"::text AS a, "startedAt"::text AS b, "endedAt"::text AS c, "updatedAt"::text AS u FROM "Medication"
    UNION ALL SELECT "id", "collectedAt"::text, "reportedAt"::text, NULL, "updatedAt"::text FROM "LaboratoryResult"
    UNION ALL SELECT "id", "documentDate"::text, NULL, NULL, "updatedAt"::text FROM "MedicalDocument" ORDER BY 1`;
  const provenance = `'USER_ENTERED','UNVERIFIED','FORM'`;
  let before: unknown[];

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m28b_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollbackThrough(db, MIGRATION);
    expect(await columnExists('Medication', 'startedPrecision')).toBe(false);
    await db.exec(`
      INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@legacy.test','x','ACTIVE',NOW());
      INSERT INTO "Medication" ("id","userId","name","prescribedAt","startedAt","endedAt","updatedAt","source","verification","inputChannel") VALUES
        ('m1','u1','A','2019-05-01 00:00:00','2019-05-04 22:30:00','2020-01-01 10:00:00','2020-01-02 00:00:00',${provenance}),
        ('m2','u1','B',NULL,NULL,NULL,'2020-01-02 00:00:00',${provenance}),
        ('m3','u1','C',NULL,'1899-12-31 00:00:00',NULL,'2020-01-02 00:00:00',${provenance});
      INSERT INTO "LaboratoryResult" ("id","userId","testName","value","collectedAt","reportedAt","updatedAt","source","verification","inputChannel") VALUES
        ('l1','u1','T',1,'2021-03-03 03:03:03.003','2021-03-05 00:00:00','2020-01-02 00:00:00',${provenance}),
        ('l2','u1','T',1,NULL,NULL,'2020-01-02 00:00:00',${provenance});
      INSERT INTO "MedicalDocument" ("id","userId","type","originalFilename","mimeType","fileSize","storageKey","documentDate","updatedAt","source","verification","inputChannel") VALUES
        ('d1','u1','LAB_REPORT','a.pdf','application/pdf',1,'k1','2022-02-02 00:00:00','2020-01-02 00:00:00','USER_ENTERED','UNVERIFIED','DOCUMENT'),
        ('d2','u1','LAB_REPORT','b.pdf','application/pdf',1,'k2',NULL,'2020-01-02 00:00:00','USER_ENTERED','UNVERIFIED','DOCUMENT');
    `);
    before = await db.query(instants);
    await db.exec(`DELETE FROM "OutboxEvent"`);
    const applied = migrateDeploy(db.url);
    expect(applied.ok, applied.output).toBe(true);
  }, 240_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('records every instant as DATETIME with NOT_CAPTURED without moving it, and leaves a missing date untouched', async () => {
    expect(await db.query(instants)).toEqual(before);
    expect(await db.query(`SELECT "id","prescribedPrecision"::text AS p,"startedPrecision"::text AS s,"startedTimeZoneSource"::text AS z,"endedPrecision"::text AS e,"startedOn" AS o FROM "Medication" ORDER BY 1`)).toEqual([
      { id: 'm1', p: 'DATETIME', s: 'DATETIME', z: 'NOT_CAPTURED', e: 'DATETIME', o: null },
      { id: 'm2', p: null, s: null, z: null, e: null, o: null },
      { id: 'm3', p: null, s: 'DATETIME', z: 'NOT_CAPTURED', e: null, o: null },
    ]);
    expect(await db.query(`SELECT "id","collectedPrecision"::text AS c,"reportedPrecision"::text AS r FROM "LaboratoryResult" ORDER BY 1`)).toEqual([
      { id: 'l1', c: 'DATETIME', r: 'DATETIME' }, { id: 'l2', c: null, r: null },
    ]);
    expect(await db.query(`SELECT "id","documentPrecision"::text AS p,"documentTimeZoneSource"::text AS s FROM "MedicalDocument" ORDER BY 1`)).toEqual([
      { id: 'd1', p: 'DATETIME', s: 'NOT_CAPTURED' }, { id: 'd2', p: null, s: null },
    ]);
  });

  it('is a schema change, not an edit of her record: no revision, no outbox event, triggers restored', async () => {
    expect(await db.query(`SELECT 1 FROM "RecordRevision"`)).toEqual([]);
    expect(await db.query(`SELECT 1 FROM "OutboxEvent"`)).toEqual([]);
    const triggers = await db.query<{ tgname: string; tgenabled: string }>(
      `SELECT tgname, tgenabled FROM pg_trigger WHERE tgname IN ('Medication_revision_capture', 'LaboratoryResult_revision_capture', 'MedicalDocument_finding_stale')`,
    );
    expect(triggers.map((trigger) => trigger.tgenabled)).toEqual(['O', 'O', 'O']);
  });

  it('keeps the five columns of a date consistent for any writer, and refuses an inconsistent date', async () => {
    const m = async (id: string) => (await db.query(`SELECT "startedAt"::text AS at,"startedOn"::text AS o,"startedPrecision"::text AS p,"startedTimeZone" AS z,"startedTimeZoneSource"::text AS s FROM "Medication" WHERE "id" = '${id}'`))[0];
    await db.exec(`ALTER TABLE "Medication" DISABLE TRIGGER "Medication_revision_capture"`);
    // a writer that sets only the instant
    await db.exec(`INSERT INTO "Medication" ("id","userId","name","startedAt","updatedAt","source","verification","inputChannel") VALUES ('w1','u1','W','2024-01-01 00:00:00',NOW(),${provenance})`);
    expect(await m('w1')).toEqual({ at: '2024-01-01 00:00:00', o: null, p: 'DATETIME', z: null, s: 'NOT_CAPTURED' });
    // a changed instant never keeps a captured zone
    await db.exec(`UPDATE "Medication" SET "startedTimeZone" = NULL, "startedPrecision" = 'DATETIME' WHERE "id" = 'w1'`);
    await db.exec(`UPDATE "Medication" SET "startedAt" = NULL, "startedPrecision" = 'DAY', "startedOn" = '2024-02-01', "startedTimeZoneSource" = NULL WHERE "id" = 'w1'`);
    expect(await m('w1')).toEqual({ at: null, o: '2024-02-01', p: 'DAY', z: null, s: null });
    // writing an instant over a period makes it that instant
    await db.exec(`UPDATE "Medication" SET "startedAt" = '2024-03-03 03:00:00' WHERE "id" = 'w1'`);
    expect(await m('w1')).toEqual({ at: '2024-03-03 03:00:00', o: null, p: 'DATETIME', z: null, s: 'NOT_CAPTURED' });
    // the capture zone of an unchanged instant is immutable
    await expectDbError(db.exec(`UPDATE "Medication" SET "startedTimeZone" = 'Asia/Kolkata', "startedTimeZoneSource" = 'PREFERENCE' WHERE "id" = 'w1'`), /immutable/);
    // clearing the instant clears the date
    await db.exec(`UPDATE "Medication" SET "startedAt" = NULL WHERE "id" = 'w1'`);
    expect(await m('w1')).toEqual({ at: null, o: null, p: null, z: null, s: null });
    const check = /Medication_started_date/;
    await expectDbError(db.exec(`UPDATE "Medication" SET "startedPrecision" = 'DAY' WHERE "id" = 'w1'`), check);
    await expectDbError(db.exec(`UPDATE "Medication" SET "startedPrecision" = 'MONTH', "startedOn" = '2024-02-02' WHERE "id" = 'w1'`), check);
    await expectDbError(db.exec(`UPDATE "Medication" SET "startedPrecision" = 'YEAR', "startedOn" = '1899-01-01' WHERE "id" = 'w1'`), check);
    await expectDbError(db.exec(`UPDATE "Medication" SET "startedPrecision" = 'UNKNOWN', "startedOn" = '2024-01-01' WHERE "id" = 'w1'`), check);
    await db.exec(`DELETE FROM "Medication" WHERE "id" = 'w1'; ALTER TABLE "Medication" ENABLE TRIGGER "Medication_revision_capture"`);
  });

  it('rolls back while unused without moving an instant, refuses once a partial date exists, and re-applies to the same result', async () => {
    const coded = `SELECT "id","startedPrecision"::text AS p FROM "Medication" ORDER BY 1`;
    const reading = await db.query(coded);

    await db.exec(`ALTER TABLE "MedicalDocument" DISABLE TRIGGER "MedicalDocument_finding_stale"; UPDATE "MedicalDocument" SET "documentPrecision" = 'UNKNOWN' WHERE "id" = 'd2'; ALTER TABLE "MedicalDocument" ENABLE TRIGGER "MedicalDocument_finding_stale"`);
    await expectDbError(rollbackThrough(db, MIGRATION), /Rollback refused/);
    expect(await columnExists('Medication', 'startedPrecision')).toBe(true);
    await db.exec(`ALTER TABLE "MedicalDocument" DISABLE TRIGGER "MedicalDocument_finding_stale"; UPDATE "MedicalDocument" SET "documentPrecision" = NULL WHERE "id" = 'd2'; ALTER TABLE "MedicalDocument" ENABLE TRIGGER "MedicalDocument_finding_stale"`);

    await rollbackThrough(db, MIGRATION);
    for (const [table, column] of [['Medication', 'startedPrecision'], ['LaboratoryResult', 'collectedOn'], ['MedicalDocument', 'documentTimeZone']]) {
      expect(await columnExists(table, column), `${table}.${column}`).toBe(false);
    }
    expect(await db.query(instants)).toEqual(before);
    expect((await db.query(`SELECT 1 FROM pg_proc WHERE proname IN ('femme_record_instant_capture', 'femme_record_partial_valid')`)).length).toBe(0);

    const again = migrateDeploy(db.url);
    expect(again.ok, again.output).toBe(true);
    expect(await db.query(coded)).toEqual(reading);
  }, 240_000);
});
