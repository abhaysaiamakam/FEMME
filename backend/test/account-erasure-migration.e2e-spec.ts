import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough, type ScratchDatabase } from './helpers/scratch-database.js';

const MIGRATION = '20261208150000_account_erasure';
const HASH = 'a'.repeat(64);

/** M2.7 stage D migration: the audit allowance removes one account's traces and can do nothing else. */
describe('Account erasure migration (e2e)', () => {
  let db: ScratchDatabase;
  const event = (id: string) =>
    db.exec(`INSERT INTO "AuditEvent" ("id","actorId","subjectId","action","resourceType","resourceId","ipAddress","userAgent","metadata")
      VALUES ('${id}','u1','u1','READ','SYNTHETIC','u1','1.2.3.4','agent','{"who":"u1","other":"u2"}')`);
  const erasing = (user: string, sql: string) => db.exec(`BEGIN; SELECT set_config('femme.account_erasure', '${user}', true); ${sql}; COMMIT;`);
  const row = async (id: string) => (await db.query(`SELECT "actorId","subjectId","resourceId","ipAddress","metadata" FROM "AuditEvent" WHERE "id"='${id}'`))[0];

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m27d_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    for (const id of ['u1', 'u2']) await db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('${id}','${id}@legacy.test','x','ACTIVE',NOW())`);
    await event('a1');
  }, 240_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('without the erasure setting, nothing changes; with it, only the named account is removed', async () => {
    await expectDbError(db.exec(`UPDATE "AuditEvent" SET "subjectId"=NULL WHERE "id"='a1'`), /append-only/);
    // another account's erasure cannot touch these
    for (const change of ['"subjectId"=NULL', '"resourceId"=NULL', '"ipAddress"=NULL', `"metadata"='{}'`]) {
      await expectDbError(erasing('u2', `UPDATE "AuditEvent" SET ${change} WHERE "id"='a1'`), /append-only/);
      await db.exec('ROLLBACK').catch(() => undefined);
    }
    // even her own erasure cannot rewrite, point elsewhere or change other facts
    for (const change of [`"subjectId"='u2'`, `"actorId"='u2'`, `"resourceId"='x'`, `"ipAddress"='9.9.9.9'`, `"action"='DELETE'`, `"resourceType"='X'`, `"metadata"='{"who":"u2","other":"u2"}'`, `"metadata"='{}'`, `"occurredAt"=NOW()`]) {
      await expectDbError(erasing('u1', `UPDATE "AuditEvent" SET ${change} WHERE "id"='a1'`), /append-only/);
      await db.exec('ROLLBACK').catch(() => undefined);
    }
    await expectDbError(erasing('u1', `DELETE FROM "AuditEvent" WHERE "id"='a1'`), /append-only/);
    await db.exec('ROLLBACK').catch(() => undefined);
    await erasing('u1', `UPDATE "AuditEvent" SET "actorId"=NULL, "subjectId"=NULL, "resourceId"=NULL, "ipAddress"=NULL, "userAgent"=NULL, "metadata"=replace("metadata"::text,'u1','erased')::jsonb WHERE "id"='a1'`);
    expect(await row('a1')).toEqual({ actorId: null, subjectId: null, resourceId: null, ipAddress: null, metadata: { who: 'erased', other: 'u2' } });
  });

  it('a completed erasure keeps no identifier; rollback waits for unfinished ones', async () => {
    await db.exec(`INSERT INTO "DeletionRequest" ("id","userId","subjectHash","requestedById","kind","status","effectiveAt","updatedAt") VALUES ('d1','u2','${HASH}','u2','DELETION','SCHEDULED',NOW(),NOW())`);
    for (const left of [`"noticeEmail"='x@y.z'`, `"erasedSubjectId"='u2'`]) {
      await expectDbError(db.exec(`UPDATE "DeletionRequest" SET "status"='COMPLETED', "completedAt"=NOW(), "userId"=NULL, "requestedById"=NULL, ${left} WHERE "id"='d1'`), /completed_is_clean/);
    }
    await expectDbError(rollbackThrough(db, MIGRATION), /unfinished erasures/);
    await db.exec('ROLLBACK').catch(() => undefined);
    await db.exec(`UPDATE "DeletionRequest" SET "status"='CANCELLED', "cancelledAt"=NOW() WHERE "id"='d1'`);
    await rollbackThrough(db, MIGRATION);
    await expectDbError(erasing('u2', `UPDATE "AuditEvent" SET "resourceType"='X' WHERE "id"='a1'`), /append-only/);
    expect(migrateDeploy(db.url).ok).toBe(true);
  }, 240_000);
});
