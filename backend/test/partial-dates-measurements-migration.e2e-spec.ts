import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough, type ScratchDatabase } from './helpers/scratch-database.js';

const MIGRATION = '20261207150000_partial_dates_measurements';

/**
 * M2.8 stage D migration through the real `prisma migrate deploy` on a scratch database with legacy readings and
 * blood-pressure pairs: every instant becomes DATETIME with NOT_CAPTURED, unmoved; no revision or outbox event; a pair
 * must agree in every date column; the list indexes exist; rollback restores NOT NULL and the old pair rule.
 */
describe('Partial dates on measurements migration (e2e)', () => {
  let db: ScratchDatabase;
  const provenance = `'USER_ENTERED','UNVERIFIED','FORM'`;
  const instants = `SELECT "id", "measuredAt"::text AS a, "updatedAt"::text AS u, "revision" FROM "Measurement" ORDER BY 1`;
  let before: unknown[];

  const columnExists = async (column: string) =>
    (await db.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'Measurement' AND column_name = $1`, [column])).length > 0;
  const nullable = async () =>
    (await db.query<{ n: string }>(`SELECT is_nullable AS n FROM information_schema.columns WHERE table_name = 'Measurement' AND column_name = 'measuredAt'`))[0].n;
  const pairRule = async () => (await db.query<{ d: string }>(`SELECT pg_get_functiondef('femme_blood_pressure_pair_check'::regproc) AS d`))[0].d;
  const indexes = async () => (await db.query<{ i: string }>(`SELECT indexname AS i FROM pg_indexes WHERE tablename = 'Measurement' AND indexname LIKE '%listOrder%' ORDER BY 1`)).map((row) => row.i);

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m28d_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollbackThrough(db, MIGRATION);
    expect(await columnExists('measuredPrecision')).toBe(false);
    expect(await nullable()).toBe('NO');
    await db.exec(`
      INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@legacy.test','x','ACTIVE',NOW());
      INSERT INTO "Measurement" ("id","userId","type","value","unit","measuredAt","updatedAt","source","verification","inputChannel","pairingId") VALUES
        ('a','u1','WEIGHT',60,'kg','2019-05-04 22:30:00.123','2020-01-02 00:00:00',${provenance},NULL),
        ('b','u1','HEIGHT',170,'cm','1899-06-01 00:00:00','2020-01-02 00:00:00',${provenance},NULL),
        ('s','u1','BLOOD_PRESSURE_SYSTOLIC',120,'mmHg','2021-01-01 08:00:00','2020-01-02 00:00:00',${provenance},'bp1'),
        ('d','u1','BLOOD_PRESSURE_DIASTOLIC',80,'mmHg','2021-01-01 08:00:00','2020-01-02 00:00:00',${provenance},'bp1');
    `);
    before = await db.query(instants);
    await db.exec(`DELETE FROM "OutboxEvent"`);
    const applied = migrateDeploy(db.url);
    expect(applied.ok, applied.output).toBe(true);
  }, 240_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('records every instant as DATETIME with NOT_CAPTURED without moving it', async () => {
    expect(await db.query(instants)).toEqual(before);
    expect(await db.query(`SELECT DISTINCT "measuredPrecision"::text AS p, "measuredTimeZoneSource"::text AS s, "measuredOn" AS o FROM "Measurement"`)).toEqual([{ p: 'DATETIME', s: 'NOT_CAPTURED', o: null }]);
    expect(await db.query(`SELECT 1 FROM "RecordRevision"`)).toEqual([]);
    expect(await db.query(`SELECT 1 FROM "OutboxEvent"`)).toEqual([]);
    expect((await db.query<{ e: string }>(`SELECT tgenabled AS e FROM pg_trigger WHERE tgname = 'Measurement_revision_capture'`))[0].e).toBe('O');
    expect(await indexes()).toEqual(['Measurement_userId_listOrder_idx', 'Measurement_userId_type_listOrder_idx']);
  });

  it('requires a pair to agree in every date column and a time to be stated and consistent', async () => {
    await db.exec(`ALTER TABLE "Measurement" DISABLE TRIGGER "Measurement_revision_capture"`);
    const asDay = (id: string, on: string) => `UPDATE "Measurement" SET "measuredAt" = NULL, "measuredPrecision" = 'DAY', "measuredOn" = '${on}', "measuredTimeZoneSource" = NULL WHERE "id" = '${id}'`;
    // one reading of a pair alone, or two different days, is refused when the transaction commits
    await expectDbError(db.exec(asDay('s', '2021-01-01')), /Blood-pressure pair/);
    await expectDbError(db.exec(`BEGIN; ${asDay('s', '2021-01-01')}; ${asDay('d', '2021-01-02')}; COMMIT;`), /Blood-pressure pair/);
    await db.exec('ROLLBACK');
    await db.exec(`BEGIN; ${asDay('s', '2021-01-01')}; ${asDay('d', '2021-01-01')}; COMMIT;`);
    await expectDbError(db.exec(`UPDATE "Measurement" SET "measuredAt" = NULL WHERE "id" = 'a'`), /measured_required/);
    await expectDbError(db.exec(`UPDATE "Measurement" SET "measuredPrecision" = 'MONTH' WHERE "id" = 'a'`), /measured_date/);
    await db.exec(`BEGIN;
      UPDATE "Measurement" SET "measuredAt" = '2021-01-01 08:00:00' WHERE "pairingId" = 'bp1'; COMMIT;
      ALTER TABLE "Measurement" ENABLE TRIGGER "Measurement_revision_capture";`);
    expect(await db.query(instants)).toEqual(before);
  });

  it('rolls back to NOT NULL and the earlier pair rule while unused, refuses once a partial time exists, and re-applies', async () => {
    // separate statements: a table with pending (deferred) pair checks cannot be altered in the same transaction
    await db.exec(`ALTER TABLE "Measurement" DISABLE TRIGGER "Measurement_revision_capture"`);
    await db.exec(`UPDATE "Measurement" SET "measuredAt" = NULL, "measuredPrecision" = 'UNKNOWN', "measuredTimeZoneSource" = NULL WHERE "id" = 'a'`);
    await expectDbError(rollbackThrough(db, MIGRATION), /Rollback refused/);
    expect(await columnExists('measuredPrecision')).toBe(true);
    await db.exec(`UPDATE "Measurement" SET "measuredAt" = '2019-05-04 22:30:00.123', "measuredPrecision" = 'DATETIME', "measuredTimeZoneSource" = 'NOT_CAPTURED' WHERE "id" = 'a'`);
    await db.exec(`ALTER TABLE "Measurement" ENABLE TRIGGER "Measurement_revision_capture"`);
    expect(await pairRule()).toContain('measuredPrecision');

    await rollbackThrough(db, MIGRATION);
    expect(await columnExists('measuredOn')).toBe(false);
    expect(await nullable()).toBe('NO');
    expect(await pairRule()).not.toContain('measuredPrecision');
    expect(await indexes()).toEqual([]);
    expect(await db.query(instants)).toEqual(before);

    const again = migrateDeploy(db.url);
    expect(again.ok, again.output).toBe(true);
    expect(await nullable()).toBe('YES');
    expect(await pairRule()).toContain('measuredPrecision');
  }, 240_000);
});
