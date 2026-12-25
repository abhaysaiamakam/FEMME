import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import {
  createScratchDatabase,
  migrateDeploy,
  migrateResolveRolledBack,
  rollbackThrough,
  type ScratchDatabase,
} from './helpers/scratch-database.js';

const MIGRATION = '20261205180000_profile_sections';

/**
 * M1.5 stage B migration through the real `prisma migrate deploy`: purely
 * additive (existing rows unchanged), atomic on failure and recoverable,
 * rolled back cleanly while unused (the revision reason enum is restored),
 * and refused once section data exists.
 */
describe('Profile sections migration (e2e)', () => {
  let db: ScratchDatabase;

  const tableExists = async (table: string) => (await db.query(`SELECT 1 FROM pg_tables WHERE tablename = $1`, [table])).length > 0;
  const rollback = async () => rollbackThrough(db, MIGRATION);
  const reasonValues = async () =>
    (await db.query<{ v: string }>(`SELECT unnest(enum_range(NULL::"RevisionReason"))::text AS v`)).map((row) => row.v);
  const snapshot = async () =>
    db.query(`SELECT "id", "name", "status"::text, "revision" FROM "MedicalCondition" UNION ALL SELECT "id", "name", "status"::text, "revision" FROM "Medication" ORDER BY 1`);

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m15b_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollback();
    expect(await tableExists('Allergy')).toBe(false);

    await db.exec(`
      INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@legacy.test','x','ACTIVE',NOW());
      INSERT INTO "MedicalCondition" ("id","userId","name","status","updatedAt","source","verification","inputChannel") VALUES ('c1','u1','Asthma','ACTIVE',NOW(),'USER_ENTERED','UNVERIFIED','FORM');
      INSERT INTO "Medication" ("id","userId","name","status","updatedAt","source","verification","inputChannel") VALUES ('m1','u1','Levothyroxine','ACTIVE',NOW(),'USER_ENTERED','UNVERIFIED','FORM');
    `);
  }, 180_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('a failed deploy applies nothing and recovers with migrate resolve', async () => {
    const before = await snapshot();
    await db.exec(`CREATE FUNCTION "femme_goal_guard"() RETURNS trigger AS $$ BEGIN RETURN NEW; END $$ LANGUAGE plpgsql;`);

    expect(migrateDeploy(db.url).ok).toBe(false);
    expect(await tableExists('Allergy')).toBe(false);
    expect(await tableExists('ProfileSectionAssertion')).toBe(false);
    expect(await reasonValues()).not.toContain('ASSESSMENT_RECORDED');
    expect(await snapshot()).toEqual(before);

    await db.exec(`DROP FUNCTION "femme_goal_guard"();`);
    migrateResolveRolledBack(db.url, MIGRATION);
    const recovered = migrateDeploy(db.url);
    expect(recovered.ok, recovered.output).toBe(true);
  }, 180_000);

  it('is additive: existing records are unchanged and links resolve to her own medication only', async () => {
    expect(await snapshot()).toEqual([
      { id: 'c1', name: 'Asthma', status: 'ACTIVE', revision: 1 },
      { id: 'm1', name: 'Levothyroxine', status: 'ACTIVE', revision: 1 },
    ]);
    expect(await reasonValues()).toContain('ASSESSMENT_RECORDED');

    await db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u2','u2@legacy.test','x','ACTIVE',NOW());`);
    await expectDbError(
      db.exec(`INSERT INTO "Allergy" ("id","userId","substance","category","assertion","clinicalStatus","medicationId","source","verification","inputChannel","updatedAt")
               VALUES ('a-x','u2','Levothyroxine','DRUG','SUSPECTED','ACTIVE','m1','USER_ENTERED','UNVERIFIED','FORM',NOW());`),
      /violates foreign key constraint "Allergy_medicationId_userId_fkey"/,
    );
  });

  it('rolls back cleanly while unused (restoring the reason enum) and re-applies', async () => {
    await rollback();
    expect(await tableExists('Allergy')).toBe(false);
    expect(await reasonValues()).toEqual(['USER_EDIT', 'USER_CORRECTION', 'STATUS_CHANGE', 'LINKED_RECORD_REMOVED']);
    expect((await db.query(`SELECT 1 FROM pg_trigger WHERE tgname = 'MedicalCondition_section_entry'`)).length).toBe(0);

    expect(migrateDeploy(db.url).ok).toBe(true);
    expect(await tableExists('Allergy')).toBe(true);
  }, 180_000);

  it('refuses to roll back once section data exists', async () => {
    await db.exec(`INSERT INTO "FamilyHistoryEntry" ("id","userId","relative","conditionText","source","verification","inputChannel","updatedAt")
                   VALUES ('f1','u1','MOTHER','Diabetes','USER_ENTERED','UNVERIFIED','FORM',NOW());`);
    await expectDbError(rollback(), /Rollback refused: profile section data exists/);
    expect(await tableExists('FamilyHistoryEntry')).toBe(true);
  });
});
