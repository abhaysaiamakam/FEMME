import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough, type ScratchDatabase } from './helpers/scratch-database.js';

const MIGRATION = '20261214000000_migraine_episodes';

/** M10.3 stage A migration on a scratch database: two new tables, ownership held by the database, guarded rollback. */
describe('Migraine episodes migration (e2e)', () => {
  let db: ScratchDatabase;
  const provenance = `'USER_ENTERED','UNVERIFIED','FORM'`;
  const exists = async () => (await db.query(`SELECT 1 FROM information_schema.tables WHERE table_name IN ('MigraineEpisode','MigraineEpisodeMedicine')`)).length;
  const user = (id: string) => db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('${id}','${id}@legacy.test','x','ACTIVE',NOW())`);
  const headache = (id: string, userId: string) =>
    db.exec(`INSERT INTO "SymptomEntry" ("id","userId","name","updatedAt","source","verification","inputChannel","startedOn","startedPrecision") VALUES ('${id}','${userId}','Headache',NOW(),${provenance},'2026-03-01','DAY')`);
  const episode = (id: string, userId: string, symptom: string, over = '') =>
    db.exec(`INSERT INTO "MigraineEpisode" ("id","userId","symptomEntryId","listsVersion","updatedAt","source","verification","inputChannel"${over ? ',"triggerNote"' : ''}) VALUES ('${id}','${userId}','${symptom}',1,NOW(),${provenance}${over})`);

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m103_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollbackThrough(db, MIGRATION);
    expect(await exists()).toBe(0);
    await user('u1');
    await user('u2');
    await headache('s1', 'u1');
    await headache('s2', 'u1');
    const applied = migrateDeploy(db.url);
    expect(applied.ok, applied.output).toBe(true);
  }, 240_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('holds ownership and the record rules in the database itself', async () => {
    await episode('e1', 'u1', 's1');
    await expectDbError(episode('e2', 'u1', 's1'), /duplicate key/);
    // Another account cannot attach to her headache, whatever the application does.
    await expectDbError(episode('e3', 'u2', 's2'), /MigraineEpisode_symptomEntryId_userId_fkey/);
    await expectDbError(episode('e4', 'u1', 's2', `,''`), /MigraineEpisode_notes/);
    await expectDbError(db.exec(`UPDATE "MigraineEpisode" SET "nausea"=TRUE WHERE "id"='e1'`), /revision|context/i);
  });

  it('refuses rollback while an episode exists, then rolls back and applies again', async () => {
    await expectDbError(rollbackThrough(db, MIGRATION), /Rollback refused/);
    await db.exec(`DELETE FROM "SymptomEntry" WHERE "id"='s1'`);
    // Deleting the headache took its episode with it.
    expect(await db.query(`SELECT 1 FROM "MigraineEpisode"`)).toHaveLength(0);
    await rollbackThrough(db, MIGRATION);
    expect(await exists()).toBe(0);
    expect(migrateDeploy(db.url).ok).toBe(true);
    expect(await exists()).toBe(2);
  }, 240_000);
});
