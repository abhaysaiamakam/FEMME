import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import {
  createScratchDatabase,
  migrateDeploy,
  migrateResolveRolledBack,
  rollbackThrough,
  type ScratchDatabase,
} from './helpers/scratch-database.js';

const MIGRATION = '20261206100000_onboarding';
const TABLES = ['JourneySelection', 'ModuleSelection', 'OnboardingState', 'OnboardingStepControl'];

/**
 * M1.6 migration through the real `prisma migrate deploy` on a scratch
 * database (plan §7): additive; a failed deploy applies nothing and recovers;
 * the rollback drops the tables while unused and refuses, changing nothing,
 * once any onboarding choice exists.
 */
describe('Onboarding migration (e2e)', () => {
  let db: ScratchDatabase;
  const present = async () =>
    (await db.query<{ t: string }>(`SELECT table_name AS t FROM information_schema.tables WHERE table_name = ANY($1) ORDER BY 1`, [TABLES])).map((row) => row.t);
  const rollback = async () => rollbackThrough(db, MIGRATION);

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m16_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollback();
    expect(await present()).toEqual([]);
    await db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@onboarding.test','x','ACTIVE',NOW());`);
  }, 180_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('a failed deploy applies nothing and recovers with migrate resolve', async () => {
    await db.exec(`CREATE TYPE "ModuleSelectionState" AS ENUM ('X');`);
    expect(migrateDeploy(db.url).ok).toBe(false);
    expect(await present()).toEqual([]);

    await db.exec(`DROP TYPE "ModuleSelectionState";`);
    migrateResolveRolledBack(db.url, MIGRATION);
    const recovered = migrateDeploy(db.url);
    expect(recovered.ok, recovered.output).toBe(true);
    expect(await present()).toEqual(TABLES);
  }, 180_000);

  it('enforces one active selection per journey and the key formats', async () => {
    await db.exec(`INSERT INTO "JourneySelection" ("id","userId","journeyKey","state","catalogueVersion") VALUES ('j1','u1','cycle-tracking','ENABLED','v1');`);
    await expectDbError(
      db.exec(`INSERT INTO "JourneySelection" ("id","userId","journeyKey","state","catalogueVersion") VALUES ('j2','u1','cycle-tracking','INTERESTED','v1');`),
      /JourneySelection_one_active_per_journey/,
    );
    await db.exec(`UPDATE "JourneySelection" SET "withdrawnAt" = NOW() WHERE "id" = 'j1';`);
    await db.exec(`INSERT INTO "JourneySelection" ("id","userId","journeyKey","state","catalogueVersion") VALUES ('j2','u1','cycle-tracking','INTERESTED','v1');`);
    await expectDbError(
      db.exec(`INSERT INTO "ModuleSelection" ("id","userId","moduleKey","state") VALUES ('m1','u1','Not A Key','ENABLED');`),
      /ModuleSelection_key_format/,
    );
    await expectDbError(
      db.exec(`INSERT INTO "OnboardingStepControl" ("id","userId","stepKey","control","until","updatedAt") VALUES ('s1','u1','cycle-tracking.period','SKIPPED',NOW(),NOW());`),
      /OnboardingStepControl_until_only_when_postponed/,
    );
  });

  it('the rollback refuses, changing nothing, while any onboarding choice exists', async () => {
    await expectDbError(rollback(), /Rollback refused: onboarding choices exist/);
    expect(await present()).toEqual(TABLES);
    expect(await db.query(`SELECT "id" FROM "JourneySelection" ORDER BY 1`)).toEqual([{ id: 'j1' }, { id: 'j2' }]);
  });

  it('rolls back cleanly once unused and re-applies', async () => {
    await db.exec(`DELETE FROM "JourneySelection";`);
    await rollback();
    expect(await present()).toEqual([]);
    expect((await db.query(`SELECT 1 FROM pg_type WHERE typname IN ('OnboardingStatus','JourneySelectionState','ModuleSelectionState','OnboardingStepControlKind')`)).length).toBe(0);

    expect(migrateDeploy(db.url).ok).toBe(true);
    expect(await present()).toEqual(TABLES);
  }, 180_000);
});
