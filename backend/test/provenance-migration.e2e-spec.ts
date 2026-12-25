import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createScratchDatabase,
  migrateDeploy,
  migrateResolveRolledBack,
  rollbackThrough,
  type ScratchDatabase,
} from './helpers/scratch-database.js';

const MIGRATION = '20261205150000_provenance_taxonomy';

/**
 * M2.1 migration on realistic pre-M2.1 rows, through the real
 * `prisma migrate deploy` (P2: no guessed history; ADR-041/042):
 * channel backfilled only where the table or a link proves it; the failure
 * path is atomic and recoverable; rollback restores the previous schema and
 * refuses once live channels exist.
 */
describe('Provenance migration (e2e)', () => {
  let db: ScratchDatabase;

  const columnExists = async (table: string, column: string) =>
    (await db.query(`SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = $2`, [table, column])).length > 0;

  // Later migrations (M2.2) build on this one and are rolled back first.
  const rollback = async () => rollbackThrough(db, MIGRATION);

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m21_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollback();
    expect(await columnExists('HealthEvent', 'inputChannel')).toBe(false);

    // Pre-M2.1 rows, written as the old schema allowed (provenance defaults, no channel).
    await db.exec(`
      INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@legacy.test','x','ACTIVE',NOW());
      INSERT INTO "HealthEvent" ("id","userId","type","title","occurredAt","updatedAt") VALUES ('he1','u1','OTHER','Legacy event',NOW(),NOW());
      INSERT INTO "Medication" ("id","userId","name","updatedAt") VALUES ('med1','u1','Legacy medication',NOW());
      INSERT INTO "MedicationSchedule" ("id","userId","medicationId","frequencyType","startsAt","updatedAt") VALUES ('sch1','u1','med1','DAILY',NOW(),NOW());
      INSERT INTO "CyclePrediction" ("id","userId","type","predictedDate","algorithmVersion") VALUES ('cp1','u1','NEXT_PERIOD','2026-12-01','legacy');
      INSERT INTO "MedicalDocument" ("id","userId","type","originalFilename","mimeType","fileSize","storageKey","updatedAt")
        VALUES ('doc1','u1','LAB_REPORT','legacy.pdf','application/pdf',10,'legacy/doc1.pdf',NOW());
      INSERT INTO "DocumentExtraction" ("id","documentId","updatedAt") VALUES ('ex1','doc1',NOW());
      INSERT INTO "DocumentObservation" ("id","extractionId","position","originalTestName","originalValue","originalEvidence","sourcePage","updatedAt")
        VALUES ('obs1','ex1',0,'Hb','13','Hb 13',1,NOW());
      INSERT INTO "LaboratoryResult" ("id","userId","testName","source","verification","sourceDocumentId","sourceObservationId","updatedAt")
        VALUES ('lab-linked','u1','Hb','AI_EXTRACTED','USER_CONFIRMED','doc1','obs1',NOW());
      INSERT INTO "LaboratoryResult" ("id","userId","testName","source","verification","updatedAt")
        VALUES ('lab-unlinked','u1','Ferritin','AI_EXTRACTED','USER_CONFIRMED',NOW());
    `);
  }, 180_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('a failed deploy applies nothing and recovers with migrate resolve', async () => {
    await db.exec(`CREATE FUNCTION "femme_provenance_guard"() RETURNS trigger AS $$ BEGIN RETURN NEW; END $$ LANGUAGE plpgsql;`);

    const failed = migrateDeploy(db.url);
    expect(failed.ok).toBe(false);
    expect(await columnExists('HealthEvent', 'inputChannel')).toBe(false);
    expect(await columnExists('MedicationSchedule', 'source')).toBe(false);

    await db.exec(`DROP FUNCTION "femme_provenance_guard"();`);
    migrateResolveRolledBack(db.url, MIGRATION);
    const recovered = migrateDeploy(db.url);
    expect(recovered.ok, recovered.output).toBe(true);
  }, 180_000);

  it('backfills channel only where proven, and gives previously unlabelled tables their provenance', async () => {
    const rows = await db.query<{ id: string; source: string; verification: string; channel: string }>(`
      SELECT 'he1' AS id, "source"::text AS source, "verification"::text AS verification, "inputChannel"::text AS channel FROM "HealthEvent" WHERE "id" = 'he1'
      UNION ALL SELECT 'med1', "source"::text, "verification"::text, "inputChannel"::text FROM "Medication" WHERE "id" = 'med1'
      UNION ALL SELECT 'sch1', "source"::text, "verification"::text, "inputChannel"::text FROM "MedicationSchedule" WHERE "id" = 'sch1'
      UNION ALL SELECT 'cp1', "source"::text, "verification"::text, "inputChannel"::text FROM "CyclePrediction" WHERE "id" = 'cp1'
      UNION ALL SELECT 'doc1', "source"::text, "verification"::text, "inputChannel"::text FROM "MedicalDocument" WHERE "id" = 'doc1'
      UNION ALL SELECT "id", "source"::text, "verification"::text, "inputChannel"::text FROM "LaboratoryResult"
    `);
    const byId = Object.fromEntries(rows.map((row) => [row.id, row]));

    // The REST channel (form or quick log) cannot be proven for patient entries.
    expect(byId.he1).toMatchObject({ source: 'USER_ENTERED', verification: 'UNVERIFIED', channel: 'UNRECORDED' });
    expect(byId.med1).toMatchObject({ channel: 'UNRECORDED' });
    expect(byId.sch1).toMatchObject({ source: 'USER_ENTERED', verification: 'UNVERIFIED', channel: 'UNRECORDED' });
    // Proven by table semantics or links.
    expect(byId.cp1).toMatchObject({ source: 'SYSTEM_GENERATED', verification: 'UNVERIFIED', channel: 'SYSTEM' });
    expect(byId.doc1).toMatchObject({ source: 'USER_ENTERED', verification: 'UNVERIFIED', channel: 'DOCUMENT' });
    expect(byId['lab-linked']).toMatchObject({ channel: 'DOCUMENT' });
    expect(byId['lab-unlinked']).toMatchObject({ channel: 'UNRECORDED' });

    // Defaults are gone: an insert without provenance fails.
    await expect(
      db.query(`INSERT INTO "HealthEvent" ("id","userId","type","title","occurredAt","updatedAt") VALUES ('he2','u1','OTHER','x',NOW(),NOW())`),
    ).rejects.toThrow(/null value in column "source"|violates not-null/);
  });

  it('rolls back cleanly while no live channel exists, and re-applies identically', async () => {
    await rollback();
    expect(await columnExists('HealthEvent', 'inputChannel')).toBe(false);
    expect(await columnExists('CyclePrediction', 'source')).toBe(false);
    const [event] = await db.query<{ source: string }>(`SELECT "source"::text AS source FROM "HealthEvent" WHERE "id" = 'he1'`);
    expect(event.source).toBe('USER_ENTERED');

    expect(migrateDeploy(db.url).ok).toBe(true);
    const [prediction] = await db.query<{ channel: string }>(`SELECT "inputChannel"::text AS channel FROM "CyclePrediction" WHERE "id" = 'cp1'`);
    expect(prediction.channel).toBe('SYSTEM');
  }, 180_000);

  it('refuses to roll back once a record carries a live workflow channel', async () => {
    await db.exec(`
      INSERT INTO "HealthEvent" ("id","userId","type","title","occurredAt","updatedAt","source","verification","inputChannel")
      VALUES ('he-live','u1','OTHER','Live entry',NOW(),NOW(),'USER_ENTERED','UNVERIFIED','FORM');
    `);

    await expect(rollback()).rejects.toThrow(/Rollback refused: HealthEvent has 1 records/);
    expect(await columnExists('HealthEvent', 'inputChannel')).toBe(true);
  });
});
