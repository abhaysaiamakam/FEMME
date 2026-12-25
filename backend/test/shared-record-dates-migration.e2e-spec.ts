import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import {
  createScratchDatabase,
  migrateDeploy,
  migrateResolveRolledBack,
  rollbackThrough,
  type ScratchDatabase,
} from './helpers/scratch-database.js';

const MIGRATION = '20261205190000_shared_record_dates';

/**
 * M1.5 stage C migration through the real `prisma migrate deploy` on a scratch
 * database: existing instants become DATETIME with NOT_CAPTURED and are never
 * moved; a failed deploy applies nothing and recovers; rollback restores the
 * previous schema while unused and is refused once anything it cannot hold exists.
 */
describe('Shared record dates migration (e2e)', () => {
  let db: ScratchDatabase;

  const columnExists = async (table: string, column: string) =>
    (await db.query(`SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = $2`, [table, column])).length > 0;
  const eventTypes = async () =>
    (await db.query<{ v: string }>(`SELECT unnest(enum_range(NULL::"HealthEventType"))::text AS v`)).map((row) => row.v);
  const occurredAtNullable = async () =>
    (await db.query<{ n: string }>(`SELECT is_nullable AS n FROM information_schema.columns WHERE table_name = 'HealthEvent' AND column_name = 'occurredAt'`))[0].n;
  const snapshot = async () =>
    db.query(`SELECT "id", "occurredAt"::text AS at, "revision", "updatedAt"::text AS u FROM "HealthEvent"
              UNION ALL SELECT "id", COALESCE("diagnosedAt"::text, '') || '|' || COALESCE("resolvedAt"::text, ''), "revision", "updatedAt"::text FROM "MedicalCondition" ORDER BY 1`);
  const rollback = async () => rollbackThrough(db, MIGRATION);

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m15c_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollback();
    expect(await columnExists('HealthEvent', 'occurredPrecision')).toBe(false);

    await db.exec(`
      INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@legacy.test','x','ACTIVE',NOW());
      INSERT INTO "HealthEvent" ("id","userId","type","title","occurredAt","updatedAt","source","verification","inputChannel")
        VALUES ('e1','u1','PROCEDURE','Legacy procedure','2019-05-04 22:30:00','2020-01-01 00:00:00','USER_ENTERED','UNVERIFIED','FORM');
      INSERT INTO "MedicalCondition" ("id","userId","name","status","diagnosedAt","resolvedAt","updatedAt","source","verification","inputChannel")
        VALUES ('c1','u1','Anaemia','RESOLVED','2015-02-01 10:00:00','2016-03-01 10:00:00','2020-01-01 00:00:00','USER_ENTERED','UNVERIFIED','FORM'),
               ('c2','u1','Asthma','ACTIVE',NULL,NULL,'2020-01-01 00:00:00','USER_ENTERED','UNVERIFIED','FORM');
    `);
  }, 180_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('a failed deploy applies nothing and recovers with migrate resolve', async () => {
    const before = await snapshot();
    await db.exec(`CREATE FUNCTION "femme_record_date_capture"() RETURNS trigger AS $$ BEGIN RETURN NEW; END $$ LANGUAGE plpgsql;`);

    expect(migrateDeploy(db.url).ok).toBe(false);
    expect(await columnExists('HealthEvent', 'occurredPrecision')).toBe(false);
    expect(await eventTypes()).not.toContain('HOSPITAL_ADMISSION');
    expect(await occurredAtNullable()).toBe('NO');
    expect(await snapshot()).toEqual(before);

    await db.exec(`DROP FUNCTION "femme_record_date_capture"();`);
    migrateResolveRolledBack(db.url, MIGRATION);
    const recovered = migrateDeploy(db.url);
    expect(recovered.ok, recovered.output).toBe(true);
  }, 180_000);

  it('records every existing instant as DATETIME with NOT_CAPTURED, unmoved, without revisions', async () => {
    expect(await db.query(`SELECT "occurredAt"::text AS at, "occurredPrecision"::text AS p, "occurredTimeZone" AS z, "occurredTimeZoneSource"::text AS s, "revision" FROM "HealthEvent"`)).toEqual([
      { at: '2019-05-04 22:30:00', p: 'DATETIME', z: null, s: 'NOT_CAPTURED', revision: 1 },
    ]);
    expect(await db.query(`SELECT "id", "diagnosedPrecision"::text AS dp, "diagnosedTimeZoneSource"::text AS ds, "resolvedPrecision"::text AS rp, "diagnosedAt"::text AS da FROM "MedicalCondition" ORDER BY "id"`)).toEqual([
      { id: 'c1', dp: 'DATETIME', ds: 'NOT_CAPTURED', rp: 'DATETIME', da: '2015-02-01 10:00:00' },
      { id: 'c2', dp: null, ds: null, rp: null, da: null },
    ]);
    expect(await db.query(`SELECT 1 FROM "RecordRevision"`)).toEqual([]);
    expect(await db.query(`SELECT "updatedAt"::text AS u FROM "HealthEvent"`)).toEqual([{ u: '2020-01-01 00:00:00' }]);
    expect(await eventTypes()).toContain('HOSPITAL_ADMISSION');
    expect(await occurredAtNullable()).toBe('YES');
  });

  it('rolls back cleanly while unused (enum, NOT NULL and assertion functions restored) and re-applies', async () => {
    await rollback();
    expect(await columnExists('HealthEvent', 'category')).toBe(false);
    expect(await columnExists('MedicalCondition', 'diagnosedPrecision')).toBe(false);
    expect(await occurredAtNullable()).toBe('NO');
    expect(await eventTypes()).toEqual(['SYMPTOM', 'DIAGNOSIS', 'TREATMENT', 'MEDICATION', 'LAB_RESULT', 'APPOINTMENT', 'PROCEDURE', 'LIFESTYLE', 'OTHER']);
    expect((await db.query(`SELECT 1 FROM pg_type WHERE typname IN ('TimeZoneSource', 'HealthEventCategory')`)).length).toBe(0);
    const definitions = await db.query<{ d: string }>(
      `SELECT pg_get_functiondef(oid) AS d FROM pg_proc WHERE proname IN ('femme_section_entry_recorded', 'femme_section_has_contradicting_entry')`,
    );
    expect(definitions).toHaveLength(2);
    for (const { d } of definitions) expect(d).not.toContain('HOSPITAL_ADMISSION');
    expect((await db.query(`SELECT 1 FROM pg_trigger WHERE tgname = 'HealthEvent_section_entry'`)).length).toBe(1);

    expect(migrateDeploy(db.url).ok).toBe(true);
    expect(await columnExists('HealthEvent', 'occurredPrecision')).toBe(true);
  }, 180_000);

  it('refuses to roll back once a calendar date, a captured zone, a category, an admission or such a revision exists', async () => {
    const refused = /Rollback refused/;
    const cases = [
      `INSERT INTO "HealthEvent" ("id","userId","type","title","occurredOn","occurredPrecision","updatedAt","source","verification","inputChannel") VALUES ('r1','u1','OTHER','Month','2020-03-01','MONTH',NOW(),'USER_ENTERED','UNVERIFIED','FORM')`,
      `INSERT INTO "HealthEvent" ("id","userId","type","title","occurredAt","category","updatedAt","source","verification","inputChannel") VALUES ('r1','u1','PROCEDURE','Cat','2020-03-01 00:00:00','OBSTETRIC',NOW(),'USER_ENTERED','UNVERIFIED','FORM')`,
      `INSERT INTO "HealthEvent" ("id","userId","type","title","occurredAt","updatedAt","source","verification","inputChannel") VALUES ('r1','u1','HOSPITAL_ADMISSION','Stay','2020-03-01 00:00:00',NOW(),'USER_ENTERED','UNVERIFIED','FORM')`,
      `INSERT INTO "MedicalCondition" ("id","userId","name","diagnosedAt","diagnosedPrecision","diagnosedTimeZone","diagnosedTimeZoneSource","updatedAt","source","verification","inputChannel") VALUES ('r1','u1','Zone','2020-03-01 00:00:00','DATETIME','Asia/Kolkata','REQUEST',NOW(),'USER_ENTERED','UNVERIFIED','FORM')`,
    ];
    for (const insert of cases) {
      await db.exec(insert);
      await expectDbError(rollback(), refused);
      expect(await columnExists('HealthEvent', 'occurredPrecision')).toBe(true);
      await db.exec(`DELETE FROM "HealthEvent" WHERE "id" = 'r1'; DELETE FROM "MedicalCondition" WHERE "id" = 'r1';`);
    }

    // A revision that kept a calendar date, although the row is back to a legacy instant.
    await db.exec(`
      BEGIN;
      SELECT set_config('femme.revision_context', '{"actorKind":"PATIENT","actorId":"u1","workflow":"PATIENT_API","reasonCode":"USER_EDIT","note":null}', true);
      UPDATE "HealthEvent" SET "occurredAt" = NULL, "occurredOn" = '2019-05-01', "occurredPrecision" = 'MONTH', "occurredTimeZoneSource" = NULL WHERE "id" = 'e1';
      COMMIT;
      BEGIN;
      SELECT set_config('femme.revision_context', '{"actorKind":"PATIENT","actorId":"u1","workflow":"PATIENT_API","reasonCode":"USER_CORRECTION","note":null}', true);
      UPDATE "HealthEvent" SET "occurredAt" = '2019-05-04 22:30:00', "occurredOn" = NULL, "occurredPrecision" = 'DATETIME', "occurredTimeZoneSource" = 'NOT_CAPTURED' WHERE "id" = 'e1';
      COMMIT;
    `);
    expect(await db.query(`SELECT "occurredPrecision"::text AS p FROM "HealthEvent" WHERE "id" = 'e1'`)).toEqual([{ p: 'DATETIME' }]);
    await expectDbError(rollback(), /Rollback refused: revision history holds stage C dates/);
  });
});
