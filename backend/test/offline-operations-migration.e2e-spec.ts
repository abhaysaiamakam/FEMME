import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough, type ScratchDatabase } from './helpers/scratch-database.js';

const MIGRATION = '20261208210000_offline_operations';

/** M2.9 stage A on a scratch database: existing markers keep their meaning, and offline ones cannot be lost early. */
describe('offline operations migration (e2e, M2.9)', () => {
  let db: ScratchDatabase;
  const columns = async () => (await db.query(`SELECT 1 FROM information_schema.columns WHERE table_name='IdempotencyRecord' AND column_name IN ('offline','operation','resultRevision')`)).length;
  const marker = (id: string, extra = '', values = '', key = id) =>
    db.exec(`INSERT INTO "IdempotencyRecord" ("id","userId","routeTemplate","keyHash","requestHash","resourceType","resourceId","expiresAt"${extra}) VALUES ('${id}','u','POST /synthetic/${id}',repeat('${key.slice(-1)}',64),repeat('a',64),'CycleRecord','r',now() + interval '1 day'${values});`);

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m29_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollbackThrough(db, MIGRATION);
    expect(await columns()).toBe(0);
    await db.exec(`INSERT INTO "User" ("id","email","passwordHash","updatedAt") VALUES ('u','u@m29.test','x',now());`);
    await marker('old1');
    const again = migrateDeploy(db.url);
    expect(again.ok, again.output).toBe(true);
    expect(await columns()).toBe(3);
  }, 240_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('leaves existing markers as ordinary creates', async () => {
    expect(await db.query(`SELECT "offline","operation","resultRevision" FROM "IdempotencyRecord" WHERE "id"='old1'`)).toEqual([{ offline: false, operation: 'CREATE', resultRevision: null }]);
  });

  it('allows one offline operation id per person across routes, and only known operations', async () => {
    await marker('m2', ',"offline"', ',true', 'k2');
    await expectDbError(marker('m3', ',"offline"', ',true', 'k2'), /IdempotencyRecord_offline_operation/);
    // the same hash may exist as an ordinary key on another route
    await marker('m4', '', '', 'k2');
    await expectDbError(marker('m5', ',"operation"', ",'UPSERT'"), /IdempotencyRecord_operation_known/);
  });

  it('refuses to roll back while an offline operation is inside its window, and rolls back after', async () => {
    await expectDbError(rollbackThrough(db, MIGRATION), /Rollback refused: offline operations/);
    expect(await columns()).toBe(3);
    await db.exec(`UPDATE "IdempotencyRecord" SET "expiresAt" = now() - interval '1 minute' WHERE "offline";`);
    await rollbackThrough(db, MIGRATION);
    expect(await columns()).toBe(0);
    expect(await db.query(`SELECT "id" FROM "IdempotencyRecord" ORDER BY 1`)).toEqual([{ id: 'm4' }, { id: 'old1' }]);
    expect(migrateDeploy(db.url).ok).toBe(true);
  }, 180_000);
});
