import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import { createScratchDatabase, migrateDeploy, readRollbackScript, rollbackThrough, type ScratchDatabase } from './helpers/scratch-database.js';

const MIGRATION = '20261208110000_duplicate_set_aside';

/** M2.4 stage C migration on a scratch database: additive; the rollback says what it loses and is refused until told so. */
describe('Duplicate set-aside migration (e2e)', () => {
  let db: ScratchDatabase;
  const TABLES = ['CycleRecord', 'SymptomEntry', 'Measurement', 'LaboratoryResult'];
  const columns = async () =>
    (await db.query<{ table_name: string }>(`SELECT table_name FROM information_schema.columns WHERE column_name = 'duplicateOfId' ORDER BY 1`)).map((row) => row.table_name);
  const period = (id: string) =>
    db.exec(`INSERT INTO "CycleRecord" ("id","userId","periodStart","source","verification","inputChannel","updatedAt") VALUES ('${id}','u1','2026-03-01','USER_ENTERED','UNVERIFIED','FORM',NOW())`);
  const rows = () => db.query(`SELECT to_jsonb(t) - 'duplicateOfId' AS "row" FROM "CycleRecord" t ORDER BY "id"`);
  const asPatient = (sql: string) =>
    db.exec(`BEGIN; SELECT set_config('femme.revision_context', '{"actorKind":"PATIENT","actorId":"u1","workflow":"PATIENT_API","reasonCode":"STATUS_CHANGE"}', true); ${sql}; COMMIT;`);
  let before: unknown[];

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m24c_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollbackThrough(db, MIGRATION);
    expect(await columns()).toEqual([]);
    await db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@legacy.test','x','ACTIVE',NOW())`);
    await period('a');
    await period('b');
    before = await rows();
    const applied = migrateDeploy(db.url);
    expect(applied.ok, applied.output).toBe(true);
  }, 240_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('adds an empty column to the four tables and changes no existing row', async () => {
    expect(await columns()).toEqual([...TABLES].sort());
    expect(await rows()).toEqual(before);
    expect(await db.query(`SELECT 1 FROM "CycleRecord" WHERE "duplicateOfId" IS NOT NULL`)).toHaveLength(0);
    expect(await db.query(`SELECT 1 FROM "RecordRevision"`)).toHaveLength(0);
  });

  it('refuses rollback while a record is set aside; told to lose the choices, restores them, keeps the log, and applies again', async () => {
    await asPatient(`UPDATE "CycleRecord" SET "duplicateOfId"='a' WHERE "id"='b'`);
    await db.exec(`INSERT INTO "DuplicateDecision" ("id","userId","actorId","recordType","firstId","secondId","keptId","choice","firstVersion","secondVersion")
      VALUES ('d1','u1','u1','PERIOD','a','b','a','SAME_THING',1,1)`);
    await expectDbError(rollbackThrough(db, MIGRATION), /Rollback refused/);
    expect(await columns()).toHaveLength(4);

    await db.exec(`SET femme.rollback_loses_choices = 'yes'; ${await readRollbackScript(MIGRATION)}`);
    expect(await columns()).toEqual([]);
    expect(await db.query(`SELECT "id" FROM "CycleRecord" ORDER BY "id"`)).toEqual([{ id: 'a' }, { id: 'b' }]);
    expect(await db.query(`SELECT "id","choice","keptId" FROM "DuplicateDecision"`)).toEqual([{ id: 'd1', choice: 'SAME_THING', keptId: 'a' }]);
    await expectDbError(
      db.exec(`INSERT INTO "DuplicateDecision" ("id","userId","actorId","recordType","firstId","secondId","choice","firstVersion","secondVersion") VALUES ('d2','u1','u1','PERIOD','c','e','SAME_THING',1,1)`),
      /choice_available/,
    );

    // applying again, with that old row in the log
    const again = migrateDeploy(db.url);
    expect(again.ok, again.output).toBe(true);
    expect(await columns()).toHaveLength(4);
  }, 240_000);
});
