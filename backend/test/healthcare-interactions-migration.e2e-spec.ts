import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough, type ScratchDatabase } from './helpers/scratch-database.js';

const MIGRATION = '20261207200000_healthcare_interactions';

/** M2.5 stage C migration on a scratch database with existing events and documents. */
describe('Healthcare interactions migration (e2e)', () => {
  let db: ScratchDatabase;
  const provenance = `'USER_ENTERED','UNVERIFIED','FORM'`;
  const rows = `SELECT "id", "updatedAt"::text AS u, "revision" FROM "HealthEvent" ORDER BY 1`;
  let before: unknown[];
  const column = async () => (await db.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'MedicalDocument' AND column_name = 'healthEventId'`)).length;
  const event = (id: string, type: string, user = 'u1') =>
    db.exec(`INSERT INTO "HealthEvent" ("id","userId","type","title","occurredPrecision","updatedAt","source","verification","inputChannel") VALUES ('${id}','${user}','${type}','t','UNKNOWN','2020-01-02',${provenance})`);

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m25c_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollbackThrough(db, MIGRATION);
    expect(await column()).toBe(0);
    await db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@legacy.test','x','ACTIVE',NOW()), ('u2','u2@legacy.test','x','ACTIVE',NOW())`);
    await event('visit', 'APPOINTMENT');
    await event('note', 'DIAGNOSIS');
    await event('theirs', 'APPOINTMENT', 'u2');
    await db.exec(`INSERT INTO "MedicalDocument" ("id","userId","type","originalFilename","mimeType","fileSize","storageKey","updatedAt","source","verification","inputChannel") VALUES ('d1','u1','OTHER','a','application/pdf',1,'k1',NOW(),'USER_ENTERED','UNVERIFIED','DOCUMENT')`);
    before = await db.query(rows);
    const applied = migrateDeploy(db.url);
    expect(applied.ok, applied.output).toBe(true);
  }, 240_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('changes no existing record and holds the rules itself', async () => {
    expect(await db.query(rows)).toEqual(before);
    expect(await db.query(`SELECT 1 FROM "RecordRevision"`)).toEqual([]);

    await expectDbError(db.exec(`UPDATE "MedicalDocument" SET "healthEventId"='theirs' WHERE "id"='d1'`), /foreign key|MedicalDocument_healthEventId_userId_fkey/);
    await expectDbError(db.exec(`UPDATE "MedicalDocument" SET "healthEventId"='note' WHERE "id"='d1'`), /only to an appointment/);
    await db.exec(`UPDATE "MedicalDocument" SET "healthEventId"='visit' WHERE "id"='d1'`);
    await expectDbError(
      db.exec(`ALTER TABLE "HealthEvent" DISABLE TRIGGER "HealthEvent_revision_capture"; UPDATE "HealthEvent" SET "type"='OTHER' WHERE "id"='visit'`),
      /stays an appointment/,
    );
    await db.exec(`ALTER TABLE "HealthEvent" ENABLE TRIGGER "HealthEvent_revision_capture"`);
    await expectDbError(
      db.exec(`INSERT INTO "HealthEvent" ("id","userId","type","title","clinicianName","occurredPrecision","updatedAt","source","verification","inputChannel") VALUES ('x','u1','OTHER','t','Dr','UNKNOWN',NOW(),${provenance})`),
      /HealthEvent_interaction_fields/,
    );

    // deleting the event clears the link and nothing else
    await db.exec(`DELETE FROM "HealthEvent" WHERE "id"='visit'`);
    expect(await db.query(`SELECT "userId" AS owner, "healthEventId" AS link FROM "MedicalDocument" WHERE "id"='d1'`)).toEqual([{ owner: 'u1', link: null }]);
  });

  it('refuses rollback while details exist, then rolls back and applies again', async () => {
    await event('visit2', 'APPOINTMENT');
    await db.exec(`UPDATE "MedicalDocument" SET "healthEventId"='visit2' WHERE "id"='d1'`);
    await expectDbError(rollbackThrough(db, MIGRATION), /Rollback refused/);
    await db.exec(`UPDATE "MedicalDocument" SET "healthEventId"=NULL WHERE "id"='d1'`);
    await rollbackThrough(db, MIGRATION);
    expect(await column()).toBe(0);
    expect(migrateDeploy(db.url).ok).toBe(true);
    expect(await column()).toBe(1);
  }, 240_000);
});
