import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import {
  createScratchDatabase,
  migrateDeploy,
  migrateResolveRolledBack,
  rollbackThrough,
  type ScratchDatabase,
} from './helpers/scratch-database.js';

const MIGRATION = '20261206110000_governance_registries';
const TABLES = ['ContentItem', 'ContentVersion', 'ContentVersionEvidence', 'EvidenceSource'];

/**
 * M3.1 stage A on a scratch database through the real `prisma migrate deploy`
 * (plan §6, §7): the lifecycle of the migration, and every database rule of
 * GOV-021 and GOV-022 one field at a time. All data is synthetic.
 */
describe('Governance registries migration and rules (e2e)', () => {
  let db: ScratchDatabase;
  const present = async () =>
    (await db.query<{ t: string }>(`SELECT table_name AS t FROM information_schema.tables WHERE table_name = ANY($1) ORDER BY 1`, [TABLES])).map((row) => row.t);
  const rollback = async () => rollbackThrough(db, MIGRATION);
  const sha = (body: string) => `encode(sha256(convert_to('${body}', 'UTF8')), 'hex')`;

  const source = (id: string, extra = '') =>
    db.exec(`INSERT INTO "EvidenceSource" ("id","type","title","publisher","publicationYear","createdById","updatedAt"${extra ? ',' + extra.split('|')[0] : ''})
             VALUES ('${id}','CLINICAL_GUIDELINE','Synthetic guideline','Synthetic publisher',2024,'reviewer',NOW()${extra ? ',' + extra.split('|')[1] : ''});`);
  const assessed = `"reliability","relevance","applicability","assessedById","assessedAt","nextAssessmentDue"|'HIGH','MODERATE','Synthetic applicability','reviewer',NOW(),CURRENT_DATE + 365`;

  const version = (id: string, extra = '', body = 'Synthetic body') =>
    db.exec(`INSERT INTO "ContentVersion" ("id","contentItemId","number","title","body","bodySha256","authorId","updatedAt")
             VALUES ('${id}','item1',${Number(id.replace(/\D/g, '')) || 1},'Synthetic title','${body}',${sha(body)},'author',NOW());${extra}`);
  const cite = (versionId: string, sourceId: string) => db.exec(`INSERT INTO "ContentVersionEvidence" ("contentVersionId","evidenceSourceId") VALUES ('${versionId}','${sourceId}');`);
  const review = `"reviewerId"='reviewer',"approvedAt"=NOW(),"lastReviewedOn"=CURRENT_DATE,"nextReviewDueOn"=CURRENT_DATE + 180`;
  /** Since M3.2 an approval is written with its review record, by the same reviewer, in one transaction. */
  let reviews = 0;
  // Two statements sent together run as one implicit transaction.
  const withRecord = (id: string, update: string) =>
    db.exec(`INSERT INTO "ContentReview" ("id","contentVersionId","reviewerId","decision","checklistVersion") VALUES ('r${(reviews += 1)}','${id}','reviewer','APPROVED','synthetic');
             ${update}`);
  /** Since M3.2 stage B a publication names its publisher. */
  const published = `"status"='PUBLISHED',"publishedAt"=NOW(),"publishedById"='reviewer'`;
  const setStatus = (id: string, status: string, extra = review) => {
    const update = `UPDATE "ContentVersion" SET "status"='${status}', ${extra} WHERE "id"='${id}';`;
    return status === 'APPROVED' ? approving(id, update) : db.exec(update);
  };
  /** Adds the record only where one can exist: a version in review that is not approved yet. Other refusals stay the older rules'. */
  const approving = async (id: string, update: string) => {
    const [row] = await db.query<{ ok: boolean }>(`SELECT ("status" = 'IN_REVIEW') AS ok FROM "ContentVersion" WHERE "id"='${id}'`);
    return row?.ok ? withRecord(id, update) : db.exec(update);
  };
  /** Emptying the later migration's tables lets this migration's own refusal be tested. */
  const forgetLater = () =>
    db.exec(`TRUNCATE "ContentReview", "ContentVersionRule", "EvidenceSourceRevision";
             ALTER TABLE "ContentVersion" DISABLE TRIGGER USER; UPDATE "ContentVersion" SET "publishedById"=NULL,"retiredById"=NULL,"retiredReason"=NULL; ALTER TABLE "ContentVersion" ENABLE TRIGGER USER;`);

  /** The only legal first step past DRAFT (corrective migration, audit F1). */
  const toReview = (id: string) => db.exec(`UPDATE "ContentVersion" SET "status"='IN_REVIEW' WHERE "id"='${id}';`);

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m31_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollback();
    expect(await present()).toEqual([]);
    await db.exec(`
      INSERT INTO "StaffAccount" ("id","email","displayName","status","updatedAt") VALUES
        ('author','author@governance.test','Synthetic author','ACTIVE',NOW()),
        ('reviewer','reviewer@governance.test','Synthetic reviewer','ACTIVE',NOW());
      INSERT INTO "StaffRoleAssignment" ("id","staffId","role","reason") VALUES ('role-reviewer','reviewer','CLINICAL_REVIEWER','Synthetic role for the migration test');
    `);
  }, 180_000);

  afterAll(async () => {
    await db?.drop();
  });

  describe('migration lifecycle', () => {
    it('a failed deploy applies nothing and recovers with migrate resolve', async () => {
      await db.exec(`CREATE TYPE "EvidenceRating" AS ENUM ('X');`);
      expect(migrateDeploy(db.url).ok).toBe(false);
      expect(await present()).toEqual([]);

      await db.exec(`DROP TYPE "EvidenceRating";`);
      migrateResolveRolledBack(db.url, MIGRATION);
      const recovered = migrateDeploy(db.url);
      expect(recovered.ok, recovered.output).toBe(true);
      expect(await present()).toEqual(TABLES);
      await db.exec(`INSERT INTO "ContentItem" ("id","key","contentClass","healthDomain","specialty","createdById") VALUES ('item1','synthetic-item','GENERAL_EDUCATION','synthetic-domain','synthetic-specialty','author');`);
    }, 180_000);
  });

  describe('evidence sources (GOV-021)', () => {
    it('refuses a partial assessment: each assessment field is required once a rating is set', async () => {
      const full: Record<string, string> = {
        '"applicability"': `'Synthetic applicability'`,
        '"assessedById"': `'reviewer'`,
        '"assessedAt"': 'NOW()',
        '"nextAssessmentDue"': 'CURRENT_DATE + 365',
      };
      let n = 0;
      for (const missing of Object.keys(full)) {
        const columns = Object.keys(full).filter((column) => column !== missing);
        n += 1;
        await expectDbError(
          db.exec(`INSERT INTO "EvidenceSource" ("id","type","title","publisher","publicationYear","createdById","updatedAt","reliability","relevance",${columns.join(',')})
                   VALUES ('part${n}','CLINICAL_GUIDELINE','t','p',2024,'reviewer',NOW(),'HIGH','HIGH',${columns.map((c) => full[c]).join(',')});`),
          /EvidenceSource_assessment_complete/,
        );
      }
      await expectDbError(
        db.exec(`INSERT INTO "EvidenceSource" ("id","type","title","publisher","publicationYear","createdById","updatedAt","reliability") VALUES ('one','CLINICAL_GUIDELINE','t','p',2024,'reviewer',NOW(),'HIGH');`),
        /EvidenceSource_assessment_complete/,
      );
      await source('unassessed');
      await source('good', assessed);
    });

    it('refuses a blank title or publisher and an implausible year', async () => {
      await expectDbError(db.exec(`INSERT INTO "EvidenceSource" ("id","type","title","publisher","publicationYear","createdById","updatedAt") VALUES ('b1','CLINICAL_GUIDELINE','  ','p',2024,'reviewer',NOW());`), /EvidenceSource_text_not_blank/);
      await expectDbError(db.exec(`INSERT INTO "EvidenceSource" ("id","type","title","publisher","publicationYear","createdById","updatedAt") VALUES ('b2','CLINICAL_GUIDELINE','t','p',3000,'reviewer',NOW());`), /EvidenceSource_publication_year/);
    });

    it('retiring needs who, when and why, and an active source carries none of them', async () => {
      await expectDbError(db.exec(`UPDATE "EvidenceSource" SET "status"='RETIRED' WHERE "id"='unassessed';`), /EvidenceSource_retired_complete/);
      await expectDbError(db.exec(`UPDATE "EvidenceSource" SET "status"='RETIRED',"retiredAt"=NOW(),"retiredById"='reviewer',"retiredReason"='   ' WHERE "id"='unassessed';`), /EvidenceSource_retired_complete/);
      await expectDbError(db.exec(`UPDATE "EvidenceSource" SET "retiredReason"='stray' WHERE "id"='unassessed';`), /EvidenceSource_retired_complete/);
      await source('to-retire', assessed);
      await db.exec(`UPDATE "EvidenceSource" SET "status"='RETIRED',"retiredAt"=NOW(),"retiredById"='reviewer',"retiredReason"='Superseded (synthetic)' WHERE "id"='to-retire';`);
    });
  });

  describe('content items (GOV-020)', () => {
    it('requires a class and format-checked key, domain and specialty', async () => {
      await expectDbError(db.exec(`INSERT INTO "ContentItem" ("id","key","healthDomain","specialty","createdById") VALUES ('c1','k','d','s','author');`), /contentClass|null value/);
      await expectDbError(db.exec(`INSERT INTO "ContentItem" ("id","key","contentClass","healthDomain","specialty","createdById") VALUES ('c2','Bad Key','GENERAL_EDUCATION','d','s','author');`), /ContentItem_key_format/);
      await expectDbError(db.exec(`INSERT INTO "ContentItem" ("id","key","contentClass","healthDomain","specialty","createdById") VALUES ('c3','k3','GENERAL_EDUCATION','Bad Domain','s','author');`), /ContentItem_domain_format/);
      await expectDbError(db.exec(`INSERT INTO "ContentItem" ("id","key","contentClass","healthDomain","specialty","createdById") VALUES ('c4','k4','GENERAL_EDUCATION','d','Bad Specialty','author');`), /ContentItem_specialty_format/);
      await expectDbError(db.exec(`INSERT INTO "ContentItem" ("id","key","contentClass","healthDomain","specialty","createdById") VALUES ('c5','k5','NOT_A_CLASS','d','s','author');`), /invalid input value for enum/);
      await expectDbError(db.exec(`INSERT INTO "ContentItem" ("id","key","contentClass","language","healthDomain","specialty","createdById") VALUES ('c6','k6','GENERAL_EDUCATION','English!','d','s','author');`), /ContentItem_language_format/);
    });
  });

  describe('content versions (GOV-022): every field before approval or publication', () => {
    it('a version starts as DRAFT only, and its hash must match its text', async () => {
      await expectDbError(db.exec(`INSERT INTO "ContentVersion" ("id","contentItemId","number","title","body","bodySha256","status","authorId","updatedAt") VALUES ('v-bad','item1',9,'t','b',${sha('b')},'APPROVED','author',NOW());`), /starts as DRAFT/);
      await expectDbError(db.exec(`INSERT INTO "ContentVersion" ("id","contentItemId","number","title","body","bodySha256","authorId","updatedAt") VALUES ('v-hash','item1',9,'t','b','${'0'.repeat(64)}','author',NOW());`), /ContentVersion_body_hash/);
      await expectDbError(db.exec(`INSERT INTO "ContentVersion" ("id","contentItemId","number","title","body","bodySha256","authorId","updatedAt") VALUES ('v-zero','item1',0,'t','b',${sha('b')},'author',NOW());`), /ContentVersion_number_positive/);
      await expectDbError(db.exec(`INSERT INTO "ContentVersion" ("id","contentItemId","number","title","body","bodySha256","authorId","updatedAt") VALUES ('v-blank','item1',9,'t','  ',${sha('  ')},'author',NOW());`), /ContentVersion_text_not_blank/);
    });

    it('refuses approval or publication when any review field is missing, one at a time', async () => {
      await version('v1');
      await cite('v1', 'good');
      await toReview('v1');
      const fields: Record<string, string> = {
        '"reviewerId"': `'reviewer'`,
        '"approvedAt"': 'NOW()',
        '"lastReviewedOn"': 'CURRENT_DATE',
        '"nextReviewDueOn"': 'CURRENT_DATE + 180',
      };
      for (const missing of Object.keys(fields)) {
        const set = Object.entries(fields).filter(([column]) => column !== missing).map(([column, value]) => `${column}=${value}`).join(',');
        await expectDbError(db.exec(`UPDATE "ContentVersion" SET "status"='APPROVED',${set} WHERE "id"='v1';`), /ContentVersion_review_complete/);
      }
      // Publishing and retiring start from an APPROVED version (the only legal path); a missing field is set to NULL.
      await version('v11');
      await cite('v11', 'good');
      await toReview('v11');
      await setStatus('v11', 'APPROVED');
      for (const missing of Object.keys(fields)) {
        const set = Object.entries(fields).filter(([column]) => column !== missing).map(([column, value]) => `${column}=${value}`).join(',');
        await expectDbError(db.exec(`UPDATE "ContentVersion" SET "status"='PUBLISHED',${set},${missing}=NULL,"publishedAt"=NOW() WHERE "id"='v11';`), /ContentVersion_review_complete/);
      }
      await expectDbError(setStatus('v11', 'PUBLISHED'), /ContentVersion_published_has_date/);
      await expectDbError(setStatus('v1', 'APPROVED', `${review},"publishedAt"=NOW()`), /ContentVersion_unpublished_has_no_date/);
      await expectDbError(setStatus('v11', 'RETIRED'), /ContentVersion_retired_has_date/);
    });

    it('the reviewer is never the author, and review dates are ordered', async () => {
      await expectDbError(db.exec(`UPDATE "ContentVersion" SET "status"='APPROVED',"reviewerId"='author',"approvedAt"=NOW(),"lastReviewedOn"=CURRENT_DATE,"nextReviewDueOn"=CURRENT_DATE + 1 WHERE "id"='v1';`), /ContentVersion_reviewer_not_author/);
      await expectDbError(db.exec(`UPDATE "ContentVersion" SET "status"='APPROVED',"reviewerId"='reviewer',"approvedAt"=NOW(),"lastReviewedOn"=CURRENT_DATE,"nextReviewDueOn"=CURRENT_DATE - 1 WHERE "id"='v1';`), /ContentVersion_review_dates_ordered/);
    });

    it('approval and publication need a cited, ACTIVE, assessed source', async () => {
      await version('v12');
      await toReview('v12');
      await expectDbError(setStatus('v12', 'APPROVED'), /needs a cited, active, assessed evidence source/);

      await version('v2');
      await cite('v2', 'unassessed');
      await expectDbError(cite('v2', 'to-retire'), /Only an ACTIVE evidence source can be cited/);
      await toReview('v2');
      await expectDbError(setStatus('v2', 'APPROVED'), /needs a cited, active, assessed evidence source/);

      await db.exec(`UPDATE "EvidenceSource" SET "reliability"='HIGH',"relevance"='HIGH',"applicability"='Synthetic',"assessedById"='reviewer',"assessedAt"=NOW(),"nextAssessmentDue"=CURRENT_DATE + 90 WHERE "id"='unassessed';`);
      await setStatus('v2', 'APPROVED');
      await db.exec(`UPDATE "EvidenceSource" SET "reliability"='NOT_ASSESSED',"relevance"='NOT_ASSESSED',"applicability"=NULL,"assessedById"=NULL,"assessedAt"=NULL,"nextAssessmentDue"=NULL WHERE "id"='unassessed';`);
    });

    it('approval is refused when the cited source was retired after it was cited', async () => {
      await source('retire-later', assessed);
      await version('v8');
      await cite('v8', 'retire-later');
      await db.exec(`UPDATE "EvidenceSource" SET "status"='RETIRED',"retiredAt"=NOW(),"retiredById"='reviewer',"retiredReason"='Synthetic retirement' WHERE "id"='retire-later';`);
      await toReview('v8');
      await expectDbError(setStatus('v8', 'APPROVED'), /needs a cited, active, assessed evidence source/);
    });

    it('a published version needs its date; a clinical conclusion is never published', async () => {
      await version('v3');
      await cite('v3', 'good');
      await toReview('v3');
      await setStatus('v3', 'APPROVED');
      await db.exec(`UPDATE "ContentVersion" SET ${published} WHERE "id"='v3';`);

      await db.exec(`INSERT INTO "ContentItem" ("id","key","contentClass","healthDomain","specialty","createdById") VALUES ('item-cc','conclusion-item','CLINICAL_CONCLUSION','synthetic-domain','synthetic-specialty','author');`);
      await db.exec(`INSERT INTO "ContentVersion" ("id","contentItemId","number","title","body","bodySha256","authorId","updatedAt") VALUES ('v-cc','item-cc',1,'t','b',${sha('b')},'author',NOW());`);
      await cite('v-cc', 'good');
      await toReview('v-cc');
      await setStatus('v-cc', 'APPROVED');
      await expectDbError(db.exec(`UPDATE "ContentVersion" SET "status"='PUBLISHED',"publishedAt"=NOW() WHERE "id"='v-cc';`), /clinical conclusion is not published/);
    });
  });

  describe('immutability and history', () => {
    it('the reviewed text and its hash cannot change after DRAFT, but a DRAFT can be edited', async () => {
      await version('v4');
      await db.exec(`UPDATE "ContentVersion" SET "title"='Edited draft title' WHERE "id"='v4';`);
      await cite('v4', 'good');
      await toReview('v4');
      await setStatus('v4', 'APPROVED');
      for (const set of [`"title"='Changed'`, `"body"='Changed',"bodySha256"=${sha('Changed')}`, `"number"=77`, `"authorId"='reviewer',"reviewerId"='author'`]) {
        await expectDbError(db.exec(`UPDATE "ContentVersion" SET ${set} WHERE "id"='v4';`), /cannot change after DRAFT|ContentVersion_reviewer_not_author/);
      }
      await db.exec(`UPDATE "ContentVersion" SET "nextReviewDueOn"=CURRENT_DATE + 365 WHERE "id"='v4';`);
    });

    it('a retired version is terminal, and only a DRAFT can be deleted', async () => {
      await db.exec(`UPDATE "ContentVersion" SET "status"='RETIRED',"retiredAt"=NOW() WHERE "id"='v4';`);
      await expectDbError(db.exec(`UPDATE "ContentVersion" SET "nextReviewDueOn"=CURRENT_DATE + 400 WHERE "id"='v4';`), /retired content version cannot change/);
      await expectDbError(db.exec(`DELETE FROM "ContentVersion" WHERE "id"='v4';`), /Only a DRAFT content version can be deleted/);
      await expectDbError(db.exec(`DELETE FROM "ContentVersion" WHERE "id"='v3';`), /Only a DRAFT content version can be deleted/);
    });

    it('citations change only on a DRAFT; deleting a draft removes its citations', async () => {
      await expectDbError(db.exec(`DELETE FROM "ContentVersionEvidence" WHERE "contentVersionId"='v3';`), /Citations can change only while the version is a DRAFT/);
      await expectDbError(cite('v3', 'unassessed'), /Citations can change only while the version is a DRAFT/);
      await version('v5');
      await cite('v5', 'good');
      await db.exec(`DELETE FROM "ContentVersion" WHERE "id"='v5';`);
      expect(await db.query(`SELECT 1 FROM "ContentVersionEvidence" WHERE "contentVersionId"='v5'`)).toEqual([]);
    });

    it('a cited source and an item with versions cannot be deleted; version numbers are unique per item', async () => {
      await expectDbError(db.exec(`DELETE FROM "EvidenceSource" WHERE "id"='good';`), /ContentVersionEvidence_evidenceSourceId_fkey/);
      await expectDbError(db.exec(`DELETE FROM "ContentItem" WHERE "id"='item1';`), /ContentVersion_contentItemId_fkey/);
      await expectDbError(db.exec(`INSERT INTO "ContentVersion" ("id","contentItemId","number","title","body","bodySha256","authorId","updatedAt") VALUES ('dup','item1',1,'t','b',${sha('b')},'author',NOW());`), /ContentVersion_contentItemId_number_key/);
      await db.exec(`DELETE FROM "EvidenceSource" WHERE "id"='to-retire';`);
    });
  });

  describe('integrity rules added by the corrective migration (acceptance audit F1 to F3)', () => {
    const STATES = ['DRAFT', 'IN_REVIEW', 'APPROVED', 'PUBLISHED', 'RETIRED'] as const;
    type State = (typeof STATES)[number];
    const LEGAL: Record<State, State[]> = {
      DRAFT: ['IN_REVIEW'],
      IN_REVIEW: ['DRAFT', 'APPROVED'],
      APPROVED: ['PUBLISHED', 'RETIRED'],
      PUBLISHED: ['RETIRED'],
      RETIRED: [],
    };
    let counter = 100;

    /** A fresh version on its own item, walked to `state` by the only legal path. */
    async function versionIn(state: State, itemId?: string) {
      counter += 1;
      const id = `m${counter}`;
      if (!itemId) {
        itemId = `item-m${counter}`;
        await db.exec(`INSERT INTO "ContentItem" ("id","key","contentClass","healthDomain","specialty","createdById") VALUES ('${itemId}','item-for-moves-${counter}','GENERAL_EDUCATION','synthetic-domain','synthetic-specialty','author');`);
      }
      await db.exec(`INSERT INTO "ContentVersion" ("id","contentItemId","number","title","body","bodySha256","authorId","updatedAt") VALUES ('${id}','${itemId}',${counter},'t','b',${sha('b')},'author',NOW());`);
      await cite(id, 'good');
      if (state !== 'DRAFT') await toReview(id);
      if (['APPROVED', 'PUBLISHED', 'RETIRED'].includes(state)) await setStatus(id, 'APPROVED');
      if (['PUBLISHED', 'RETIRED'].includes(state)) await db.exec(`UPDATE "ContentVersion" SET ${published} WHERE "id"='${id}';`);
      if (state === 'RETIRED') await db.exec(`UPDATE "ContentVersion" SET "status"='RETIRED',"retiredAt"=NOW() WHERE "id"='${id}';`);
      return id;
    }

    const move = (id: string, to: State) => {
      const sets: Record<State, string> = {
        DRAFT: `"status"='DRAFT'`,
        IN_REVIEW: `"status"='IN_REVIEW'`,
        APPROVED: `"status"='APPROVED',${review}`,
        // an approval from review carries its record (M3.2); every other move is tried bare
        PUBLISHED: published,
        RETIRED: `"status"='RETIRED',"retiredAt"=NOW()`,
      };
      const update = `UPDATE "ContentVersion" SET ${sets[to]} WHERE "id"='${id}';`;
      return to === 'APPROVED' ? approving(id, update) : db.exec(update);
    };

    it('exactly the legal status moves succeed; every other move is refused (F1)', async () => {
      await db.exec(`INSERT INTO "ContentItem" ("id","key","contentClass","healthDomain","specialty","createdById") VALUES ('item-m','item-for-moves','GENERAL_EDUCATION','synthetic-domain','synthetic-specialty','author');`);
      for (const from of STATES) {
        for (const to of STATES.filter((state) => state !== from)) {
          const id = await versionIn(from);
          if (LEGAL[from].includes(to)) {
            await move(id, to);
            expect((await db.query<{ status: string }>(`SELECT "status" FROM "ContentVersion" WHERE "id"='${id}'`))[0].status, `${from} to ${to}`).toBe(to);
          } else {
            await expectDbError(move(id, to), /status change is not allowed/);
          }
        }
      }
    });

    it('an approved version cannot be sent back, edited and approved again on its old review (probe 1)', async () => {
      const id = await versionIn('APPROVED');
      await expectDbError(move(id, 'DRAFT'), /status change is not allowed/);
      await expectDbError(db.exec(`UPDATE "ContentVersion" SET "status"='IN_REVIEW' WHERE "id"='${id}';`), /status change is not allowed/);
      const text = await db.query<{ body: string }>(`SELECT "body" FROM "ContentVersion" WHERE "id"='${id}'`);
      expect(text[0].body).toBe('b');
    });

    it('an approval stamp exists only on an approved, published or retired version', async () => {
      const id = await versionIn('IN_REVIEW');
      for (const column of ['"approvedAt"=NOW()', '"lastReviewedOn"=CURRENT_DATE', '"nextReviewDueOn"=CURRENT_DATE + 30']) {
        await expectDbError(db.exec(`UPDATE "ContentVersion" SET ${column} WHERE "id"='${id}';`), /ContentVersion_approval_stamp_only_when_approved/);
      }
      await expectDbError(db.exec(`UPDATE "ContentVersion" SET "status"='DRAFT',"approvedAt"=NOW() WHERE "id"='${id}';`), /ContentVersion_approval_stamp_only_when_approved/);
    });

    it('a version sent back for changes can be edited and goes through review again (changes requested)', async () => {
      const id = await versionIn('IN_REVIEW');
      await move(id, 'DRAFT');
      await db.exec(`UPDATE "ContentVersion" SET "body"='edited',"bodySha256"=${sha('edited')} WHERE "id"='${id}';`);
      await toReview(id);
      await setStatus(id, 'APPROVED');
    });

    it('an item is frozen once any version is past DRAFT; a different class, domain or specialty is a new item (F2, F3)', async () => {
      await db.exec(`INSERT INTO "ContentItem" ("id","key","contentClass","healthDomain","specialty","createdById") VALUES ('item-f','item-frozen','CLINICAL_CONCLUSION','synthetic-domain','synthetic-specialty','author');`);
      // An item whose versions are all drafts is still changeable.
      await versionIn('DRAFT', 'item-f');
      await db.exec(`UPDATE "ContentItem" SET "specialty"='synthetic-other' WHERE "id"='item-f';`);
      const id = await versionIn('IN_REVIEW', 'item-f');
      for (const set of [`"contentClass"='GENERAL_EDUCATION'`, `"healthDomain"='other-domain'`, `"specialty"='other-specialty'`, `"language"='fr'`, `"key"='renamed-key'`]) {
        await expectDbError(db.exec(`UPDATE "ContentItem" SET ${set} WHERE "id"='item-f';`), /content item cannot change once a version is past DRAFT/);
      }
      // The audit's probe 2: change the class, publish, change it back.
      await setStatus(id, 'APPROVED');
      await expectDbError(db.exec(`UPDATE "ContentItem" SET "contentClass"='GENERAL_EDUCATION' WHERE "id"='item-f';`), /content item cannot change once a version is past DRAFT/);
      await expectDbError(db.exec(`UPDATE "ContentVersion" SET "status"='PUBLISHED',"publishedAt"=NOW() WHERE "id"='${id}';`), /clinical conclusion is not published/);
    });

    it('the corrective migration rolls back on its own, keeping data, and re-applies', async () => {
      const marker = await versionIn('APPROVED');
      await forgetLater();
      await rollbackThrough(db, '20261206120000_governance_integrity');
      expect((await db.query(`SELECT 1 FROM pg_trigger WHERE tgname IN ('ContentVersion_transition_guard','ContentItem_freeze_guard')`)).length).toBe(0);
      expect((await db.query(`SELECT 1 FROM "ContentVersion" WHERE "id"='${marker}'`)).length).toBe(1);
      // The rollback script removes its own migration record, so deploy applies it again.
      expect(migrateDeploy(db.url).ok).toBe(true);
      expect((await db.query(`SELECT 1 FROM pg_trigger WHERE tgname IN ('ContentVersion_transition_guard','ContentItem_freeze_guard')`)).length).toBe(2);
      await expectDbError(move(marker, 'DRAFT'), /status change is not allowed/);
    }, 180_000);
  });

  describe('rollback', () => {
    it('refuses, changing nothing, while any governed row exists', async () => {
      await forgetLater();
      await expectDbError(rollback(), /Rollback refused: governance registry rows exist/);
      expect(await present()).toEqual(TABLES);
    });

    it('rolls back cleanly once empty and re-applies', async () => {
      // Synthetic rows past DRAFT are guarded against deletion, so the guards are lifted to empty the scratch database.
      await db.exec(`ALTER TABLE "ContentVersion" DISABLE TRIGGER "ContentVersion_delete_guard"; ALTER TABLE "ContentVersionEvidence" DISABLE TRIGGER "ContentVersionEvidence_guard";
                     DELETE FROM "ContentVersionEvidence"; DELETE FROM "ContentVersion"; DELETE FROM "ContentItem"; DELETE FROM "EvidenceSource";
                     ALTER TABLE "ContentVersion" ENABLE TRIGGER "ContentVersion_delete_guard"; ALTER TABLE "ContentVersionEvidence" ENABLE TRIGGER "ContentVersionEvidence_guard";`);
      await rollback();
      expect(await present()).toEqual([]);
      expect((await db.query(`SELECT 1 FROM pg_type WHERE typname IN ('ContentClass','EvidenceSourceType','EvidenceSourceStatus','EvidenceRating','ContentVersionStatus')`)).length).toBe(0);
      expect((await db.query(`SELECT 1 FROM pg_proc WHERE proname LIKE 'femme_content_%'`)).length).toBe(0);

      expect(migrateDeploy(db.url).ok).toBe(true);
      expect(await present()).toEqual(TABLES);
    }, 180_000);
  });
});
