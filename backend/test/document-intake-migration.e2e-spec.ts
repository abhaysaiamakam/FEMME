import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough, type ScratchDatabase } from './helpers/scratch-database.js';

const MIGRATION = '20261209000000_document_intake';

/** M5.2 stage A on a scratch database: the migration, its two rules over prescription links, and its rollback. Synthetic data. */
describe('document intake migration (e2e, M5.2 stage A)', () => {
  let db: ScratchDatabase;

  const objects = async () =>
    (
      await db.query<{ name: string }>(
        `SELECT tgname AS name FROM pg_trigger WHERE tgname IN ('Medication_prescription_link_guard','MedicalDocument_linked_prescription_guard')
         UNION ALL SELECT indexname FROM pg_indexes WHERE indexname = 'MedicalDocument_userId_checksum_idx' ORDER BY 1`,
      )
    ).length;
  const document = (id: string, type: string, user = 'u1') =>
    db.exec(`INSERT INTO "MedicalDocument" ("id","userId","type","originalFilename","mimeType","fileSize","storageKey","updatedAt","source","verification","inputChannel")
             VALUES ('${id}','${user}','${type}','synthetic.pdf','application/pdf',1,'documents/${id}',NOW(),'USER_ENTERED','UNVERIFIED','DOCUMENT')`);
  const medication = (id: string, documentId: string | null, user = 'u1') =>
    db.exec(`INSERT INTO "Medication" ("id","userId","name","prescriptionDocumentId","updatedAt","source","verification","inputChannel")
             VALUES ('${id}','${user}','Synthetic',${documentId ? `'${documentId}'` : 'NULL'},NOW(),'USER_ENTERED','UNVERIFIED','FORM')`);

  /** Health records are changed only with an actor and a reason (ADR-043). */
  const edit = (sql: string) =>
    db.exec(`SELECT set_config('femme.revision_context', '{"actorKind":"PATIENT","actorId":"u1","workflow":"PATIENT_API","reasonCode":"USER_EDIT","note":null}', true); ${sql}`);

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m52a_migration');
    const first = migrateDeploy(db.url);
    expect(first.ok, first.output).toBe(true);
    for (const user of ['u1', 'u2']) {
      await db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('${user}','${user}@synthetic.test','x','ACTIVE',NOW())`);
    }
    await document('rx', 'PRESCRIPTION');
    await document('lab', 'LAB_REPORT');
    await document('theirs', 'PRESCRIPTION', 'u2');
  }, 240_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('lets a medication point only to a prescription of the same person', async () => {
    await expectDbError(medication('m-lab', 'lab'), /femme_prescription_link/);
    await expectDbError(medication('m-theirs', 'theirs'), /femme_prescription_link/);
    await medication('m1', 'rx');
    await medication('m2', null);
    await expectDbError(edit(`UPDATE "Medication" SET "prescriptionDocumentId"='lab' WHERE "id"='m2'`), /femme_prescription_link/);
  });

  it('keeps a linked document a prescription, and lets it change once nothing points to it', async () => {
    await expectDbError(db.exec(`UPDATE "MedicalDocument" SET "type"='OTHER' WHERE "id"='rx'`), /femme_prescription_link/);
    // Checked at commit: unlinking and changing together is allowed.
    await edit(`UPDATE "MedicalDocument" SET "type"='MEDICAL_CERTIFICATE' WHERE "id"='rx'; UPDATE "Medication" SET "prescriptionDocumentId"=NULL WHERE "id"='m1';`);
    await db.exec(`UPDATE "MedicalDocument" SET "type"='PRESCRIPTION' WHERE "id"='rx'`);
  });

  it('does not stand in the way of removing a document or a person', async () => {
    await edit(`UPDATE "Medication" SET "prescriptionDocumentId"='rx' WHERE "id"='m1'`);
    await db.exec(`DELETE FROM "MedicalDocument" WHERE "id"='rx'`);
    expect((await db.query(`SELECT 1 FROM "Medication" WHERE "id"='m1' AND "prescriptionDocumentId" IS NULL`)).length).toBe(1);
    await db.exec(`DELETE FROM "User" WHERE "id"='u2'`);
  });

  it('rolls back, refusing while a certificate exists, and applies again', async () => {
    expect(await objects()).toBe(3);
    await db.exec(`UPDATE "MedicalDocument" SET "type"='MEDICAL_CERTIFICATE' WHERE "id"='lab'`);
    await expect(rollbackThrough(db, MIGRATION)).rejects.toThrow(/medical certificates exist/);
    await db.exec('ROLLBACK');
    expect(await objects()).toBe(3);

    await db.exec(`UPDATE "MedicalDocument" SET "type"='OTHER' WHERE "id"='lab'`);
    await rollbackThrough(db, MIGRATION);
    expect(await objects()).toBe(0);
    const again = migrateDeploy(db.url);
    expect(again.ok, again.output).toBe(true);
    expect(await objects()).toBe(3);
  }, 240_000);
});
