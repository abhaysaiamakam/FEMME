import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import {
  createScratchDatabase,
  migrateDeploy,
  migrateResolveRolledBack,
  rollbackThrough,
  type ScratchDatabase,
} from './helpers/scratch-database.js';

const MIGRATION = '20261206130000_rule_registry';
const TABLES = ['RuleDefinition', 'RuleUsage', 'RuleVersion', 'RuleVersionEvidence'];

/**
 * M3.3 stage A on a scratch database through the real `prisma migrate deploy`
 * (plan §6, §7): the migration lifecycle and every database rule of GOV-030,
 * GOV-034 and CXI-045 one case at a time. All data is synthetic and no rule
 * here is a clinical rule.
 */
describe('Rule registry migration and rules (e2e)', () => {
  let db: ScratchDatabase;
  const present = async () =>
    (await db.query<{ t: string }>(`SELECT table_name AS t FROM information_schema.tables WHERE table_name = ANY($1) ORDER BY 1`, [TABLES])).map((row) => row.t);
  const rollback = async () => rollbackThrough(db, MIGRATION);
  const one = async <T>(sql: string) => (await db.query<T>(sql))[0];

  const assessed = `"reliability","relevance","applicability","assessedById","assessedAt","nextAssessmentDue"|'HIGH','MODERATE','Synthetic applicability','reviewer',NOW(),CURRENT_DATE + 365`;
  const source = (id: string, extra = '') =>
    db.exec(`INSERT INTO "EvidenceSource" ("id","type","title","publisher","publicationYear","createdById","updatedAt"${extra ? ',' + extra.split('|')[0] : ''})
             VALUES ('${id}','CLINICAL_GUIDELINE','Synthetic source','Synthetic publisher',2024,'reviewer',NOW()${extra ? ',' + extra.split('|')[1] : ''});`);
  const definition = (id: string, key: string, kind = 'RELATIONSHIP') =>
    db.exec(`INSERT INTO "RuleDefinition" ("id","key","kind","createdById") VALUES ('${id}','${key}','${kind}','author');`);

  let counter = 0;
  /** A DRAFT version with every relationship field set (synthetic text). */
  const version = (id: string, over: Record<string, string> = {}, def = 'rule1') => {
    counter += 1;
    const v: Record<string, string> = {
      ruleDefinitionId: `'${def}'`, number: String(counter), healthDomains: `ARRAY['synthetic-domain']::text[]`,
      analyticalPurpose: `'Synthetic purpose'`, requiredInputs: `ARRAY['synthetic.input']::text[]`, method: `'Synthetic method'`,
      rationale: `'Synthetic rationale'`, limitations: `'Synthetic limitations'`, authorId: `'author'`, updatedAt: 'NOW()', ...over,
    };
    const cols = Object.keys(v).map((c) => `"${c}"`).join(',');
    return db.exec(`INSERT INTO "RuleVersion" ("id",${cols}) VALUES ('${id}',${Object.values(v).join(',')});`);
  };
  const cite = (versionId: string, sourceId: string) => db.exec(`INSERT INTO "RuleVersionEvidence" ("ruleVersionId","evidenceSourceId") VALUES ('${versionId}','${sourceId}');`);
  const review = `"reviewerId"='reviewer',"approvedAt"=NOW(),"effectiveFrom"=NOW(),"lastReviewedOn"=CURRENT_DATE,"nextReviewDueOn"=CURRENT_DATE + 180`;
  const set = (id: string, sets: string) => db.exec(`UPDATE "RuleVersion" SET ${sets} WHERE "id"='${id}';`);
  const toReview = (id: string) => set(id, `"status"='IN_REVIEW'`);
  const approve = (id: string) => set(id, `"status"='APPROVED',${review}`);
  const hash = async (id: string) => (await one<{ h: string }>(`SELECT "definitionSha256" AS h FROM "RuleVersion" WHERE "id"='${id}'`)).h;

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m33_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollback();
    expect(await present()).toEqual([]);
    await db.exec(`
      INSERT INTO "StaffAccount" ("id","email","displayName","status","updatedAt") VALUES
        ('author','author@rules.test','Synthetic author','ACTIVE',NOW()),
        ('reviewer','reviewer@rules.test','Synthetic reviewer','ACTIVE',NOW());
    `);
  }, 180_000);

  afterAll(async () => {
    await db?.drop();
  });

  describe('migration lifecycle', () => {
    it('a failed deploy applies nothing and recovers with migrate resolve', async () => {
      await db.exec(`CREATE TYPE "RuleKind" AS ENUM ('X');`);
      expect(migrateDeploy(db.url).ok).toBe(false);
      expect(await present()).toEqual([]);

      await db.exec(`DROP TYPE "RuleKind";`);
      migrateResolveRolledBack(db.url, MIGRATION);
      const recovered = migrateDeploy(db.url);
      expect(recovered.ok, recovered.output).toBe(true);
      expect(await present()).toEqual(TABLES);
      await source('good', assessed);
      await source('unassessed');
      await definition('rule1', 'synthetic-rule-one');
    }, 180_000);

    it('creates every table empty: nothing is seeded (plan D10)', async () => {
      const fresh = await createScratchDatabase('femme_m33_empty');
      try {
        expect(migrateDeploy(fresh.url).ok).toBe(true);
        for (const table of TABLES) expect(await fresh.query(`SELECT 1 FROM "${table}"`)).toEqual([]);
      } finally {
        await fresh.drop();
      }
    }, 180_000);
  });

  describe('rule definitions', () => {
    it('requires a format-checked key, an unique key and a known kind', async () => {
      await expectDbError(definition('d-bad', 'Bad Key'), /RuleDefinition_key_format/);
      await expectDbError(definition('d-dup', 'synthetic-rule-one'), /RuleDefinition_key_key/);
      await expectDbError(definition('d-kind', 'synthetic-kind', 'LLM_SUGGESTION'), /invalid input value for enum/);
      for (const kind of ['THRESHOLD', 'CALCULATION_METHOD', 'RELATIONSHIP', 'SAFETY_RULE']) await definition(`d-${kind}`, `synthetic-${kind.toLowerCase().replace(/_/g, '-')}`, kind);
    });
  });

  describe('every relationship field is required and checked (CXI-045)', () => {
    it('refuses a version missing or with an empty or malformed field, one at a time', async () => {
      const bad: Array<[string, Record<string, string>, RegExp]> = [
        ['no domains', { healthDomains: `ARRAY[]::text[]` }, /RuleVersion_domains_valid/],
        ['bad domain', { healthDomains: `ARRAY['Bad Domain']::text[]` }, /RuleVersion_domains_valid/],
        ['one bad of two domains', { healthDomains: `ARRAY['pcos','Bad Domain']::text[]` }, /RuleVersion_domains_valid/],
        ['no inputs', { requiredInputs: `ARRAY[]::text[]` }, /RuleVersion_inputs_valid/],
        ['bad input', { requiredInputs: `ARRAY['Bad Input']::text[]` }, /RuleVersion_inputs_valid/],
        ['blank purpose', { analyticalPurpose: `'  '` }, /RuleVersion_text_not_blank/],
        ['blank method', { method: `''` }, /RuleVersion_text_not_blank/],
        ['blank rationale', { rationale: `'   '` }, /RuleVersion_text_not_blank/],
        ['blank limitations', { limitations: `''` }, /RuleVersion_text_not_blank/],
        ['method too long', { method: `repeat('x', 5001)` }, /RuleVersion_text_length/],
        ['rationale too long', { rationale: `repeat('x', 5001)` }, /RuleVersion_text_length/],
        ['limitations too long', { limitations: `repeat('x', 5001)` }, /RuleVersion_text_length/],
        ['parameters not an object', { parameters: `'[1,2]'::jsonb` }, /RuleVersion_parameters_valid/],
        ['parameters too large', { parameters: `jsonb_build_object('a', repeat('x', 17000))` }, /RuleVersion_parameters_valid/],
        ['number zero', { number: '0' }, /RuleVersion_number_positive/],
      ];
      let n = 0;
      for (const [label, over, pattern] of bad) {
        n += 1;
        await expectDbError(version(`bad${n}`, over), pattern).catch((error) => { throw new Error(`${label}: ${error.message}`); });
      }
      // Prisma creates list columns as nullable: an omitted or NULL list must still be refused.
      await expectDbError(db.exec(`INSERT INTO "RuleVersion" ("id","ruleDefinitionId","number","analyticalPurpose","method","rationale","limitations","authorId","updatedAt") VALUES ('nofields','rule1',50,'p','m','r','l','author',NOW());`), /RuleVersion_domains_valid/);
      await expectDbError(version('nulldomains', { healthDomains: 'NULL' }), /RuleVersion_domains_valid/);
      await expectDbError(version('nullinputs', { requiredInputs: 'NULL' }), /RuleVersion_inputs_valid/);
    });
  });

  describe('the hash is computed by the database (plan D6)', () => {
    it('ignores a client-supplied hash and is a 64-character digest', async () => {
      await version('h1', { definitionSha256: `'${'a'.repeat(64)}'` });
      const stored = await hash('h1');
      expect(stored).toMatch(/^[0-9a-f]{64}$/);
      expect(stored).not.toBe('a'.repeat(64));
    });

    it('changes with each content field, binds the kind and is the same for identical content', async () => {
      await definition('d-other', 'synthetic-other-rule', 'THRESHOLD');
      await version('h2');
      await version('h3');
      expect(await hash('h2')).toBe(await hash('h3'));
      await version('h4', {}, 'd-other');
      expect(await hash('h4')).not.toBe(await hash('h2'));
      const base = await hash('h2');
      const edits: string[] = [
        `"healthDomains"=ARRAY['other-domain']::text[]`, `"analyticalPurpose"='Changed'`, `"requiredInputs"=ARRAY['other.input']::text[]`,
        `"method"='Changed'`, `"rationale"='Changed'`, `"limitations"='Changed'`, `"parameters"='{"a":1}'::jsonb`,
      ];
      for (const edit of edits) {
        await set('h2', edit);
        expect(await hash('h2'), edit).not.toBe(base);
        await set('h2', `"healthDomains"=ARRAY['synthetic-domain']::text[],"analyticalPurpose"='Synthetic purpose',"requiredInputs"=ARRAY['synthetic.input']::text[],"method"='Synthetic method',"rationale"='Synthetic rationale',"limitations"='Synthetic limitations',"parameters"='{}'::jsonb`);
        expect(await hash('h2')).toBe(base);
      }
    });

    it('a draft whose definition kind changed gets a fresh hash when it moves to review', async () => {
      await definition('d-stale', 'synthetic-stale-rule', 'THRESHOLD');
      await version('stale1', {}, 'd-stale');
      const before = await hash('stale1');
      await db.exec(`UPDATE "RuleDefinition" SET "kind"='SAFETY_RULE' WHERE "id"='d-stale';`);
      await cite('stale1', 'good');
      await toReview('stale1');
      expect(await hash('stale1')).not.toBe(before);
    });
  });

  describe('the review lifecycle (GOV-030)', () => {
    it('a version starts as DRAFT only', async () => {
      await expectDbError(db.exec(`INSERT INTO "RuleVersion" ("id","ruleDefinitionId","number","status","analyticalPurpose","healthDomains","requiredInputs","method","rationale","limitations","authorId","updatedAt")
        VALUES ('v-apr','rule1',60,'APPROVED','p',ARRAY['d'],ARRAY['i'],'m','r','l','author',NOW());`), /starts as DRAFT/);
    });

    it('refuses approval when any review field is missing, one at a time', async () => {
      await version('r1');
      await cite('r1', 'good');
      await toReview('r1');
      const fields: Record<string, string> = {
        '"reviewerId"': `'reviewer'`, '"approvedAt"': 'NOW()', '"effectiveFrom"': 'NOW()',
        '"lastReviewedOn"': 'CURRENT_DATE', '"nextReviewDueOn"': 'CURRENT_DATE + 180',
      };
      for (const missing of Object.keys(fields)) {
        const sets = Object.entries(fields).filter(([c]) => c !== missing).map(([c, v]) => `${c}=${v}`).join(',');
        await expectDbError(set('r1', `"status"='APPROVED',${sets}`), /RuleVersion_review_complete/);
      }
    });

    it('the reviewer is never the author, and review dates are ordered', async () => {
      await expectDbError(set('r1', `"status"='APPROVED',"reviewerId"='author',"approvedAt"=NOW(),"effectiveFrom"=NOW(),"lastReviewedOn"=CURRENT_DATE,"nextReviewDueOn"=CURRENT_DATE + 1`), /RuleVersion_reviewer_not_author/);
      await expectDbError(set('r1', `"status"='APPROVED',"reviewerId"='reviewer',"approvedAt"=NOW(),"effectiveFrom"=NOW(),"lastReviewedOn"=CURRENT_DATE,"nextReviewDueOn"=CURRENT_DATE - 1`), /RuleVersion_review_dates_ordered/);
    });

    it('approval needs a cited, ACTIVE, assessed evidence source', async () => {
      await version('e0');
      await toReview('e0');
      await expectDbError(approve('e0'), /needs a cited, active, assessed evidence source/);

      await version('e1');
      await cite('e1', 'unassessed');
      await expectDbError(cite('e1', 'good').then(() => cite('e1', 'good')), /RuleVersionEvidence_pkey/);
      await toReview('e1');
      // an unassessed source alone is not enough
      await version('e2');
      await cite('e2', 'unassessed');
      await toReview('e2');
      await expectDbError(approve('e2'), /needs a cited, active, assessed evidence source/);

      // a source retired after it was cited no longer backs approval
      await source('retire-later', assessed);
      await version('e3');
      await cite('e3', 'retire-later');
      await db.exec(`UPDATE "EvidenceSource" SET "status"='RETIRED',"retiredAt"=NOW(),"retiredById"='reviewer',"retiredReason"='Synthetic retirement' WHERE "id"='retire-later';`);
      await toReview('e3');
      await expectDbError(approve('e3'), /needs a cited, active, assessed evidence source/);

      await approve('r1');
    });

    it('the definition is immutable after DRAFT, but a DRAFT can be edited', async () => {
      await version('i1');
      await set('i1', `"method"='Edited draft method'`);
      await cite('i1', 'good');
      await toReview('i1');
      const edits = [`"method"='Changed'`, `"rationale"='Changed'`, `"limitations"='Changed'`, `"analyticalPurpose"='Changed'`, `"healthDomains"=ARRAY['other']::text[]`,
        `"requiredInputs"=ARRAY['other.input']::text[]`, `"parameters"='{"a":1}'::jsonb`, `"number"=77`, `"authorId"='reviewer'`, `"ruleDefinitionId"='d-other'`];
      for (const edit of edits) await expectDbError(set('i1', edit), /cannot change after DRAFT/);
      // A same-kind definition has the same hash input, so only the explicit rule stops moving a reviewed version to it.
      await definition('d-same-kind', 'synthetic-same-kind-rule');
      await expectDbError(set('i1', `"ruleDefinitionId"='d-same-kind'`), /cannot change after DRAFT/);
      await approve('i1');
      for (const edit of edits.slice(0, 3)) await expectDbError(set('i1', edit), /cannot change after DRAFT/);
      await set('i1', `"nextReviewDueOn"=CURRENT_DATE + 365`);
    });

    it('requesting changes sends it back to DRAFT unchanged; it can then be edited and re-reviewed', async () => {
      await version('c1');
      await cite('c1', 'good');
      await toReview('c1');
      await expectDbError(set('c1', `"status"='DRAFT',"method"='Edited in the same step'`), /cannot change after DRAFT/);
      await set('c1', `"status"='DRAFT'`);
      await set('c1', `"method"='Edited after changes were requested'`);
      await toReview('c1');
      await approve('c1');
    });

    it('an approval stamp exists only on an approved or retired version', async () => {
      await version('s1');
      await cite('s1', 'good');
      await toReview('s1');
      for (const column of ['"approvedAt"=NOW()', '"effectiveFrom"=NOW()', '"lastReviewedOn"=CURRENT_DATE', '"nextReviewDueOn"=CURRENT_DATE + 30']) {
        await expectDbError(set('s1', column), /RuleVersion_approval_stamp_only_when_approved/);
      }
      await expectDbError(set('s1', `"status"='DRAFT',"approvedAt"=NOW()`), /RuleVersion_approval_stamp_only_when_approved/);
    });

    it('retiring needs a date and a reason; a retired version is terminal', async () => {
      await version('t1');
      await cite('t1', 'good');
      await toReview('t1');
      await approve('t1');
      await expectDbError(set('t1', `"status"='RETIRED'`), /RuleVersion_retired_complete/);
      await expectDbError(set('t1', `"status"='RETIRED',"retiredAt"=NOW(),"retiredReason"='  '`), /RuleVersion_retired_complete/);
      await expectDbError(set('t1', `"retiredReason"='stray'`), /RuleVersion_retired_complete/);
      await set('t1', `"status"='RETIRED',"retiredAt"=NOW(),"retiredReason"='Superseded (synthetic)'`);
      await expectDbError(set('t1', `"nextReviewDueOn"=CURRENT_DATE + 400`), /retired rule version cannot change/);
      await expectDbError(set('t1', `"status"='APPROVED'`), /status change is not allowed/);
    });
  });

  describe('forward-only status: exactly the legal moves succeed (GOV-030)', () => {
    const STATES = ['DRAFT', 'IN_REVIEW', 'APPROVED', 'RETIRED'] as const;
    type State = (typeof STATES)[number];
    const LEGAL: Record<State, State[]> = { DRAFT: ['IN_REVIEW'], IN_REVIEW: ['DRAFT', 'APPROVED'], APPROVED: ['RETIRED'], RETIRED: [] };
    let n = 200;

    async function versionIn(state: State) {
      n += 1;
      const id = `m${n}`;
      await version(id);
      await cite(id, 'good');
      if (state !== 'DRAFT') await toReview(id);
      if (state === 'APPROVED' || state === 'RETIRED') await approve(id);
      if (state === 'RETIRED') await set(id, `"status"='RETIRED',"retiredAt"=NOW(),"retiredReason"='Synthetic'`);
      return id;
    }
    const move = (id: string, to: State) => {
      const sets: Record<State, string> = {
        DRAFT: `"status"='DRAFT'`, IN_REVIEW: `"status"='IN_REVIEW'`, APPROVED: `"status"='APPROVED',${review}`,
        RETIRED: `"status"='RETIRED',"retiredAt"=NOW(),"retiredReason"='Synthetic'`,
      };
      return set(id, sets[to]);
    };

    it('checks every ordered pair of different states', async () => {
      for (const from of STATES) {
        for (const to of STATES.filter((s) => s !== from)) {
          const id = await versionIn(from);
          if (LEGAL[from].includes(to)) {
            await move(id, to);
            expect((await one<{ status: string }>(`SELECT "status" FROM "RuleVersion" WHERE "id"='${id}'`)).status, `${from} to ${to}`).toBe(to);
          } else {
            await expectDbError(move(id, to), /status change is not allowed/);
          }
        }
      }
    });

    it('an approved version cannot be sent back, edited and approved again on its old review', async () => {
      const id = await versionIn('APPROVED');
      await expectDbError(move(id, 'DRAFT'), /status change is not allowed/);
      await expectDbError(set(id, `"status"='IN_REVIEW'`), /status change is not allowed/);
      expect((await one<{ method: string }>(`SELECT "method" FROM "RuleVersion" WHERE "id"='${id}'`)).method).toBe('Synthetic method');
    });
  });

  describe('identity, deletion, citations and history', () => {
    it('a rule definition is frozen once any version is past DRAFT; drafts-only definitions stay changeable', async () => {
      await definition('d-freeze', 'synthetic-freeze-rule', 'THRESHOLD');
      await version('f0', {}, 'd-freeze');
      await db.exec(`UPDATE "RuleDefinition" SET "key"='synthetic-freeze-renamed' WHERE "id"='d-freeze';`);
      await cite('f0', 'good');
      await toReview('f0');
      for (const sets of [`"key"='another-key'`, `"kind"='SAFETY_RULE'`]) {
        await expectDbError(db.exec(`UPDATE "RuleDefinition" SET ${sets} WHERE "id"='d-freeze';`), /rule definition cannot change once a version is past DRAFT/);
      }
    });

    it('only a DRAFT can be deleted; a draft takes its citations with it', async () => {
      await version('x1');
      await cite('x1', 'good');
      await db.exec(`DELETE FROM "RuleVersion" WHERE "id"='x1';`);
      expect(await db.query(`SELECT 1 FROM "RuleVersionEvidence" WHERE "ruleVersionId"='x1'`)).toEqual([]);
      await expectDbError(db.exec(`DELETE FROM "RuleVersion" WHERE "id"='r1';`), /Only a DRAFT rule version can be deleted/);
    });

    it('citations change only on a DRAFT, and only to an ACTIVE source', async () => {
      await expectDbError(db.exec(`DELETE FROM "RuleVersionEvidence" WHERE "ruleVersionId"='r1';`), /Citations can change only while the rule version is a DRAFT/);
      await expectDbError(cite('r1', 'unassessed'), /Citations can change only while the rule version is a DRAFT/);
      await version('x2');
      await expectDbError(cite('x2', 'retire-later'), /Only an ACTIVE evidence source can be cited by a rule version/);
      await expectDbError(cite('x2', 'no-such-source'), /Only an ACTIVE evidence source can be cited by a rule version/);
    });

    it('a cited source, a definition with versions and a version with usage cannot be deleted; numbers are unique per rule', async () => {
      await expectDbError(db.exec(`DELETE FROM "EvidenceSource" WHERE "id"='good';`), /RuleVersionEvidence_evidenceSourceId_fkey/);
      await expectDbError(db.exec(`DELETE FROM "RuleDefinition" WHERE "id"='rule1';`), /RuleVersion_ruleDefinitionId_fkey/);
      const taken = (await one<{ number: number }>(`SELECT "number" FROM "RuleVersion" WHERE "id"='r1'`)).number;
      await expectDbError(version('dup', { number: String(taken) }), /RuleVersion_ruleDefinitionId_number_key/);
    });
  });

  describe('the usage index (GOV-034)', () => {
    it('records only approved or retired versions, once per consumer, and is append-only', async () => {
      const use = (versionId: string, ref = 'module:synthetic', type = 'MODULE_DECLARATION') =>
        db.exec(`INSERT INTO "RuleUsage" ("id","ruleVersionId","consumerType","consumerRef") VALUES (gen_random_uuid()::text,'${versionId}','${type}','${ref}');`);
      await expectDbError(use('h1'), /Only an approved or retired rule version can be used/);
      await version('u-draft');
      await expectDbError(use('u-draft'), /Only an approved or retired rule version can be used/);
      await expectDbError(use('no-such-version'), /Only an approved or retired rule version can be used/);
      await use('r1');
      await use('t1', 'module:historic');
      await expectDbError(use('r1'), /RuleUsage_ruleVersionId_consumerType_consumerRef_key/);
      await expectDbError(use('r1', '   '), /RuleUsage_ref_not_blank/);
      await use('r1', 'module:synthetic', 'FINDING');
      await expectDbError(db.exec(`UPDATE "RuleUsage" SET "consumerRef"='changed';`), /append-only/);
      await expectDbError(db.exec(`DELETE FROM "RuleUsage";`), /append-only/);
      await expectDbError(db.exec(`DELETE FROM "RuleVersion" WHERE "id"='r1';`), /Only a DRAFT rule version can be deleted/);
    });
  });

  describe('rollback', () => {
    it('refuses, changing nothing, while any rule row exists', async () => {
      // the later M3.2 migration refuses first while it holds source history; emptied so that this refusal is tested
      await db.exec(`TRUNCATE "ContentReview", "ContentVersionRule", "EvidenceSourceRevision";`);
      await expectDbError(rollback(), /Rollback refused: rule registry rows exist/);
      expect(await present()).toEqual(TABLES);
    });

    it('rolls back cleanly once empty and re-applies', async () => {
      // Rows past DRAFT, usage and citations are guarded, so the guards are lifted to empty the scratch database.
      await db.exec(`ALTER TABLE "RuleUsage" DISABLE TRIGGER "RuleUsage_guard"; ALTER TABLE "RuleVersion" DISABLE TRIGGER "RuleVersion_delete_guard"; ALTER TABLE "RuleVersionEvidence" DISABLE TRIGGER "RuleVersionEvidence_guard";
                     DELETE FROM "RuleUsage"; DELETE FROM "RuleVersionEvidence"; DELETE FROM "RuleVersion"; DELETE FROM "RuleDefinition";
                     ALTER TABLE "RuleUsage" ENABLE TRIGGER "RuleUsage_guard"; ALTER TABLE "RuleVersion" ENABLE TRIGGER "RuleVersion_delete_guard"; ALTER TABLE "RuleVersionEvidence" ENABLE TRIGGER "RuleVersionEvidence_guard";`);
      await rollback();
      expect(await present()).toEqual([]);
      expect((await db.query(`SELECT 1 FROM pg_proc WHERE proname LIKE 'femme_rule_%'`)).length).toBe(0);
      const again = migrateDeploy(db.url);
      expect(again.ok, again.output).toBe(true);
      expect(await present()).toEqual(TABLES);
    }, 180_000);
  });
});
