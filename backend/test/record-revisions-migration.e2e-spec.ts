import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createScratchDatabase,
  migrateDeploy,
  migrateResolveRolledBack,
  rollbackThrough,
  type ScratchDatabase,
} from './helpers/scratch-database.js';

const MIGRATION = '20261205160000_record_revisions';

/**
 * M2.2 migration on realistic pre-M2.2 rows, through the real
 * `prisma migrate deploy` (ADR-043/044, refinements C and E):
 * - existing records start at revision 1 as a flagged migration baseline;
 *   no history is invented;
 * - legacy blood-pressure rows are paired only on exact, unambiguous
 *   matches; every other systolic/diastolic row is kept unchanged and flagged
 *   for review; nothing is merged or deleted;
 * - the failure path is atomic and recoverable; rollback restores the
 *   previous schema and refuses once revisions exist.
 */
describe('Record revisions migration (e2e)', () => {
  let db: ScratchDatabase;

  const T = (minute: number) => `2026-06-01 08:${String(minute).padStart(2, '0')}:00`;
  const context = (actorId: string) =>
    `SELECT set_config('femme.revision_context', '${JSON.stringify({ actorKind: 'PATIENT', actorId, workflow: 'PATIENT_API', reasonCode: 'USER_EDIT', note: null })}', true);`;

  const columnExists = async (table: string, column: string) =>
    (await db.query(`SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = $2`, [table, column])).length > 0;

  const rollback = async () => rollbackThrough(db, MIGRATION);

  type Row = { id: string; pairingId: string | null; review: boolean; value: string; unit: string; revision: number; legacy: boolean };
  const measurements = async () =>
    Object.fromEntries(
      (
        await db.query<Row>(
          `SELECT "id", "pairingId", "pairingReviewRequired" AS review, "value"::text AS value, "unit", "revision", "revisionBaselineLegacy" AS legacy FROM "Measurement"`,
        )
      ).map((row) => [row.id, row]),
    );

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m22_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollback();
    expect(await columnExists('Measurement', 'pairingId')).toBe(false);

    const bp = (id: string, user: string, type: 'SYS' | 'DIA', value: number, unit: string, minute: number, channel = 'FORM') =>
      `INSERT INTO "Measurement" ("id","userId","type","value","unit","measuredAt","source","verification","inputChannel","createdAt")
       VALUES ('${id}','${user}','BLOOD_PRESSURE_${type === 'SYS' ? 'SYSTOLIC' : 'DIASTOLIC'}',${value},'${unit}','${T(minute)}','USER_ENTERED','UNVERIFIED','${channel}','2026-06-01 09:00:00');`;

    // Pre-M2.2 rows, written as the old schema allowed (standalone components).
    await db.exec(`
      INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@legacy.test','x','ACTIVE',NOW()), ('u2','u2@legacy.test','x','ACTIVE',NOW());
      INSERT INTO "HealthEvent" ("id","userId","type","title","occurredAt","updatedAt","source","verification","inputChannel")
        VALUES ('he1','u1','OTHER','Legacy event',NOW(),NOW(),'USER_ENTERED','UNVERIFIED','FORM');
      INSERT INTO "Measurement" ("id","userId","type","value","unit","measuredAt","source","verification","inputChannel","createdAt")
        VALUES ('w1','u1','WEIGHT',60.5,'kg','${T(0)}','USER_ENTERED','UNVERIFIED','FORM','2026-06-01 09:00:00');
      ${bp('pair-s', 'u1', 'SYS', 120, 'mmHg', 1)}
      ${bp('pair-d', 'u1', 'DIA', 80, ' MMHG ', 1)}
      ${bp('other-user-d', 'u2', 'DIA', 85, 'mmHg', 1)}
      ${bp('dup-s1', 'u1', 'SYS', 130, 'mmHg', 2)}
      ${bp('dup-s2', 'u1', 'SYS', 131, 'mmHg', 2)}
      ${bp('dup-d', 'u1', 'DIA', 85, 'mmHg', 2)}
      ${bp('prov-s', 'u1', 'SYS', 118, 'mmHg', 3)}
      ${bp('prov-d', 'u1', 'DIA', 76, 'mmHg', 3, 'QUICK_LOG')}
      ${bp('unit-s', 'u1', 'SYS', 16, 'kPa', 4)}
      ${bp('unit-d', 'u1', 'DIA', 80, 'mmHg', 4)}
      ${bp('lone-s', 'u1', 'SYS', 125, 'mmHg', 5)}
    `);
  }, 180_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('a failed deploy applies nothing and recovers with migrate resolve', async () => {
    await db.exec(`CREATE FUNCTION "femme_record_revision_capture"() RETURNS trigger AS $$ BEGIN RETURN NEW; END $$ LANGUAGE plpgsql;`);

    const failed = migrateDeploy(db.url);
    expect(failed.ok).toBe(false);
    expect(await columnExists('Measurement', 'pairingId')).toBe(false);
    expect(await columnExists('HealthEvent', 'revision')).toBe(false);
    expect((await db.query(`SELECT 1 FROM pg_tables WHERE tablename = 'RecordRevision'`)).length).toBe(0);

    await db.exec(`DROP FUNCTION "femme_record_revision_capture"();`);
    migrateResolveRolledBack(db.url, MIGRATION);
    const recovered = migrateDeploy(db.url);
    expect(recovered.ok, recovered.output).toBe(true);
  }, 180_000);

  it('pairs only exact unambiguous legacy readings and flags the rest without changing or losing any row', async () => {
    const rows = await measurements();
    expect(Object.keys(rows).sort()).toEqual(
      ['w1', 'pair-s', 'pair-d', 'other-user-d', 'dup-s1', 'dup-s2', 'dup-d', 'prov-s', 'prov-d', 'unit-s', 'unit-d', 'lone-s'].sort(),
    );

    // The exact match: same user and time, one of each, same provenance, mmHg.
    expect(rows['pair-s'].pairingId).toMatch(/^bp_[0-9a-f]{32}$/);
    expect(rows['pair-d'].pairingId).toBe(rows['pair-s'].pairingId);
    expect([rows['pair-s'].review, rows['pair-d'].review]).toEqual([false, false]);

    // Ambiguous, mismatched or incomplete: kept as they were and flagged.
    for (const id of ['other-user-d', 'dup-s1', 'dup-s2', 'dup-d', 'prov-s', 'prov-d', 'unit-s', 'unit-d', 'lone-s']) {
      expect(rows[id], id).toMatchObject({ pairingId: null, review: true });
    }

    // Values and units untouched (lossless); unrelated rows untouched.
    expect([rows['pair-d'].value, rows['pair-d'].unit]).toEqual(['80.0000', ' MMHG ']);
    expect([rows['unit-s'].value, rows['unit-s'].unit]).toEqual(['16.0000', 'kPa']);
    expect(rows.w1).toMatchObject({ pairingId: null, review: false });
  });

  it('starts every existing record at a flagged baseline without inventing history', async () => {
    const rows = await measurements();
    for (const row of Object.values(rows)) {
      expect(row, row.id).toMatchObject({ revision: 1, legacy: true });
    }

    const [event] = await db.query<{ revision: number; legacy: boolean; corrected: Date | null }>(
      `SELECT "revision", "revisionBaselineLegacy" AS legacy, "lastCorrectedAt" AS corrected FROM "HealthEvent" WHERE "id" = 'he1'`,
    );
    expect(event).toEqual({ revision: 1, legacy: true, corrected: null });

    const [{ count }] = await db.query<{ count: string }>(`SELECT count(*)::text AS count FROM "RecordRevision"`);
    expect(count).toBe('0');

    const [{ mismatched }] = await db.query<{ mismatched: string }>(
      `SELECT count(*)::text AS mismatched FROM "Measurement" WHERE "updatedAt" IS DISTINCT FROM "createdAt"`,
    );
    expect(mismatched).toBe('0');

    // New records are not legacy.
    await db.exec(`
      INSERT INTO "HealthEvent" ("id","userId","type","title","occurredAt","updatedAt","source","verification","inputChannel")
      VALUES ('he-new','u1','OTHER','New event',NOW(),NOW(),'USER_ENTERED','UNVERIFIED','FORM');
    `);
    const [fresh] = await db.query<{ legacy: boolean }>(`SELECT "revisionBaselineLegacy" AS legacy FROM "HealthEvent" WHERE "id" = 'he-new'`);
    expect(fresh.legacy).toBe(false);
    await db.exec(`DELETE FROM "HealthEvent" WHERE "id" = 'he-new'`);
  });

  it('rolls back cleanly while no revision exists, and re-applies identically', async () => {
    const before = await measurements();

    await rollback();
    expect(await columnExists('Measurement', 'pairingId')).toBe(false);
    expect(await columnExists('HealthEvent', 'revision')).toBe(false);
    // Standalone components are writable again under the previous schema.
    await db.exec(`INSERT INTO "Measurement" ("id","userId","type","value","unit","measuredAt","source","verification","inputChannel")
      VALUES ('tmp-s','u1','BLOOD_PRESSURE_SYSTOLIC',100,'mmHg','${T(9)}','USER_ENTERED','UNVERIFIED','FORM'); DELETE FROM "Measurement" WHERE "id" = 'tmp-s';`);

    expect(migrateDeploy(db.url).ok).toBe(true);
    const after = await measurements();
    expect(after).toEqual(before);
  }, 180_000);

  it('records the first edit of a legacy record as its migration baseline', async () => {
    await db.exec(`${context('u1')} UPDATE "HealthEvent" SET "title" = 'Renamed' WHERE "id" = 'he1';`);
    await db.exec(`${context('u1')} UPDATE "HealthEvent" SET "title" = 'Renamed again' WHERE "id" = 'he1';`);

    const revisions = await db.query<{ revision: number; kind: string; title: string }>(
      `SELECT "revision", "snapshotKind"::text AS kind, "snapshot"->>'title' AS title FROM "RecordRevision" WHERE "recordId" = 'he1' ORDER BY "revision"`,
    );
    expect(revisions).toEqual([
      { revision: 1, kind: 'MIGRATION_BASELINE', title: 'Legacy event' },
      { revision: 2, kind: 'PRIOR_STATE', title: 'Renamed' },
    ]);
  });

  it('keeps flagged legacy rows correctable but never re-typed, re-paired or silently unflagged', async () => {
    await db.exec(`${context('u1')} UPDATE "Measurement" SET "value" = 126 WHERE "id" = 'lone-s';`);
    const [corrected] = await db.query<{ value: string; review: boolean }>(
      `SELECT "value"::text AS value, "pairingReviewRequired" AS review FROM "Measurement" WHERE "id" = 'lone-s'`,
    );
    expect(corrected).toEqual({ value: '126.0000', review: true });

    await expect(db.exec(`${context('u1')} UPDATE "Measurement" SET "type" = 'HEART_RATE' WHERE "id" = 'lone-s';`)).rejects.toThrow();
    await expect(db.exec(`${context('u1')} UPDATE "Measurement" SET "pairingReviewRequired" = false WHERE "id" = 'lone-s';`)).rejects.toThrow(
      /cannot be changed by an update/,
    );
    await expect(db.exec(`${context('u1')} UPDATE "Measurement" SET "pairingId" = 'bp_forged' WHERE "id" = 'dup-s1';`)).rejects.toThrow(
      /pairing cannot be changed/,
    );
    await expect(db.exec(`${context('u1')} UPDATE "Measurement" SET "type" = 'BLOOD_PRESSURE_SYSTOLIC', "unit" = 'mmHg' WHERE "id" = 'w1';`)).rejects.toThrow(
      /systolic\/diastolic pair/,
    );
  });

  it('keeps a legacy pair whole: one component cannot be deleted or moved alone', async () => {
    await expect(db.exec(`DELETE FROM "Measurement" WHERE "id" = 'pair-d';`)).rejects.toThrow(/must hold one systolic and one diastolic/);
    await expect(db.exec(`${context('u1')} UPDATE "Measurement" SET "measuredAt" = '${T(30)}' WHERE "id" = 'pair-s';`)).rejects.toThrow(
      /same owner, time, unit and provenance/,
    );
    await db.exec(`${context('u1')} UPDATE "Measurement" SET "measuredAt" = '${T(30)}' WHERE "pairingId" = (SELECT "pairingId" FROM "Measurement" WHERE "id" = 'pair-s');`);

    const rows = await measurements();
    expect([rows['pair-s'].revision, rows['pair-d'].revision]).toEqual([2, 2]);
  });

  it('refuses to roll back once a revision exists', async () => {
    await expect(rollback()).rejects.toThrow(/Rollback refused: record revisions exist/);
    expect(await columnExists('Measurement', 'pairingId')).toBe(true);
    expect(await columnExists('HealthEvent', 'revision')).toBe(true);
  });
});
