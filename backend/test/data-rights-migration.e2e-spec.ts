import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import { createScratchDatabase, migrateDeploy, readRollbackScript, rollbackThrough, type ScratchDatabase } from './helpers/scratch-database.js';

const MIGRATION = '20261208130000_data_rights_foundation';
const HASH = 'a'.repeat(64);

/** M2.7 stage A migration on a scratch database: additive, its rules held by the database, guarded rollback. */
describe('Data rights foundation migration (e2e)', () => {
  let db: ScratchDatabase;
  const user = (id: string) => db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('${id}','${id}@legacy.test','x','ACTIVE',NOW())`);
  const grant = (id: string, subject: string) =>
    db.exec(`INSERT INTO "StaffAccessGrant" ("id","kind","status","requestedById","subjectUserId","scopes","justification","durationMinutes","updatedAt")
      VALUES ('${id}','ORDINARY','PENDING_APPROVAL','s1','${subject}','{LAB_RESULTS}','Synthetic justification long enough for the rule',10,NOW())`);
  const one = async <T>(sql: string) => (await db.query<T>(sql))[0];
  let before: unknown;
  const legacy = () => db.query(`SELECT (SELECT jsonb_agg(to_jsonb(a) - 'subjectId' ORDER BY a."id") FROM "AuditEvent" a) AS audit,
    (SELECT jsonb_agg(to_jsonb(g) ORDER BY g."id") FROM "StaffAccessGrant" g) AS grants, (SELECT jsonb_agg(to_jsonb(u) ORDER BY u."id") FROM "User" u) AS users`);

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m27a_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollbackThrough(db, MIGRATION);
    for (const id of ['u1', 'u2', 'u3']) await user(id);
    await db.exec(`INSERT INTO "StaffAccount" ("id","email","displayName","passwordHash","status","updatedAt") VALUES ('s1','s1@staff.test','S','x','ACTIVE',NOW())`);
    await grant('g1', 'u1');
    await db.exec(`INSERT INTO "AuditEvent" ("id","actorId","action","resourceType") VALUES ('a-old','u2','READ','SYNTHETIC')`);
    before = await legacy();
    const applied = migrateDeploy(db.url);
    expect(applied.ok, applied.output).toBe(true);
  }, 240_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('changes no existing row; older audit events have no subject', async () => {
    expect(await legacy()).toEqual(before);
    expect(await one(`SELECT "subjectId" FROM "AuditEvent" WHERE "id"='a-old'`)).toEqual({ subjectId: null });
  });

  it('audit events stay append-only, their subject included', async () => {
    await db.exec(`INSERT INTO "AuditEvent" ("id","actorId","subjectId","action","resourceType") VALUES ('a1','u2','u3','READ','SYNTHETIC')`);
    await expectDbError(db.exec(`UPDATE "AuditEvent" SET "subjectId"='u1' WHERE "id"='a1'`), /append-only/);
    await expectDbError(db.exec(`UPDATE "AuditEvent" SET "subjectId"=NULL WHERE "id"='a1'`), /append-only/);
    await expectDbError(db.exec(`UPDATE "AuditEvent" SET "actorId"=NULL, "subjectId"=NULL WHERE "id"='a1'`), /append-only/);
    await expectDbError(db.exec(`DELETE FROM "AuditEvent" WHERE "id"='a1'`), /append-only/);
  });

  it('who made a consent decision is part of the evidence and never changes', async () => {
    await db.exec(`INSERT INTO "ConsentPolicy" ("id","type","purposeKey","version","title","summary","policyText","status","updatedAt") VALUES ('p1','AI_PROCESSING','SYNTHETIC','1','T','S','Text','DRAFT',NOW())`);
    await db.exec(`INSERT INTO "HealthConsent" ("id","userId","policyId","type","status","purposeKey","policyVersion","decidedById") VALUES ('c1','u3','p1','AI_PROCESSING','GRANTED','SYNTHETIC','1','u3')`);
    await expectDbError(db.exec(`UPDATE "HealthConsent" SET "decidedById"='u2' WHERE "id"='c1'`), /append-only/);
    await expectDbError(db.exec(`UPDATE "HealthConsent" SET "decidedById"=NULL WHERE "id"='c1'`), /append-only/);
    await db.exec(`UPDATE "HealthConsent" SET "expiresAt"=NOW() WHERE "id"='c1'`);
  });

  it('a break-glass grant outlives the account, without naming it; nothing else clears the link', async () => {
    await expectDbError(db.exec(`UPDATE "StaffAccessGrant" SET "subjectUserId"=NULL WHERE "id"='g1'`), /immutable/);
    await expectDbError(db.exec(`UPDATE "StaffAccessGrant" SET "subjectUserId"='u2' WHERE "id"='g1'`), /immutable/);
    await db.exec(`DELETE FROM "User" WHERE "id"='u1'`);
    expect(await one(`SELECT "subjectUserId", "justification" FROM "StaffAccessGrant" WHERE "id"='g1'`)).toMatchObject({ subjectUserId: null, justification: expect.any(String) });
  });

  it('an unreleased hold keeps the account; a released one does not', async () => {
    await db.exec(`INSERT INTO "LegalHold" ("id","userId","subjectHash","placedById","reason") VALUES ('h1','u2','${HASH}','s1','Synthetic hold reason')`);
    await expectDbError(db.exec(`DELETE FROM "User" WHERE "id"='u2'`), /LegalHold_active_keeps_account/);
    await expectDbError(db.exec(`UPDATE "LegalHold" SET "releasedAt"=NOW() WHERE "id"='h1'`), /release_complete/);
    await db.exec(`UPDATE "LegalHold" SET "releasedAt"=NOW(), "releasedById"='s1', "releaseReason"='Synthetic release' WHERE "id"='h1'`);
    await db.exec(`DELETE FROM "User" WHERE "id"='u2'`);
    expect(await one(`SELECT "userId", "subjectHash" FROM "LegalHold" WHERE "id"='h1'`)).toEqual({ userId: null, subjectHash: HASH });
  });

  it('one active export and one open erasure per account; a finished erasure keeps no identifier', async () => {
    const exportRow = (id: string, status = 'REQUESTED') => db.exec(`INSERT INTO "ExportRequest" ("id","userId","requestedById","scope","status","updatedAt") VALUES ('${id}','u3','u3','ALL','${status}',NOW())`);
    await exportRow('e1');
    await expectDbError(exportRow('e2', 'RUNNING'), /ExportRequest_one_active|duplicate key/);
    await expectDbError(exportRow('e3', 'READY'), /ready_is_complete/);
    await exportRow('e4', 'FAILED');
    const deletion = (id: string, status = 'SCHEDULED') =>
      db.exec(`INSERT INTO "DeletionRequest" ("id","userId","subjectHash","requestedById","kind","status","effectiveAt","updatedAt") VALUES ('${id}','u3','${HASH}','u3','DELETION','${status}',NOW(),NOW())`);
    await deletion('d1');
    await expectDbError(deletion('d2', 'REQUESTED'), /DeletionRequest_one_open|duplicate key/);
    await expectDbError(db.exec(`UPDATE "DeletionRequest" SET "status"='COMPLETED', "completedAt"=NOW() WHERE "id"='d1'`), /completed_is_clean/);
    await db.exec(`UPDATE "DeletionRequest" SET "status"='COMPLETED', "completedAt"=NOW(), "userId"=NULL, "requestedById"=NULL WHERE "id"='d1'`);
    await expectDbError(db.exec(`INSERT INTO "ConsentEvidence" ("id","subjectHash","type","purposeKey","policyVersion","decision","decidedAt") VALUES ('c1','not-a-hash','AI_PROCESSING','X','1','GRANTED',NOW())`), /subjectHash_format/);
  });

  it('refuses rollback while anything would be lost, then rolls back and applies again', async () => {
    await expectDbError(rollbackThrough(db, MIGRATION), /data-rights records exist/);
    await db.exec(`DELETE FROM "ExportRequest"; DELETE FROM "DeletionRequest"; DELETE FROM "LegalHold";`);
    await expectDbError(rollbackThrough(db, MIGRATION), /subjects or consent deciders/);
    await expectDbError(db.exec(`SET femme.rollback_loses_subjects = 'yes'; ${await readRollbackScript(MIGRATION)}`), /grants about removed accounts/);
    // a grant about a removed account cannot be put back; the scratch history drops it
    await db.exec(`ROLLBACK`).catch(() => undefined);
    await db.exec(`ALTER TABLE "StaffAccessGrant" DISABLE TRIGGER USER; DELETE FROM "StaffAccessGrant" WHERE "id"='g1'; ALTER TABLE "StaffAccessGrant" ENABLE TRIGGER USER;`);
    await db.exec(`SET femme.rollback_loses_subjects = 'yes'; ${await readRollbackScript(MIGRATION)}`);
    expect(await db.query(`SELECT 1 FROM information_schema.columns WHERE column_name IN ('subjectId','decidedById','suspendedByDeactivation')`)).toHaveLength(0);
    // the earlier rule is back: a grant keeps the account from being removed
    await grant('g2', 'u3');
    await expectDbError(db.exec(`DELETE FROM "User" WHERE "id"='u3'`), /StaffAccessGrant_subjectUserId_fkey/);
    const again = migrateDeploy(db.url);
    expect(again.ok, again.output).toBe(true);
    await db.exec(`DELETE FROM "User" WHERE "id"='u3'`);
  }, 240_000);
});
