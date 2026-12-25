import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough, type ScratchDatabase } from './helpers/scratch-database.js';

const MIGRATION = '20261208100000_duplicate_decisions';

/** M2.4 stage B migration on a scratch database: one new table, a log held by the database, guarded rollback. */
describe('Duplicate decisions migration (e2e)', () => {
  let db: ScratchDatabase;
  const exists = async () => (await db.query(`SELECT 1 FROM information_schema.tables WHERE table_name = 'DuplicateDecision'`)).length === 1;
  const insert = (id: string, over: Partial<Record<'first' | 'second' | 'choice' | 'actor', string>> = {}) =>
    db.exec(`INSERT INTO "DuplicateDecision" ("id","userId","actorId","recordType","firstId","secondId","choice","firstVersion","secondVersion")
      VALUES ('${id}','u1','${over.actor ?? 'u1'}','PERIOD','${over.first ?? 'a'}','${over.second ?? 'b'}','${over.choice ?? 'KEEP_BOTH'}',1,1)`);

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m24b_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollbackThrough(db, MIGRATION);
    expect(await exists()).toBe(false);
    await db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u1','u1@legacy.test','x','ACTIVE',NOW())`);
    const applied = migrateDeploy(db.url);
    expect(applied.ok, applied.output).toBe(true);
  }, 240_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('holds the log rules in the database itself', async () => {
    await insert('d1');
    await expectDbError(insert('d2'), /DuplicateDecision_one_standing|duplicate key/);
    await expectDbError(insert('d3', { first: 'b', second: 'a' }), /pair_ordered/);
    await expectDbError(insert('d4', { first: 'a', second: 'a' }), /pair_ordered/);
    await expectDbError(insert('d5', { second: 'c', choice: 'SAME_THING' }), /choice_available/);
    await expectDbError(insert('d6', { second: 'c', actor: '' }), /DuplicateDecision_actor/);
    await expectDbError(db.exec(`UPDATE "DuplicateDecision" SET "secondId"='z' WHERE "id"='d1'`), /only be undone/);
    await expectDbError(db.exec(`UPDATE "DuplicateDecision" SET "undoneAt"=NOW(), "undoneById"='u1', "actorId"='x' WHERE "id"='d1'`), /only be undone/);
    await expectDbError(db.exec(`UPDATE "DuplicateDecision" SET "undoneAt"=NOW() WHERE "id"='d1'`), /undo_complete/);
    await expectDbError(db.exec(`DELETE FROM "DuplicateDecision" WHERE "id"='d1'`), /never deleted/);
    await db.exec(`UPDATE "DuplicateDecision" SET "undoneAt"=NOW(), "undoneById"='u1' WHERE "id"='d1'`);
    await expectDbError(db.exec(`UPDATE "DuplicateDecision" SET "undoneAt"=NOW() WHERE "id"='d1'`), /only be undone/);
    await expectDbError(db.exec(`UPDATE "DuplicateDecision" SET "undoneAt"=NULL, "undoneById"=NULL WHERE "id"='d1'`), /only be undone/);
    await insert('d7');
  });

  it('refuses rollback while a decision exists; removing her account removes them; then rolls back and applies again', async () => {
    await expectDbError(rollbackThrough(db, MIGRATION), /Rollback refused/);
    await db.exec(`DELETE FROM "User" WHERE "id"='u1'`);
    expect(await db.query(`SELECT 1 FROM "DuplicateDecision"`)).toHaveLength(0);
    await rollbackThrough(db, MIGRATION);
    expect(await exists()).toBe(false);
    expect(migrateDeploy(db.url).ok).toBe(true);
    expect(await exists()).toBe(true);
  }, 240_000);
});
