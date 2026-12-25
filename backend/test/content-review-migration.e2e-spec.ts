import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough, type ScratchDatabase } from './helpers/scratch-database.js';

const MIGRATION = '20261208160000_content_review_workflow';
const TABLES = ['ContentReview', 'ContentVersionRule', 'EvidenceSourceRevision'];

/**
 * M3.2 stage A on a scratch database (plan D3, D8, D9; GOV-011, GOV-035; R-34, R-35): what the database itself refuses,
 * whatever the application does. All data is synthetic.
 */
describe('content review workflow migration and rules (e2e)', () => {
  let db: ScratchDatabase;
  let n = 0;
  const present = async () =>
    (await db.query<{ t: string }>(`SELECT table_name AS t FROM information_schema.tables WHERE table_name = ANY($1) ORDER BY 1`, [TABLES])).map((row) => row.t);
  const sha = (body: string) => `encode(sha256(convert_to('${body}', 'UTF8')), 'hex')`;
  const one = async <T>(sql: string) => (await db.query<T & Record<string, unknown>>(sql))[0];

  /** A fresh item with one draft that cites an assessed source. */
  const draft = async () => {
    const id = `v${(n += 1)}`;
    await db.exec(`
      INSERT INTO "ContentItem" ("id","key","contentClass","healthDomain","specialty","createdById") VALUES ('i-${id}','key-${id}','GENERAL_EDUCATION','synthetic-domain','synthetic-specialty','author');
      INSERT INTO "ContentVersion" ("id","contentItemId","number","title","body","bodySha256","authorId","updatedAt") VALUES ('${id}','i-${id}',1,'t','b',${sha('b')},'author',NOW());
      INSERT INTO "ContentVersionEvidence" ("contentVersionId","evidenceSourceId") VALUES ('${id}','good');`);
    return id;
  };
  const move = (id: string, status: string) => `UPDATE "ContentVersion" SET "status"='${status}' WHERE "id"='${id}';`;
  const submitted = async () => {
    const id = await draft();
    await db.exec(move(id, 'IN_REVIEW'));
    return id;
  };
  const record = (versionId: string, reviewer = 'reviewer', decision = 'APPROVED', comment = 'NULL', checklist = 'synthetic') =>
    `INSERT INTO "ContentReview" ("id","contentVersionId","reviewerId","decision","comment","checklistVersion") VALUES ('r${(n += 1)}','${versionId}','${reviewer}','${decision}',${comment},'${checklist}');`;
  const approval = (id: string, reviewer = 'reviewer') =>
    `UPDATE "ContentVersion" SET "status"='APPROVED',"reviewerId"='${reviewer}',"approvedAt"=NOW(),"lastReviewedOn"=CURRENT_DATE,"nextReviewDueOn"=CURRENT_DATE + 90 WHERE "id"='${id}';`;
  /** Statements sent together run as one implicit transaction. */
  const approve = (id: string, reviewer = 'reviewer') => db.exec(`${record(id, reviewer)} ${approval(id, reviewer)}`);
  const status = async (id: string) => (await one<{ status: string }>(`SELECT "status"::text FROM "ContentVersion" WHERE "id"='${id}'`)).status;

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m32_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollbackThrough(db, MIGRATION);
    expect(await present()).toEqual([]);
    expect((await db.query(`SELECT 1 FROM pg_proc WHERE proname IN ('femme_content_review_insert','femme_content_version_round','femme_evidence_source_history')`)).length).toBe(0);
    const again = migrateDeploy(db.url);
    expect(again.ok, again.output).toBe(true);
    expect(await present()).toEqual(TABLES);

    for (const [id, status] of [['author', 'ACTIVE'], ['reviewer', 'ACTIVE'], ['second', 'ACTIVE'], ['admin', 'ACTIVE'], ['revoked', 'ACTIVE'], ['disabled', 'DISABLED']]) {
      await db.exec(`INSERT INTO "StaffAccount" ("id","email","displayName","status","updatedAt") VALUES ('${id}','${id}@m32.test','Synthetic','${status}',NOW());`);
      await db.exec(`INSERT INTO "StaffRoleAssignment" ("id","staffId","role","reason") VALUES ('role-${id}','${id}','${id === 'admin' ? 'ADMIN' : 'CLINICAL_REVIEWER'}','Synthetic role for the migration test');`);
    }
    await db.exec(`UPDATE "StaffRoleAssignment" SET "revokedAt"=NOW(),"revokedById"='admin',"revokeReason"='Synthetic revocation for the test' WHERE "id"='role-revoked';`);
    await db.exec(`INSERT INTO "EvidenceSource" ("id","type","title","publisher","publicationYear","createdById","updatedAt","reliability","relevance","applicability","assessedById","assessedAt","nextAssessmentDue")
      VALUES ('good','CLINICAL_GUIDELINE','Synthetic guideline','Synthetic publisher',2024,'reviewer',NOW(),'HIGH','MODERATE','Synthetic','reviewer',NOW(),CURRENT_DATE + 365);`);
  }, 240_000);

  afterAll(async () => {
    await db?.drop();
  });

  describe('who may write a review record', () => {
    it('only an active clinical reviewer, whatever the decision (R-34)', async () => {
      const id = await submitted();
      for (const who of ['admin', 'revoked', 'disabled']) {
        for (const decision of ['APPROVED', 'CHANGES_REQUESTED', 'COMMENT']) {
          await expectDbError(db.exec(record(id, who, decision, `'synthetic'`)), /needs an active clinical reviewer/);
        }
      }
    });

    it('never the author for a decision; the author may reply with a comment', async () => {
      const id = await submitted();
      for (const decision of ['APPROVED', 'CHANGES_REQUESTED']) {
        await expectDbError(db.exec(record(id, 'author', decision, `'synthetic'`)), /author cannot decide/);
      }
      await db.exec(record(id, 'author', 'COMMENT', `'synthetic reply'`));
    });

    it('decisions need a version in review; comments do not', async () => {
      const id = await draft();
      for (const decision of ['APPROVED', 'CHANGES_REQUESTED']) {
        await expectDbError(db.exec(record(id, 'reviewer', decision, `'synthetic'`)), /needs a version in review/);
      }
      await db.exec(record(id, 'reviewer', 'COMMENT', `'synthetic'`));
    });

    it('a comment or a change request says something, and every record names its checklist', async () => {
      const id = await submitted();
      for (const decision of ['COMMENT', 'CHANGES_REQUESTED']) {
        await expectDbError(db.exec(record(id, 'reviewer', decision)), /ContentReview_comment_required/);
        await expectDbError(db.exec(record(id, 'reviewer', decision, `'   '`)), /ContentReview_comment_required/);
      }
      await expectDbError(db.exec(record(id, 'reviewer', 'COMMENT', `'x'`, '  ')), /ContentReview_checklist_named/);
    });
  });

  describe('approval and its record go together (GOV-011)', () => {
    it('refuses an approval without a record, and a record without its approval', async () => {
      const id = await submitted();
      await expectDbError(db.exec(approval(id)), /need an approving review record/);
      await expectDbError(db.exec(record(id)), /written only with the approval itself/);
      expect(await status(id)).toBe('IN_REVIEW');
      expect(await db.query(`SELECT 1 FROM "ContentReview" WHERE "contentVersionId"='${id}'`)).toEqual([]);
    });

    it('refuses a record by another reviewer than the one the version names', async () => {
      const id = await submitted();
      await expectDbError(db.exec(`${record(id, 'second')} ${approval(id, 'reviewer')}`), /written only with the approval|need an approving review record/);
      expect(await status(id)).toBe('IN_REVIEW');
    });

    it('counts review rounds itself; a comment of an earlier round approves nothing', async () => {
      const id = await draft();
      const round = async () => Number((await one<{ r: number }>(`SELECT "reviewRound" AS r FROM "ContentVersion" WHERE "id"='${id}'`)).r);
      expect(await round()).toBe(0);
      await db.exec(`UPDATE "ContentVersion" SET "reviewRound"=7 WHERE "id"='${id}';`);
      expect(await round()).toBe(0);
      await db.exec(move(id, 'IN_REVIEW'));
      await db.exec(`${record(id, 'reviewer', 'CHANGES_REQUESTED', `'synthetic'`)} ${move(id, 'DRAFT')}`);
      await db.exec(move(id, 'IN_REVIEW'));
      expect(await round()).toBe(2);
      await db.exec(`UPDATE "ContentVersion" SET "reviewRound"=1 WHERE "id"='${id}';`);
      expect(await round()).toBe(2);
      await expectDbError(db.exec(approval(id)), /need an approving review record/);
      await approve(id);
    });

    it('refuses a record from an earlier round, a comment standing in for a decision, and a second approval record', async () => {
      const id = await submitted();
      await expectDbError(db.exec(`${record(id, 'reviewer', 'COMMENT', `'synthetic'`)} ${approval(id)}`), /need an approving review record/);
      // all in one transaction: the record of round 1, the text sent back, edited, resubmitted and approved
      await expectDbError(
        db.exec(`${record(id)} ${move(id, 'DRAFT')} UPDATE "ContentVersion" SET "title"='changed' WHERE "id"='${id}'; ${move(id, 'IN_REVIEW')} ${approval(id)}`),
        /need an approving review record/,
      );
      await expectDbError(db.exec(`${record(id)} ${record(id)} ${approval(id)}`), /ContentReview_one_approval/);
      expect(await status(id)).toBe('IN_REVIEW');
    });

    it('writes the round, the hash, the time and the cited sources itself', async () => {
      const id = await submitted();
      await db.exec(`INSERT INTO "ContentReview" ("id","contentVersionId","reviewerId","decision","checklistVersion","reviewRound","bodySha256","sources","createdAt")
                     VALUES ('forged','${id}','reviewer','APPROVED','synthetic',99,'${'0'.repeat(64)}','[{"id":"invented"}]','2000-01-01'); ${approval(id)}`);
      const row = await one<{ r: number; ok: boolean; recent: boolean; source: string; title: string }>(
        `SELECT review."reviewRound" AS r, review."bodySha256" = version."bodySha256" AS ok, review."createdAt" > NOW() - interval '1 hour' AS recent,
                review."sources"->0->>'id' AS source, review."sources"->0->>'title' AS title
         FROM "ContentReview" review JOIN "ContentVersion" version ON version."id" = review."contentVersionId" WHERE review."id"='forged'`,
      );
      expect(row).toEqual({ r: 1, ok: true, recent: true, source: 'good', title: 'Synthetic guideline' });
    });

    it('allows one approval per version, and the reviewer named cannot be rewritten', async () => {
      const id = await submitted();
      await approve(id);
      await expectDbError(db.exec(record(id, 'second')), /needs a version in review/);
      await expectDbError(db.exec(`UPDATE "ContentVersion" SET "reviewerId"='second' WHERE "id"='${id}';`), /approval of a version cannot be rewritten/);
    });

    it('publishes at most one version of an item (D8)', async () => {
      const first = await submitted();
      await approve(first);
      const item = (await one<{ i: string }>(`SELECT "contentItemId" AS i FROM "ContentVersion" WHERE "id"='${first}'`)).i;
      await db.exec(`INSERT INTO "ContentVersion" ("id","contentItemId","number","title","body","bodySha256","authorId","updatedAt") VALUES ('${first}b','${item}',2,'t','b',${sha('b')},'author',NOW());
                     INSERT INTO "ContentVersionEvidence" ("contentVersionId","evidenceSourceId") VALUES ('${first}b','good');`);
      await db.exec(move(`${first}b`, 'IN_REVIEW'));
      await approve(`${first}b`);
      const publish = (id: string) => `UPDATE "ContentVersion" SET "status"='PUBLISHED',"publishedAt"=NOW(),"publishedById"='reviewer' WHERE "id"='${id}';`;
      await db.exec(publish(first));
      await expectDbError(db.exec(publish(`${first}b`)), /ContentVersion_one_published/);
      await db.exec(`UPDATE "ContentVersion" SET "status"='RETIRED',"retiredAt"=NOW() WHERE "id"='${first}'; ${publish(`${first}b`)}`);
    });
  });

  describe('publication (stage B)', () => {
    const publishing = (id: string, publisher: string | null) =>
      `UPDATE "ContentVersion" SET "status"='PUBLISHED',"publishedAt"=NOW()${publisher ? `,"publishedById"='${publisher}'` : ''} WHERE "id"='${id}';`;
    const approved = async () => {
      const id = await submitted();
      await approve(id);
      return id;
    };

    it('needs a named publisher who is an active clinical reviewer, never the author', async () => {
      const id = await approved();
      await expectDbError(db.exec(publishing(id, null)), /needs an active clinical reviewer as publisher/);
      for (const who of ['admin', 'revoked', 'disabled']) await expectDbError(db.exec(publishing(id, who)), /needs an active clinical reviewer as publisher/);
      await expectDbError(db.exec(publishing(id, 'author')), /ContentVersion_publisher_not_author/);
      expect(await status(id)).toBe('APPROVED');
      // the reviewer may publish (D4)
      await db.exec(publishing(id, 'reviewer'));
      for (const change of [`"publishedById"='second'`, `"publishedById"=NULL`]) {
        await expectDbError(db.exec(`UPDATE "ContentVersion" SET ${change} WHERE "id"='${id}';`), /publisher of a version cannot be rewritten/);
      }
    });

    it('is refused when any cited source has been retired (D6)', async () => {
      await db.exec(`INSERT INTO "EvidenceSource" ("id","type","title","publisher","publicationYear","createdById","updatedAt") VALUES ('retiring','CLINICAL_GUIDELINE','t','p',2024,'reviewer',NOW());`);
      const id = await draft();
      await db.exec(`INSERT INTO "ContentVersionEvidence" ("contentVersionId","evidenceSourceId") VALUES ('${id}','retiring');`);
      await db.exec(move(id, 'IN_REVIEW'));
      await approve(id);
      await db.exec(`UPDATE "EvidenceSource" SET "status"='RETIRED',"retiredAt"=NOW(),"retiredById"='reviewer',"retiredReason"='Synthetic' WHERE "id"='retiring';`);
      await expectDbError(db.exec(publishing(id, 'reviewer')), /citing a retired source cannot be published/);
    });

    it('is refused when a cited rule has been retired', async () => {
      await db.exec(`
        INSERT INTO "RuleDefinition" ("id","key","kind","createdById") VALUES ('def-r','synthetic-retiring','CALCULATION_METHOD','author');
        INSERT INTO "RuleVersion" ("id","ruleDefinitionId","number","healthDomains","analyticalPurpose","requiredInputs","method","rationale","limitations","authorId","updatedAt")
          VALUES ('rv-r','def-r',1,ARRAY['synthetic-domain']::text[],'S',ARRAY['synthetic.input']::text[],'S','S','S','author',NOW());
        INSERT INTO "RuleVersionEvidence" ("ruleVersionId","evidenceSourceId") VALUES ('rv-r','good');
        UPDATE "RuleVersion" SET "status"='IN_REVIEW' WHERE "id"='rv-r';
        UPDATE "RuleVersion" SET "status"='APPROVED',"reviewerId"='reviewer',"approvedAt"=NOW(),"effectiveFrom"=NOW(),"lastReviewedOn"=CURRENT_DATE,"nextReviewDueOn"=CURRENT_DATE + 180 WHERE "id"='rv-r';`);
      const id = await draft();
      await db.exec(`INSERT INTO "ContentVersionRule" ("contentVersionId","ruleVersionId") VALUES ('${id}','rv-r');`);
      await db.exec(move(id, 'IN_REVIEW'));
      await approve(id);
      await db.exec(`UPDATE "RuleVersion" SET "status"='RETIRED',"retiredAt"=NOW(),"retiredReason"='Synthetic' WHERE "id"='rv-r';`);
      await expectDbError(db.exec(publishing(id, 'reviewer')), /citing a retired rule cannot be published/);
      expect(await status(id)).toBe('APPROVED');
    });

    it('never publishes a version older than one already published (G2)', async () => {
      const first = await approved();
      const item = (await one<{ i: string }>(`SELECT "contentItemId" AS i FROM "ContentVersion" WHERE "id"='${first}'`)).i;
      await db.exec(`INSERT INTO "ContentVersion" ("id","contentItemId","number","title","body","bodySha256","authorId","updatedAt") VALUES ('${first}n','${item}',2,'t','b',${sha('b')},'author',NOW());
                     INSERT INTO "ContentVersionEvidence" ("contentVersionId","evidenceSourceId") VALUES ('${first}n','good');`);
      await db.exec(move(`${first}n`, 'IN_REVIEW'));
      await approve(`${first}n`);
      await db.exec(publishing(`${first}n`, 'reviewer'));
      await expectDbError(db.exec(`UPDATE "ContentVersion" SET "status"='RETIRED',"retiredAt"=NOW() WHERE "id"='${first}n'; ${publishing(first, 'reviewer')}`), /older than one already published/);
      await db.exec(`UPDATE "ContentVersion" SET "status"='RETIRED',"retiredAt"=NOW() WHERE "id"='${first}n';`);
      await expectDbError(db.exec(publishing(first, 'reviewer')), /older than one already published/);
      expect(await status(first)).toBe('APPROVED');
    });

    it('rolls back only while no version records a publisher or a retirement', async () => {
      const publication = '20261208170000_content_publication';
      await expectDbError(rollbackThrough(db, publication), /Rollback refused: publication or retirement/);
      const columns = () => db.query(`SELECT 1 FROM information_schema.columns WHERE table_name='ContentVersion' AND column_name IN ('publishedById','retiredById','retiredReason')`);
      expect(await columns()).toHaveLength(3);
      // each of the three alone is enough
      const clear = `ALTER TABLE "ContentVersion" DISABLE TRIGGER USER; UPDATE "ContentVersion" SET "publishedById"=NULL,"retiredById"=NULL,"retiredReason"=NULL; ALTER TABLE "ContentVersion" ENABLE TRIGGER USER;`;
      const target = await draft();
      for (const set of [`"publishedById"='reviewer'`, `"retiredById"='reviewer'`, `"retiredReason"='Synthetic'`]) {
        await db.exec(clear);
        await db.exec(`UPDATE "ContentVersion" SET ${set} WHERE "id"='${target}';`);
        await expectDbError(rollbackThrough(db, publication), /Rollback refused: publication or retirement/);
      }
      await db.exec(clear);
      await rollbackThrough(db, publication);
      expect(await columns()).toHaveLength(0);
      const again = migrateDeploy(db.url);
      expect(again.ok, again.output).toBe(true);
      expect(await columns()).toHaveLength(3);
    }, 180_000);
  });

  describe('governance review and reminder rows (stage D)', () => {
    const add = (id: string, reviewedOn: string, nextDueOn: string, summary = 'Synthetic review') =>
      db.exec(`INSERT INTO "GovernanceReview" ("id","reviewedOn","nextDueOn","summary","recordedById") VALUES ('${id}','${reviewedOn}','${nextDueOn}','${summary}','reviewer');`);

    it('holds only quarterly, described reviews, and never changes them', async () => {
      await expectDbError(add('g1', '2026-01-10', '2026-01-10'), /GovernanceReview_quarterly/);
      await expectDbError(add('g2', '2026-01-10', '2026-04-11'), /GovernanceReview_quarterly/);
      await expectDbError(add('g3', '2025-11-30', '2026-03-01'), /GovernanceReview_quarterly/);
      await expectDbError(add('g4', '2026-01-10', '2026-04-10', '  '), /GovernanceReview_summary_not_blank/);
      await add('g5', '2026-01-10', '2026-04-10');
      await add('g6', '2025-11-30', '2026-02-28');
      await expectDbError(db.exec(`UPDATE "GovernanceReview" SET "summary"='rewritten' WHERE "id"='g5';`), /append-only/);
      await expectDbError(db.exec(`DELETE FROM "GovernanceReview" WHERE "id"='g5';`), /append-only/);
      await expectDbError(db.exec(`INSERT INTO "GovernanceDigest" ("week","counts") VALUES ('next','{}');`), /GovernanceDigest_week_format/);
    });

    it('rolls back only while no governance review is recorded', async () => {
      const migration = '20261208190000_governance_reminders';
      await db.exec(`INSERT INTO "GovernanceDigest" ("week","counts") VALUES ('2026-W01','{}');`);
      await expectDbError(rollbackThrough(db, migration), /Rollback refused: governance review records exist/);
      await db.exec(`TRUNCATE "GovernanceReview";`);
      await rollbackThrough(db, migration);
      expect((await db.query(`SELECT 1 FROM information_schema.tables WHERE table_name IN ('GovernanceReview','GovernanceDigest')`)).length).toBe(0);
      const again = migrateDeploy(db.url);
      expect(again.ok, again.output).toBe(true);
    }, 180_000);
  });

  describe('records and history stay as written', () => {
    it('a review record cannot be changed or removed, but goes with a deleted draft', async () => {
      const id = await submitted();
      await db.exec(`${record(id, 'reviewer', 'CHANGES_REQUESTED', `'synthetic'`)} ${move(id, 'DRAFT')}`);
      await expectDbError(db.exec(`UPDATE "ContentReview" SET "comment"='rewritten' WHERE "contentVersionId"='${id}';`), /append-only/);
      await expectDbError(db.exec(`DELETE FROM "ContentReview" WHERE "contentVersionId"='${id}';`), /append-only/);
      await db.exec(`DELETE FROM "ContentVersion" WHERE "id"='${id}';`);
      expect(await db.query(`SELECT 1 FROM "ContentReview" WHERE "contentVersionId"='${id}'`)).toEqual([]);
    });

    it('keeps what a source said before each change, and nothing when nothing changed (R-35)', async () => {
      await db.exec(`INSERT INTO "EvidenceSource" ("id","type","title","publisher","publicationYear","createdById","updatedAt") VALUES ('changing','CLINICAL_GUIDELINE','Original title','p',2024,'reviewer',NOW());`);
      const history = () => db.query<{ title: string }>(`SELECT "previous"->>'title' AS title FROM "EvidenceSourceRevision" WHERE "evidenceSourceId"='changing' ORDER BY "changedAt", "previous"->>'title'`);
      await db.exec(`UPDATE "EvidenceSource" SET "title"="title" WHERE "id"='changing';`);
      expect(await history()).toEqual([]);
      await db.exec(`UPDATE "EvidenceSource" SET "title"='Second title' WHERE "id"='changing';`);
      await db.exec(`UPDATE "EvidenceSource" SET "title"='Third title' WHERE "id"='changing';`);
      expect(await history()).toEqual([{ title: 'Original title' }, { title: 'Second title' }]);
      await expectDbError(db.exec(`UPDATE "EvidenceSourceRevision" SET "previous"='{}' WHERE "evidenceSourceId"='changing';`), /append-only/);
      await expectDbError(db.exec(`DELETE FROM "EvidenceSourceRevision" WHERE "evidenceSourceId"='changing';`), /append-only/);
      await db.exec(`DELETE FROM "EvidenceSource" WHERE "id"='changing';`);
      expect(await history()).toEqual([]);
    });
  });

  describe('rule citations (GOV-035)', () => {
    it('only approved rule versions, only while the content is a draft', async () => {
      await db.exec(`
        INSERT INTO "RuleDefinition" ("id","key","kind","createdById") VALUES ('def','synthetic-rule','CALCULATION_METHOD','author');
        INSERT INTO "RuleVersion" ("id","ruleDefinitionId","number","healthDomains","analyticalPurpose","requiredInputs","method","rationale","limitations","authorId","updatedAt")
          VALUES ('rv','def',1,ARRAY['synthetic-domain']::text[],'Synthetic',ARRAY['synthetic.input']::text[],'Synthetic','Synthetic','Synthetic','author',NOW());
        INSERT INTO "RuleVersionEvidence" ("ruleVersionId","evidenceSourceId") VALUES ('rv','good');`);
      const id = await draft();
      const cite = `INSERT INTO "ContentVersionRule" ("contentVersionId","ruleVersionId") VALUES ('${id}','rv');`;
      await expectDbError(db.exec(cite), /Only an APPROVED rule version can be cited/);
      await db.exec(`UPDATE "RuleVersion" SET "status"='IN_REVIEW' WHERE "id"='rv';`);
      await db.exec(`UPDATE "RuleVersion" SET "status"='APPROVED',"reviewerId"='reviewer',"approvedAt"=NOW(),"effectiveFrom"=NOW(),"lastReviewedOn"=CURRENT_DATE,"nextReviewDueOn"=CURRENT_DATE + 180 WHERE "id"='rv';`);
      await db.exec(cite);
      await db.exec(move(id, 'IN_REVIEW'));
      await expectDbError(db.exec(`DELETE FROM "ContentVersionRule" WHERE "contentVersionId"='${id}';`), /only while the version is a DRAFT/);
      await expectDbError(db.exec(`UPDATE "ContentVersionRule" SET "createdAt"=NOW() WHERE "contentVersionId"='${id}';`), /only while the version is a DRAFT/);
      const other = await submitted();
      await expectDbError(db.exec(`INSERT INTO "ContentVersionRule" ("contentVersionId","ruleVersionId") VALUES ('${other}','rv');`), /only while the version is a DRAFT/);
    });
  });

  describe('rollback', () => {
    beforeAll(async () => {
      // stage B refuses first while publishers are recorded
      await db.exec(`ALTER TABLE "ContentVersion" DISABLE TRIGGER USER; UPDATE "ContentVersion" SET "publishedById"=NULL,"retiredById"=NULL,"retiredReason"=NULL; ALTER TABLE "ContentVersion" ENABLE TRIGGER USER;`);
    });

    it('refuses, changing nothing, while review, citation or history rows exist', async () => {
      await expectDbError(rollbackThrough(db, MIGRATION), /Rollback refused: content review/);
      expect(await present()).toEqual(TABLES);
    });

    it('each kind of row is enough on its own, and it rolls back once all are gone', async () => {
      const empty = () => db.exec(`TRUNCATE "ContentReview", "ContentVersionRule", "EvidenceSourceRevision";`);
      const id = await draft();
      const only = [
        record(id, 'reviewer', 'COMMENT', `'synthetic'`),
        `INSERT INTO "ContentVersionRule" ("contentVersionId","ruleVersionId") VALUES ('${id}','rv');`,
        `UPDATE "EvidenceSource" SET "edition"='second' WHERE "id"='good';`,
      ];
      for (const make of only) {
        await empty();
        await db.exec(make);
        await expectDbError(rollbackThrough(db, MIGRATION), /Rollback refused: content review/);
      }
      await empty();
      await rollbackThrough(db, MIGRATION);
      expect(await present()).toEqual([]);
      expect((await db.query(`SELECT 1 FROM information_schema.columns WHERE table_name='ContentVersion' AND column_name='reviewRound'`)).length).toBe(0);
      const again = migrateDeploy(db.url);
      expect(again.ok, again.output).toBe(true);
      expect(await present()).toEqual(TABLES);
    }, 180_000);
  });
});
