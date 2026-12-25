import { createHash } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createScratchDatabase,
  migrateDeploy,
  migrateResolveRolledBack,
  rollbackThrough,
  type ScratchDatabase,
} from './helpers/scratch-database.js';

const MIGRATION = '20261205170000_profile_foundation';

/**
 * M1.5 stage A migration on realistic pre-M1.5 profiles, through the real
 * `prisma migrate deploy` (ADR-048, plan §6):
 * - every non-NULL legacy JSON value is copied with JSONB equality, its
 *   canonical hash and kind; SQL NULL creates no row; JSON null is kept;
 * - the source columns are frozen and kept; timezone and language are copied;
 * - the birth date is taken only from exact calendar dates, never guessed;
 * - failure is atomic and recoverable; rollback is lossless and refuses once
 *   the new model has been used.
 */
describe('Profile foundation migration (e2e)', () => {
  let db: ScratchDatabase;

  const tableExists = async (table: string) =>
    (await db.query(`SELECT 1 FROM pg_tables WHERE tablename = $1`, [table])).length > 0;
  const rollback = async () => rollbackThrough(db, MIGRATION);
  const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
  const context = (actorId: string) =>
    `SELECT set_config('femme.revision_context', '${JSON.stringify({ actorKind: 'PATIENT', actorId, workflow: 'PATIENT_API', reasonCode: 'USER_EDIT', note: null })}', true);`;

  type LegacyRow = { userId: string; sourceColumn: string; json: string; valueKind: string; contentSha256: string };
  const legacyRows = async () =>
    db.query<LegacyRow>(
      `SELECT "userId", "sourceColumn"::text AS "sourceColumn", "originalJson"::text AS json, "valueKind", "contentSha256"
       FROM "ProfileLegacyData" ORDER BY "userId", "sourceColumn"`,
    );

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m15a_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollback();
    expect(await tableExists('ProfileLegacyData')).toBe(false);

    // Pre-M1.5 profiles, written as the old schema allowed.
    await db.exec(`
      INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES
        ('u1','u1@legacy.test','x','ACTIVE',NOW()), ('u2','u2@legacy.test','x','ACTIVE',NOW()),
        ('u3','u3@legacy.test','x','ACTIVE',NOW()), ('u4','u4@legacy.test','x','ACTIVE',NOW());
      INSERT INTO "HealthProfile" ("id","userId","displayName","dateOfBirth","timezone","preferredLanguage","reproductiveHistory","familyHistory","profileMetadata","updatedAt") VALUES
        ('p1','u1','One','1990-05-14 00:00:00','Asia/Kolkata','en','{"menarche": 13, "notes": "naïve – unicode ✓"}','[]','null',NOW()),
        ('p2','u2','Two','1990-05-14 18:30:00','Asia/Calcutta','en','{}',NULL,'{"a": {"b": [1, 2.50, true, null]}, "big": 12345678901234567890.123}',NOW()),
        ('p3','u3','Three',NULL,'Not/AZone','xx',NULL,NULL,NULL,NOW()),
        ('p4','u4','Four','2999-01-01 00:00:00','UTC','en',NULL,'{"aunt": "x@example.test"}',NULL,NOW());
    `);
  }, 180_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('a failed deploy applies nothing and recovers with migrate resolve', async () => {
    await db.exec(`CREATE FUNCTION "femme_profile_legacy_guard"() RETURNS trigger AS $$ BEGIN RETURN NEW; END $$ LANGUAGE plpgsql;`);

    expect(migrateDeploy(db.url).ok).toBe(false);
    expect(await tableExists('ProfileLegacyData')).toBe(false);
    expect(await tableExists('UserPreferences')).toBe(false);
    expect((await db.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'HealthProfile' AND column_name = 'birthDate'`)).length).toBe(0);

    await db.exec(`DROP FUNCTION "femme_profile_legacy_guard"();`);
    migrateResolveRolledBack(db.url, MIGRATION);
    const recovered = migrateDeploy(db.url);
    expect(recovered.ok, recovered.output).toBe(true);
  }, 180_000);

  it('copies every non-NULL legacy JSON value by value, kind and canonical hash; SQL NULL creates no row', async () => {
    const rows = await legacyRows();
    expect(rows.map((row) => `${row.userId}:${row.sourceColumn}`)).toEqual([
      'u1:FAMILY_HISTORY',
      'u1:PROFILE_METADATA',
      'u1:REPRODUCTIVE_HISTORY',
      'u2:PROFILE_METADATA',
      'u2:REPRODUCTIVE_HISTORY',
      'u4:FAMILY_HISTORY',
    ]);

    // JSONB equality with the frozen source, for every row.
    const [{ mismatches }] = await db.query<{ mismatches: string }>(`
      SELECT count(*)::text AS mismatches FROM "ProfileLegacyData" l JOIN "HealthProfile" p ON p."userId" = l."userId"
      WHERE l."originalJson" IS DISTINCT FROM CASE l."sourceColumn"
        WHEN 'REPRODUCTIVE_HISTORY' THEN p."reproductiveHistory" WHEN 'FAMILY_HISTORY' THEN p."familyHistory" ELSE p."profileMetadata" END`);
    expect(mismatches).toBe('0');

    for (const row of rows) {
      expect(row.contentSha256, `${row.userId}:${row.sourceColumn}`).toBe(sha256(row.json));
    }

    const byKey = Object.fromEntries(rows.map((row) => [`${row.userId}:${row.sourceColumn}`, row]));
    expect(byKey['u1:PROFILE_METADATA']).toMatchObject({ json: 'null', valueKind: 'null' }); // JSON null kept
    expect(byKey['u1:FAMILY_HISTORY']).toMatchObject({ json: '[]', valueKind: 'array' });
    expect(byKey['u2:REPRODUCTIVE_HISTORY']).toMatchObject({ json: '{}', valueKind: 'object' });
    expect(JSON.parse(byKey['u1:REPRODUCTIVE_HISTORY'].json).notes).toBe('naïve – unicode ✓');
    expect(byKey['u2:PROFILE_METADATA'].json).toContain('2.50'); // numeric scale preserved
    expect(byKey['u2:PROFILE_METADATA'].json).toContain('12345678901234567890.123');

    const [{ reviewed }] = await db.query<{ reviewed: string }>(`SELECT count(*)::text AS reviewed FROM "ProfileLegacyData" WHERE "reviewState" <> 'UNREVIEWED'`);
    expect(reviewed).toBe('0');
  });

  it('copies timezone and language as stored, takes the birth date only from exact dates, and keeps legacy columns', async () => {
    const prefs = await db.query<{ userId: string; timeZone: string; language: string; version: number }>(
      `SELECT "userId", "timeZone", "language", "version" FROM "UserPreferences" ORDER BY "userId"`,
    );
    expect(prefs).toEqual([
      { userId: 'u1', timeZone: 'Asia/Kolkata', language: 'en', version: 1 },
      { userId: 'u2', timeZone: 'Asia/Calcutta', language: 'en', version: 1 },
      { userId: 'u3', timeZone: 'Not/AZone', language: 'xx', version: 1 }, // copied, not reinterpreted
      { userId: 'u4', timeZone: 'UTC', language: 'en', version: 1 },
    ]);

    const profiles = await db.query<{ id: string; birth: string | null; flag: boolean; dob: string | null; tz: string; channel: string; revision: number; legacy: boolean }>(
      `SELECT "id", "birthDate"::text AS birth, "birthDateReviewRequired" AS flag, "dateOfBirth"::text AS dob, "timezone" AS tz,
              "inputChannel"::text AS channel, "revision", "revisionBaselineLegacy" AS legacy
       FROM "HealthProfile" ORDER BY "id"`,
    );
    expect(profiles).toEqual([
      { id: 'p1', birth: '1990-05-14', flag: false, dob: '1990-05-14 00:00:00', tz: 'Asia/Kolkata', channel: 'UNRECORDED', revision: 1, legacy: true },
      { id: 'p2', birth: null, flag: true, dob: '1990-05-14 18:30:00', tz: 'Asia/Calcutta', channel: 'UNRECORDED', revision: 1, legacy: true },
      { id: 'p3', birth: null, flag: false, dob: null, tz: 'Not/AZone', channel: 'UNRECORDED', revision: 1, legacy: true },
      { id: 'p4', birth: null, flag: true, dob: '2999-01-01 00:00:00', tz: 'UTC', channel: 'UNRECORDED', revision: 1, legacy: true },
    ]);
  });

  it('rolls back losslessly while unused, and re-applies identically', async () => {
    const before = await legacyRows();

    await rollback();
    expect(await tableExists('ProfileLegacyData')).toBe(false);
    const [restored] = await db.query<{ tz: string; rh: string }>(`SELECT "timezone" AS tz, "reproductiveHistory"::text AS rh FROM "HealthProfile" WHERE "id" = 'p1'`);
    expect(restored).toEqual({ tz: 'Asia/Kolkata', rh: '{"notes": "naïve – unicode ✓", "menarche": 13}' });

    expect(migrateDeploy(db.url).ok).toBe(true);
    expect(await legacyRows()).toEqual(before);
  }, 180_000);

  it('keeps legacy columns frozen and out of revision history', async () => {
    await expect(db.exec(`${context('u1')} UPDATE "HealthProfile" SET "familyHistory" = '{"x":1}' WHERE "id" = 'p1';`)).rejects.toThrow(/frozen/);
    await expect(db.exec(`INSERT INTO "ProfileLegacyData" ("id","userId","sourceColumn","originalJson","valueKind","contentSha256","hashScheme") VALUES ('forged','u3','FAMILY_HISTORY','{}','object','${sha256('{}')}','sha256:pg-jsonb-text:v1');`)).rejects.toThrow(/written only by its migration/);

    await db.exec(`${context('u1')} UPDATE "HealthProfile" SET "displayName" = 'One edited' WHERE "id" = 'p1';`);
    const [revision] = await db.query<{ kind: string; snapshot: Record<string, unknown>; changed: string[] }>(
      `SELECT "snapshotKind"::text AS kind, "snapshot", "changedFields" AS changed FROM "RecordRevision" WHERE "recordId" = 'p1'`,
    );
    expect(revision.kind).toBe('MIGRATION_BASELINE');
    expect(revision.changed).toEqual(['displayName']);
    expect(revision.snapshot.displayName).toBe('One');
    for (const legacy of ['dateOfBirth', 'timezone', 'preferredLanguage', 'reproductiveHistory', 'familyHistory', 'profileMetadata']) {
      expect(revision.snapshot, legacy).not.toHaveProperty(legacy);
    }
  });

  it('refuses to roll back once the new model has been used', async () => {
    await expect(rollback()).rejects.toThrow(/Rollback refused: profile revisions exist/);
    expect(await tableExists('ProfileLegacyData')).toBe(true);
  });
});
