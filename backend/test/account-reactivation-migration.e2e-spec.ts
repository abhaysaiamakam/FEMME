import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough, type ScratchDatabase } from './helpers/scratch-database.js';

const MIGRATION = '20261208140000_account_reactivation';

/** M2.7 stage C migration: one table; no rollback while an account depends on it. */
describe('Account reactivation migration (e2e)', () => {
  let db: ScratchDatabase;
  const exists = async () => (await db.query(`SELECT 1 FROM information_schema.tables WHERE table_name = 'AccountReactivationToken'`)).length === 1;

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m27c_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@legacy.test','x','DEACTIVATED',NOW())`);
  }, 240_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('refuses rollback while an account is deactivated, then rolls back and applies again; tokens go with the account', async () => {
    await db.exec(`INSERT INTO "AccountReactivationToken" ("id","userId","tokenHash","expiresAt") VALUES ('t1','u1','h1',NOW())`);
    await expectDbError(db.exec(`INSERT INTO "AccountReactivationToken" ("id","userId","tokenHash","expiresAt") VALUES ('t2','u1','h1',NOW())`), /tokenHash/);
    await expectDbError(rollbackThrough(db, MIGRATION), /deactivated accounts exist/);
    await db.exec(`DELETE FROM "User" WHERE "id"='u1'`);
    expect(await db.query(`SELECT 1 FROM "AccountReactivationToken"`)).toHaveLength(0);
    await rollbackThrough(db, MIGRATION);
    expect(await exists()).toBe(false);
    expect(migrateDeploy(db.url).ok).toBe(true);
    expect(await exists()).toBe(true);
  }, 240_000);
});
