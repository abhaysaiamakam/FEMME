import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createScratchDatabase, migrateDeploy, rollbackThrough, type ScratchDatabase } from './helpers/scratch-database.js';

const MIGRATION = '20261208120000_baseline_revision_stale';

/**
 * TD-98: the first correction of a record from before revision history must mark findings that used it, like any other
 * correction; findings already left current that way are marked by the migration. Synthetic data, scratch database.
 */
describe('Baseline revision staleness migration (e2e, TD-98)', () => {
  let db: ScratchDatabase;
  const period = (id: string, user: string, legacy = true) =>
    db.exec(`INSERT INTO "CycleRecord" ("id","userId","periodStart","source","verification","inputChannel","updatedAt","revisionBaselineLegacy")
      VALUES ('${id}','${user}','2026-03-01','USER_ENTERED','UNVERIFIED','FORM',NOW(),${legacy})`);
  const correct = (id: string, user: string, start: string) =>
    db.exec(`BEGIN; SELECT set_config('femme.revision_context', '{"actorKind":"PATIENT","actorId":"${user}","workflow":"PATIENT_API","reasonCode":"USER_CORRECTION"}', true);
      UPDATE "CycleRecord" SET "periodStart"='${start}' WHERE "id"='${id}'; COMMIT;`);
  /** A finding that read all her periods, or one of them. */
  const finding = (id: string, user: string, record: string | null = null) =>
    db.exec(`BEGIN;
      INSERT INTO "Finding" ("id","userId","analysisKey","analysisVersion","findingType","subjectKey","contentClass","outcome","insufficientReasons","result","dataQuality","missingInformation","limitations","uncertainty","inputHash","declaredInputs","declaredPins","consentPurpose")
        VALUES ('${id}','${user}','synthetic',1,'t','${id}','ANALYTICAL_OBSERVATION','RESULT','{}','{}','{}','{}','{x}','{}',repeat('a',64),1,0,'CYCLE_PREDICTION');
      INSERT INTO "FindingInput" ("id","findingId","userId","recordTable","recordId","wholeTable","recordRevision","observedFingerprint")
        SELECT 'i-${id}','${id}','${user}','CycleRecord',${record ? `'${record}'` : 'NULL'},${record === null},
               ${record ? `(SELECT "revision" FROM "CycleRecord" WHERE "id"='${record}')` : 'NULL'},
               ${record ? 'NULL' : `"femme_finding_table_fingerprint"('${user}','CycleRecord')`};
      COMMIT;`);
  const status = async (id: string) => (await db.query<{ status: string }>(`SELECT "status"::text AS status FROM "Finding" WHERE "id"='${id}'`))[0].status;
  const staleEvents = async () => (await db.query<{ key: string }>(`SELECT "dedupeKey" AS key FROM "OutboxEvent" WHERE "type"='finding.stale' ORDER BY 1`)).map((row) => row.key);
  const revisions = () => db.query(`SELECT to_jsonb(r) AS "row" FROM "RecordRevision" r ORDER BY "id"`);

  beforeAll(async () => {
    db = await createScratchDatabase('femme_td98_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollbackThrough(db, MIGRATION);
    for (const user of ['u1', 'u2', 'u3']) {
      await db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('${user}','${user}@legacy.test','x','ACTIVE',NOW())`);
    }
  }, 240_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('before the fix a first correction of an old record leaves findings current (the fault)', async () => {
    await period('old', 'u1');
    await period('other', 'u2');
    await period('untouched', 'u1');
    await finding('all-periods', 'u1');
    await finding('one-record', 'u1', 'old');
    await finding('unaffected', 'u2');
    // the same person and table, but about a record that was never corrected
    await finding('other-record', 'u1', 'untouched');
    await correct('old', 'u1', '2026-02-01');
    expect(await status('all-periods')).toBe('CURRENT');
    expect(await status('one-record')).toBe('CURRENT');
    // calculated well after a correction, so it read the corrected value. The database sets the time of a finding, so
    // the correction is moved into the past instead.
    await period('long-ago', 'u3');
    await correct('long-ago', 'u3', '2026-02-02');
    await db.exec(`ALTER TABLE "RecordRevision" DISABLE TRIGGER USER;
      UPDATE "RecordRevision" SET "createdAt" = "createdAt" - interval '3 days' WHERE "recordId" = 'long-ago';
      ALTER TABLE "RecordRevision" ENABLE TRIGGER USER;`);
    await finding('later', 'u3');
  });

  it('the migration marks what was left current, once, and changes no record or revision', async () => {
    const before = await revisions();
    const applied = migrateDeploy(db.url);
    expect(applied.ok, applied.output).toBe(true);
    expect(await status('all-periods')).toBe('STALE');
    expect(await status('one-record')).toBe('STALE');
    expect(await status('unaffected')).toBe('CURRENT');
    expect(await status('other-record')).toBe('CURRENT');
    expect(await status('later')).toBe('CURRENT');
    expect(await staleEvents()).toEqual(['all-periods', 'one-record']);
    expect(await revisions()).toEqual(before);
  }, 240_000);

  it('now a first correction of an old record marks findings, and so does a later one', async () => {
    await period('old2', 'u2');
    await finding('fresh', 'u2', 'old2');
    await correct('old2', 'u2', '2026-01-01');
    expect((await db.query(`SELECT 1 FROM "RecordRevision" WHERE "recordId"='old2' AND "snapshotKind"='MIGRATION_BASELINE'`))).toHaveLength(1);
    expect(await status('fresh')).toBe('STALE');
    await finding('again', 'u2', 'old2');
    await correct('old2', 'u2', '2026-01-02');
    expect(await status('again')).toBe('STALE');
  });

  it('rolls back and applies again', async () => {
    await rollbackThrough(db, MIGRATION);
    await period('old3', 'u2');
    await finding('rolled-back', 'u2', 'old3');
    await correct('old3', 'u2', '2025-12-01');
    expect(await status('rolled-back')).toBe('CURRENT');
    expect(migrateDeploy(db.url).ok).toBe(true);
    expect(await status('rolled-back')).toBe('STALE');
  }, 240_000);
});
