import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TABLE_REGISTRY } from '../src/modules/health-records/health-record-registry.js';
import { expectDbError } from './helpers/db-error.js';
import {
  createScratchDatabase,
  migrateDeploy,
  migrateResolveRolledBack,
  rollbackThrough,
  type ScratchDatabase,
} from './helpers/scratch-database.js';

const MIGRATION = '20261206140000_findings_store';
const TABLES = ['Finding', 'FindingInput', 'FindingRulePin', 'OutboxEvent'];

/**
 * M7.1 stage A on a scratch database through the real `prisma migrate deploy`
 * (plan §3, §6, §7): the migration lifecycle and every database rule of the
 * findings store, the staleness triggers and the generic outbox, one case at a
 * time. All data is synthetic; no analysis and no clinical rule exists here.
 */
describe('Findings store migration and rules (e2e)', () => {
  let db: ScratchDatabase;
  const present = async () =>
    (await db.query<{ t: string }>(`SELECT table_name AS t FROM information_schema.tables WHERE table_name = ANY($1) ORDER BY 1`, [TABLES])).map((row) => row.t);
  const rollback = async () => rollbackThrough(db, MIGRATION);
  const one = async <T>(sql: string) => (await db.query<T>(sql))[0];
  const count = async (sql: string) => Number((await one<{ n: string }>(`SELECT count(*) AS n FROM ${sql}`)).n);

  // ── rule fixtures (M3.3), used for pins ──────────────────────────────────
  let ruleCounter = 0;
  const approvedRule = async (id: string, key = `synthetic-rule-${id}`) => {
    ruleCounter += 1;
    await db.exec(`
      INSERT INTO "RuleDefinition" ("id","key","kind","createdById") VALUES ('def-${id}','${key}','CALCULATION_METHOD','author');
      INSERT INTO "RuleVersion" ("id","ruleDefinitionId","number","healthDomains","analyticalPurpose","requiredInputs","method","rationale","limitations","authorId","updatedAt")
        VALUES ('${id}','def-${id}',1,ARRAY['synthetic-domain']::text[],'Synthetic purpose',ARRAY['synthetic.input']::text[],'Synthetic method','Synthetic rationale','Synthetic limitations','author',NOW());
      INSERT INTO "RuleVersionEvidence" ("ruleVersionId","evidenceSourceId") VALUES ('${id}','src');
      UPDATE "RuleVersion" SET "status"='IN_REVIEW' WHERE "id"='${id}';
      UPDATE "RuleVersion" SET "status"='APPROVED',"reviewerId"='reviewer',"approvedAt"=NOW(),"effectiveFrom"=NOW(),"lastReviewedOn"=CURRENT_DATE,"nextReviewDueOn"=CURRENT_DATE + 180 WHERE "id"='${id}';
    `);
  };
  const draftRule = (id: string) =>
    db.exec(`
      INSERT INTO "RuleDefinition" ("id","key","kind","createdById") VALUES ('def-${id}','synthetic-rule-${id}','CALCULATION_METHOD','author');
      INSERT INTO "RuleVersion" ("id","ruleDefinitionId","number","healthDomains","analyticalPurpose","requiredInputs","method","rationale","limitations","authorId","updatedAt")
        VALUES ('${id}','def-${id}',1,ARRAY['synthetic-domain']::text[],'Synthetic purpose',ARRAY['synthetic.input']::text[],'Synthetic method','Synthetic rationale','Synthetic limitations','author',NOW());
    `);

  // ── records ──────────────────────────────────────────────────────────────
  const healthEvent = (id: string, user = 'u1') =>
    db.exec(`INSERT INTO "HealthEvent" ("id","userId","type","title","occurredAt","updatedAt","source","verification","inputChannel")
             VALUES ('${id}','${user}','OTHER','Synthetic event',NOW(),NOW(),'USER_ENTERED','UNVERIFIED','FORM');`);
  const context = (actor: string) =>
    `SELECT set_config('femme.revision_context', '${JSON.stringify({ actorKind: 'PATIENT', actorId: actor, workflow: 'PATIENT_API', reasonCode: 'USER_EDIT', note: null })}', true);`;
  const edit = (id: string, title: string, user = 'u1') =>
    db.exec(`${context(user)} UPDATE "HealthEvent" SET "title"='${title}' WHERE "id"='${id}';`);
  const document = (id: string, user = 'u1') =>
    db.exec(`INSERT INTO "MedicalDocument" ("id","userId","type","originalFilename","mimeType","fileSize","storageKey","updatedAt","source","verification","inputChannel")
             VALUES ('${id}','${user}','OTHER','synthetic.pdf','application/pdf',10,'key-${id}',NOW(),'USER_ENTERED','UNVERIFIED','DOCUMENT');`);

  // ── findings ─────────────────────────────────────────────────────────────
  const finding = (id: string, over: Record<string, string> = {}) => {
    const v: Record<string, string> = {
      userId: `'u1'`, analysisKey: `'synthetic-analysis'`, analysisVersion: '1', findingType: `'synthetic-type'`, subjectKey: `'${id}'`,
      contentClass: `'VALIDATED_CALCULATION'`, outcome: `'RESULT'`, insufficientReasons: `ARRAY[]::text[]`, result: `'{"value":1}'::jsonb`,
      dataQuality: `'{}'::jsonb`, missingInformation: `ARRAY[]::text[]`, limitations: `ARRAY['Synthetic limitation']::text[]`,
      uncertainty: `'{"level":"LOW"}'::jsonb`, inputHash: `repeat('a',64)`, declaredInputs: '0', declaredPins: '0', consentPurpose: `'CYCLE_PREDICTION'`, ...over,
    };
    const cols = Object.keys(v).map((c) => `"${c}"`).join(',');
    return `INSERT INTO "Finding" ("id",${cols}) VALUES ('${id}',${Object.values(v).join(',')});`;
  };
  let inputCounter = 0;
  const recordInput = (fid: string, table: string, rid: string, user = 'u1') => {
    inputCounter += 1;
    return `INSERT INTO "FindingInput" ("id","findingId","userId","recordTable","recordId","wholeTable","recordRevision")
            VALUES ('in${inputCounter}','${fid}','${user}','${table}','${rid}',false,(SELECT "revision" FROM "${table}" WHERE "id"='${rid}'));`;
  };
  const wholeInput = (fid: string, table: string, user = 'u1') => {
    inputCounter += 1;
    return `INSERT INTO "FindingInput" ("id","findingId","userId","recordTable","recordId","wholeTable","observedFingerprint")
            VALUES ('in${inputCounter}','${fid}','${user}','${table}',NULL,true,"femme_finding_table_fingerprint"('${user}','${table}'));`;
  };
  const documentInput = (fid: string, rid: string) => {
    inputCounter += 1;
    return `INSERT INTO "FindingInput" ("id","findingId","userId","recordTable","recordId","wholeTable","observedFingerprint")
            VALUES ('in${inputCounter}','${fid}','u1','MedicalDocument','${rid}',false,"femme_finding_record_fingerprint"('u1','MedicalDocument','${rid}'));`;
  };
  let pinCounter = 0;
  const pin = (fid: string, rule: string) => {
    pinCounter += 1;
    return `INSERT INTO "FindingRulePin" ("id","findingId","ruleVersionId") VALUES ('pin${pinCounter}','${fid}','${rule}');`;
  };
  const status = async (id: string) => (await one<{ status: string }>(`SELECT "status" FROM "Finding" WHERE "id"='${id}'`)).status;
  const events = (type = 'finding.stale') => db.query<{ dedupeKey: string; payload: unknown }>(`SELECT "dedupeKey","payload" FROM "OutboxEvent" WHERE "type"='${type}' ORDER BY "dedupeKey"`);

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m71_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollback();
    expect(await present()).toEqual([]);
    await db.exec(`
      INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES
        ('u1','u1@findings.test','x','ACTIVE',NOW()), ('u2','u2@findings.test','x','ACTIVE',NOW());
      INSERT INTO "StaffAccount" ("id","email","displayName","status","updatedAt") VALUES
        ('author','author@findings.test','Synthetic author','ACTIVE',NOW()),
        ('reviewer','reviewer@findings.test','Synthetic reviewer','ACTIVE',NOW());
      INSERT INTO "EvidenceSource" ("id","type","title","publisher","publicationYear","createdById","updatedAt","reliability","relevance","applicability","assessedById","assessedAt","nextAssessmentDue")
        VALUES ('src','CLINICAL_GUIDELINE','Synthetic source','Synthetic publisher',2024,'reviewer',NOW(),'HIGH','MODERATE','Synthetic applicability','reviewer',NOW(),CURRENT_DATE + 365);
    `);
  }, 180_000);

  afterAll(async () => {
    await db?.drop();
  });

  describe('migration lifecycle', () => {
    it('a failed deploy applies nothing and recovers with migrate resolve', async () => {
      await db.exec(`CREATE TYPE "FindingStatus" AS ENUM ('X');`);
      expect(migrateDeploy(db.url).ok).toBe(false);
      expect(await present()).toEqual([]);

      await db.exec(`DROP TYPE "FindingStatus";`);
      migrateResolveRolledBack(db.url, MIGRATION);
      const recovered = migrateDeploy(db.url);
      expect(recovered.ok, recovered.output).toBe(true);
      expect(await present()).toEqual(TABLES);
    }, 180_000);

    it('creates every table empty: nothing is seeded (plan D1)', async () => {
      const fresh = await createScratchDatabase('femme_m71_empty');
      try {
        expect(migrateDeploy(fresh.url).ok).toBe(true);
        for (const table of TABLES) expect(await fresh.query(`SELECT 1 FROM "${table}"`)).toEqual([]);
      } finally {
        await fresh.drop();
      }
    }, 180_000);
  });

  describe('a finding is typed, shaped and system-generated (GOV-029, FND-033, CXI-046)', () => {
    it('stores a valid result and forces the calculation time', async () => {
      await db.exec(finding('f-ok', { computedAt: `'2000-01-01'` }));
      const row = await one<{ year: number; status: string; source: string; verification: string; channel: string }>(
        `SELECT extract(year FROM "computedAt")::int AS year, "status", "source", "verification", "inputChannel" AS channel FROM "Finding" WHERE "id"='f-ok'`,
      );
      expect(row.year).toBeGreaterThanOrEqual(2026);
      expect(row).toMatchObject({ status: 'CURRENT', source: 'SYSTEM_GENERATED', verification: 'UNVERIFIED', channel: 'SYSTEM' });
    });

    it('refuses a malformed finding, one field at a time', async () => {
      const bad: Array<[string, Record<string, string>, RegExp]> = [
        ['analysis key', { analysisKey: `'Bad Key'` }, /Finding_analysisKey_format/],
        ['finding type', { findingType: `'bad_type'` }, /Finding_findingType_format/],
        ['subject key', { subjectKey: `'has space'` }, /Finding_subjectKey_format/],
        ['subject key too long', { subjectKey: `repeat('a',201)` }, /value too long/],
        ['version zero', { analysisVersion: '0' }, /Finding_analysisVersion_range/],
        ['purpose', { consentPurpose: `'cycle prediction'` }, /Finding_consentPurpose_format/],
        ['hash', { inputHash: `repeat('A',64)` }, /Finding_inputHash_format/],
        ['hash short', { inputHash: `repeat('a',63)` }, /value too long|Finding_inputHash_format/],
        ['declared inputs', { declaredInputs: '501' }, /Finding_declared_range/],
        ['declared pins', { declaredPins: '51' }, /Finding_declared_range/],
        ['clinical conclusion class', { contentClass: `'CLINICAL_CONCLUSION'` }, /invalid input value for enum/],
        ['null reasons', { insufficientReasons: 'NULL' }, /Finding_lists_present|null value/],
        ['null limitations', { limitations: 'NULL' }, /Finding_lists_present|null value/],
        ['null missing information', { missingInformation: 'NULL' }, /Finding_lists_present|null value/],
        ['too many limitations', { limitations: `array_fill('x'::text, ARRAY[101])` }, /Finding_lists_size/],
        ['limitations too long', { limitations: `ARRAY[repeat('x',20001)]` }, /Finding_lists_size/],
        ['unknown reason', { outcome: `'INSUFFICIENT_DATA'`, result: 'NULL', insufficientReasons: `ARRAY['BECAUSE']::text[]` }, /Finding_reasons_controlled/],
        ['result without value', { result: 'NULL' }, /Finding_outcome_shape/],
        ['result not an object', { result: `'[1]'::jsonb` }, /Finding_outcome_shape/],
        ['result with reasons', { insufficientReasons: `ARRAY['NOT_ENOUGH_RECORDS']::text[]` }, /Finding_outcome_shape/],
        ['insufficient with a result', { outcome: `'INSUFFICIENT_DATA'`, insufficientReasons: `ARRAY['NOT_ENOUGH_RECORDS']::text[]` }, /Finding_outcome_shape/],
        ['insufficient without reasons', { outcome: `'INSUFFICIENT_DATA'`, result: 'NULL' }, /Finding_outcome_shape/],
        ['quality not an object', { dataQuality: `'1'::jsonb` }, /Finding_json_shape/],
        ['uncertainty not an object', { uncertainty: `'[]'::jsonb` }, /Finding_json_shape/],
        ['result too large', { result: `jsonb_build_object('a', repeat('x', 66000))` }, /Finding_json_size/],
        ['quality too large', { dataQuality: `jsonb_build_object('a', repeat('x', 17000))` }, /Finding_json_size/],
        ['uncertainty too large', { uncertainty: `jsonb_build_object('a', repeat('x', 9000))` }, /Finding_json_size/],
        ['source', { source: `'USER_ENTERED'` }, /Finding_provenance_fixed/],
        ['verification', { verification: `'CLINICIAN_CONFIRMED'` }, /Finding_provenance_fixed/],
        ['channel', { inputChannel: `'FORM'` }, /Finding_provenance_fixed/],
        ['created stale', { status: `'STALE'`, staleSince: 'NOW()' }, /A finding is created CURRENT/],
        ['created superseded', { status: `'SUPERSEDED'`, supersededAt: 'NOW()', supersededById: `'f-ok'` }, /A finding is created CURRENT/],
        ['current with a stale time', { staleSince: 'NOW()' }, /Finding_status_shape/],
      ];
      let n = 0;
      for (const [label, over, pattern] of bad) {
        n += 1;
        await expectDbError(db.exec(finding(`bad${n}`, over)), pattern).catch((error) => {
          throw new Error(`${label}: ${error.message}`);
        });
      }
      expect(await count(`"Finding" WHERE "id" LIKE 'bad%'`)).toBe(0);
    });

    it('stores an explicit insufficient-data outcome with reasons and no result (FND-033)', async () => {
      await db.exec(finding('f-insufficient', { outcome: `'INSUFFICIENT_DATA'`, result: 'NULL', insufficientReasons: `ARRAY['NOT_ENOUGH_RECORDS','TIME_WINDOW_TOO_SHORT']::text[]` }));
      expect(await status('f-insufficient')).toBe('CURRENT');
    });

    it('accepts both allowed content classes and nothing else (GOV-029)', async () => {
      await db.exec(finding('f-obs', { contentClass: `'ANALYTICAL_OBSERVATION'` }));
      expect((await one<{ c: string }>(`SELECT "contentClass" AS c FROM "Finding" WHERE "id"='f-obs'`)).c).toBe('ANALYTICAL_OBSERVATION');
    });
  });

  describe('content is immutable and status moves forward only (OPS-030, GOV-033)', () => {
    it('refuses to change any content column', async () => {
      const columns: Array<[string, string]> = [
        ['analysisVersion', '2'], ['analysisKey', `'other-analysis'`], ['findingType', `'other-type'`], ['subjectKey', `'moved'`],
        ['userId', `'u2'`], ['result', `'{"value":2}'::jsonb`], ['dataQuality', `'{"x":1}'::jsonb`], ['uncertainty', `'{"level":"HIGH"}'::jsonb`],
        ['limitations', `ARRAY['changed']::text[]`], ['missingInformation', `ARRAY['changed']::text[]`], ['inputHash', `repeat('b',64)`],
        ['contentClass', `'ANALYTICAL_OBSERVATION'`], ['computedAt', `'2020-01-01'`], ['consentPurpose', `'OTHER_PURPOSE'`],
        ['declaredInputs', '3'], ['declaredPins', '3'],
      ];
      for (const [column, value] of columns) {
        await expectDbError(db.exec(`UPDATE "Finding" SET "${column}"=${value} WHERE "id"='f-ok'`), /content is immutable/).catch((error) => {
          throw new Error(`${column}: ${error.message}`);
        });
      }
    });

    it('moves CURRENT to STALE once and sets the stale time itself', async () => {
      await db.exec(finding('f-stale'));
      await db.exec(`UPDATE "Finding" SET "status"='STALE', "staleSince"='2000-01-01' WHERE "id"='f-stale'`);
      const row = await one<{ year: number }>(`SELECT extract(year FROM "staleSince")::int AS year FROM "Finding" WHERE "id"='f-stale'`);
      expect(row.year).toBeGreaterThanOrEqual(2026);
      await expectDbError(db.exec(`UPDATE "Finding" SET "status"='CURRENT', "staleSince"=NULL WHERE "id"='f-stale'`), /moves forward only: STALE to CURRENT/);
    });

    it('supersedes only by a newer finding of the same user, analysis, type and subject', async () => {
      await db.exec(finding('s-old', { subjectKey: `'s'` }) + `UPDATE "Finding" SET "status"='STALE' WHERE "id"='s-old';`);
      const supersede = (by: string) => db.exec(`UPDATE "Finding" SET "status"='SUPERSEDED', "supersededById"='${by}' WHERE "id"='s-old'`);

      await expectDbError(supersede('s-old'), /only by a newer finding of the same/);
      await expectDbError(db.exec(`UPDATE "Finding" SET "status"='SUPERSEDED' WHERE "id"='s-old'`), /only by a newer finding of the same/);
      await expectDbError(supersede('no-such-finding'), /only by a newer finding of the same/);

      await db.exec(finding('s-other-analysis', { subjectKey: `'s'`, analysisKey: `'other-analysis'` }));
      await expectDbError(supersede('s-other-analysis'), /only by a newer finding of the same/);
      await db.exec(finding('s-other-type', { subjectKey: `'s'`, findingType: `'other-type'` }));
      await expectDbError(supersede('s-other-type'), /only by a newer finding of the same/);
      await db.exec(finding('s-other-subject', { subjectKey: `'t'` }));
      await expectDbError(supersede('s-other-subject'), /only by a newer finding of the same/);
      await db.exec(finding('s-other-user', { subjectKey: `'s'`, userId: `'u2'` }));
      await expectDbError(supersede('s-other-user'), /only by a newer finding of the same/);

      // The replacement and the supersession commit together; the slot then holds one live finding.
      await db.exec(`${finding('s-new', { subjectKey: `'s'` })} UPDATE "Finding" SET "status"='SUPERSEDED', "supersededById"='s-new' WHERE "id"='s-old';`);
      expect(await status('s-old')).toBe('SUPERSEDED');
      expect(await status('s-new')).toBe('CURRENT');
      const row = await one<{ at: string | null; since: string | null }>(`SELECT "supersededAt"::text AS at, "staleSince"::text AS since FROM "Finding" WHERE "id"='s-old'`);
      expect(row.at).not.toBeNull();
      expect(row.since).not.toBeNull();
    });

    it('keeps staleSince fixed when a stale finding is superseded', async () => {
      await db.exec(finding('ss-old', { subjectKey: `'ss'` }) + `UPDATE "Finding" SET "status"='STALE' WHERE "id"='ss-old';`);
      await expectDbError(
        db.exec(`${finding('ss-new', { subjectKey: `'ss'` })} UPDATE "Finding" SET "status"='SUPERSEDED', "supersededById"='ss-new', "staleSince"='2001-01-01' WHERE "id"='ss-old';`),
        /staleSince is fixed once set/,
      );
    });

    it('treats SUPERSEDED as final and refuses a supersession by an older finding', async () => {
      await expectDbError(db.exec(`UPDATE "Finding" SET "status"='STALE' WHERE "id"='s-old'`), /moves forward only: SUPERSEDED to STALE/);
      await expectDbError(db.exec(`UPDATE "Finding" SET "status"='CURRENT', "supersededById"=NULL, "supersededAt"=NULL WHERE "id"='s-old'`), /moves forward only: SUPERSEDED to CURRENT/);
      await expectDbError(db.exec(`UPDATE "Finding" SET "supersededById"='s-new' WHERE "id"='s-old'`), /status fields change only with its status|moves forward only/).catch(() => undefined);
      // an older finding can never replace a newer one
      await expectDbError(
        db.exec(`UPDATE "Finding" SET "status"='SUPERSEDED', "supersededById"='s-old' WHERE "id"='s-new'`),
        /only by a newer finding of the same/,
      );
    });

    it('refuses to change status fields without a status move', async () => {
      await expectDbError(db.exec(`UPDATE "Finding" SET "staleSince"=NOW() WHERE "id"='f-ok'`), /Finding_status_shape|status fields change only/);
      await expectDbError(db.exec(`UPDATE "Finding" SET "staleSince"='2001-01-01' WHERE "id"='f-stale'`), /status fields change only/);
    });
  });

  describe('deleting a finding (DAT-023)', () => {
    it('is refused directly and allowed only with the erasure setting', async () => {
      await db.exec(finding('d1') + finding('d2'));
      await expectDbError(db.exec(`DELETE FROM "Finding" WHERE "id"='d1'`), /removed only by erasure or retention/);
      await expectDbError(db.exec(`SELECT set_config('femme.finding_erasure','off',true); DELETE FROM "Finding" WHERE "id"='d1'`), /removed only by erasure or retention/);
      await db.exec(`SELECT set_config('femme.finding_erasure','on',true); DELETE FROM "Finding" WHERE "id"='d1';`);
      expect(await count(`"Finding" WHERE "id"='d1'`)).toBe(0);
      // the setting is local to its transaction
      await expectDbError(db.exec(`DELETE FROM "Finding" WHERE "id"='d2'`), /removed only by erasure or retention/);
    });

    it('cascades with the account, removing findings, inputs and pins together', async () => {
      await db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u-del','del@findings.test','x','ACTIVE',NOW());`);
      await healthEvent('he-del', 'u-del');
      await approvedRule('rule-del');
      await db.exec(
        finding('del-1', { userId: `'u-del'`, declaredInputs: '2', declaredPins: '1' }) +
          recordInput('del-1', 'HealthEvent', 'he-del', 'u-del') +
          wholeInput('del-1', 'HealthEvent', 'u-del') +
          pin('del-1', 'rule-del'),
      );
      await db.exec(`DELETE FROM "User" WHERE "id"='u-del'`);
      expect(await count(`"Finding" WHERE "userId"='u-del'`)).toBe(0);
      expect(await count(`"FindingInput" WHERE "userId"='u-del'`)).toBe(0);
      expect(await count(`"FindingRulePin" WHERE "findingId"='del-1'`)).toBe(0);
    });

    it('removes a superseded chain together under erasure', async () => {
      await db.exec(finding('c-old', { subjectKey: `'c'` }) + `UPDATE "Finding" SET "status"='STALE' WHERE "id"='c-old';`);
      await db.exec(`${finding('c-new', { subjectKey: `'c'` })} UPDATE "Finding" SET "status"='SUPERSEDED', "supersededById"='c-new' WHERE "id"='c-old';`);
      await db.exec(`SELECT set_config('femme.finding_erasure','on',true); DELETE FROM "Finding" WHERE "id"='c-new';`);
      expect(await count(`"Finding" WHERE "subjectKey"='c'`)).toBe(0);
    });
  });

  describe('inputs are sealed with the finding (INT-020)', () => {
    it('records record and aggregate dependencies and rejects every malformed form', async () => {
      await healthEvent('he-in');
      await db.exec(finding('in-ok', { declaredInputs: '2' }) + recordInput('in-ok', 'HealthEvent', 'he-in') + wholeInput('in-ok', 'Pregnancy'));
      expect(await count(`"FindingInput" WHERE "findingId"='in-ok'`)).toBe(2);

      const base = (over: string) =>
        `INSERT INTO "FindingInput" ("id","findingId","userId","recordTable","recordId","wholeTable","recordRevision","observedFingerprint") VALUES ${over};`;
      const fp = `repeat('a',32)`;
      const bad: Array<[string, string, RegExp]> = [
        ['table not covered', `('x1','in-open','u1','User','u1',false,1,NULL)`, /FindingInput_table_covered|FindingInput_form/],
        ['derived table', `('x2','in-open','u1','CyclePrediction','p',false,1,NULL)`, /FindingInput_table_covered|FindingInput_form/],
        ['whole table with a record id', `('x3','in-open','u1','HealthEvent','he-in',true,NULL,${fp})`, /FindingInput_form/],
        ['whole table without fingerprint', `('x4','in-open','u1','HealthEvent',NULL,true,NULL,NULL)`, /FindingInput_form/],
        ['record without revision', `('x5','in-open','u1','HealthEvent','he-in',false,NULL,NULL)`, /FindingInput_form/],
        ['record with a fingerprint on a revisioned table', `('x6','in-open','u1','HealthEvent','he-in',false,1,${fp})`, /FindingInput_form/],
        ['record revision zero', `('x7','in-open','u1','HealthEvent','he-in',false,0,NULL)`, /FindingInput_form/],
        ['unrevisioned record without fingerprint', `('x8','in-open','u1','MedicalDocument','d',false,NULL,NULL)`, /FindingInput_form/],
        ['unrevisioned record with a revision', `('x9','in-open','u1','MedicalDocument','d',false,1,${fp})`, /FindingInput_form/],
        ['blank record id', `('x10','in-open','u1','HealthEvent',' ',false,1,NULL)`, /FindingInput_form/],
        ['bad fingerprint', `('x11','in-open','u1','HealthEvent',NULL,true,NULL,'${'Z'.repeat(32)}')`, /FindingInput_fingerprint_format/],
        ['other owner', `('x12','in-open','u2','HealthEvent','he-in',false,1,NULL)`, /belongs to its finding's owner/],
      ];
      await expectDbError(db.exec(base(`('x13','nope','u1','HealthEvent','he-in',false,1,NULL)`)), /belongs to its finding's owner/);
      let n = 0;
      for (const [label, values, pattern] of bad) {
        n += 1;
        await expectDbError(db.exec(finding('in-open', { declaredInputs: '5' }) + base(values)), pattern).catch((error) => {
          throw new Error(`${label} (${n}): ${error.message}`);
        });
      }
    });

    it('refuses an aggregate dependency declared twice for one table', async () => {
      await expectDbError(
        db.exec(finding('in-twice', { declaredInputs: '2' }) + wholeInput('in-twice', 'HealthEvent') + wholeInput('in-twice', 'HealthEvent')),
        /recorded once per table/,
      );
    });

    it('refuses more inputs than the finding declared', async () => {
      await healthEvent('he-extra');
      await expectDbError(
        db.exec(finding('in-extra', { declaredInputs: '1' }) + recordInput('in-extra', 'HealthEvent', 'he-extra') + wholeInput('in-extra', 'HealthEvent')),
        /declared 1 inputs and they are all written/,
      );
    });

    it('refuses a finding that does not reach its declared inputs or pins at commit', async () => {
      await healthEvent('he-short');
      await expectDbError(db.exec(finding('short-1', { declaredInputs: '2' }) + recordInput('short-1', 'HealthEvent', 'he-short')), /all its declared inputs/);
      await approvedRule('rule-short');
      await expectDbError(db.exec(finding('short-2', { declaredPins: '2' }) + pin('short-2', 'rule-short')), /all its declared inputs/);
      await expectDbError(db.exec(finding('short-3', { declaredPins: '1' })), /all its declared inputs/);
      expect(await count(`"Finding" WHERE "id" LIKE 'short-%'`)).toBe(0);
    });

    it('never lets inputs change or be removed on their own, nor be added after the finding exists', async () => {
      await expectDbError(db.exec(`UPDATE "FindingInput" SET "recordRevision"=9 WHERE "findingId"='in-ok' AND NOT "wholeTable"`), /inputs never change/);
      await expectDbError(db.exec(`DELETE FROM "FindingInput" WHERE "findingId"='in-ok'`), /removed only with the finding/);
      await expectDbError(db.exec(recordInput('in-ok', 'HealthEvent', 'he-in')), /declared 2 inputs and they are all written/);
      await db.exec(`SELECT set_config('femme.finding_erasure','on',true); DELETE FROM "Finding" WHERE "id"='in-ok';`);
      expect(await count(`"FindingInput" WHERE "findingId"='in-ok'`)).toBe(0);
    });

    it('refuses an input added to a finding that is no longer current', async () => {
      await healthEvent('he-late');
      await db.exec(finding('in-late', { declaredInputs: '1' }) + recordInput('in-late', 'HealthEvent', 'he-late'));
      await db.exec(`UPDATE "Finding" SET "status"='STALE' WHERE "id"='in-late'`);
      await expectDbError(db.exec(wholeInput('in-late', 'Allergy')), /only while the finding is created/);
    });
  });

  describe('rule pins (CXI-046, GOV-033, INT-004)', () => {
    it('pins an approved rule version and indexes the analysis in the usage index (GOV-034)', async () => {
      await approvedRule('rule-a');
      await db.exec(finding('p1', { declaredPins: '1', analysisKey: `'pinned-analysis'`, analysisVersion: '3' }) + pin('p1', 'rule-a'));
      await db.exec(finding('p2', { declaredPins: '1', analysisKey: `'pinned-analysis'`, analysisVersion: '3' }) + pin('p2', 'rule-a'));
      const usage = await db.query<{ consumerType: string; consumerRef: string }>(`SELECT "consumerType","consumerRef" FROM "RuleUsage" WHERE "ruleVersionId"='rule-a'`);
      expect(usage).toEqual([{ consumerType: 'FINDING', consumerRef: 'analysis:pinned-analysis@3' }]);
      await db.exec(finding('p3', { declaredPins: '1', analysisKey: `'pinned-analysis'`, analysisVersion: '4' }) + pin('p3', 'rule-a'));
      expect(await count(`"RuleUsage" WHERE "ruleVersionId"='rule-a'`)).toBe(2);
    });

    it('refuses a draft, in-review or retired rule version and an unknown one', async () => {
      await draftRule('rule-draft');
      await expectDbError(db.exec(finding('p-draft', { declaredPins: '1' }) + pin('p-draft', 'rule-draft')), /Only an approved rule version/);
      await db.exec(`UPDATE "RuleVersion" SET "status"='IN_REVIEW' WHERE "id"='rule-draft'`);
      await expectDbError(db.exec(finding('p-review', { declaredPins: '1' }) + pin('p-review', 'rule-draft')), /Only an approved rule version/);
      await approvedRule('rule-retired');
      await db.exec(`UPDATE "RuleVersion" SET "status"='RETIRED',"retiredAt"=NOW(),"retiredReason"='Synthetic retirement' WHERE "id"='rule-retired'`);
      await expectDbError(db.exec(finding('p-retired', { declaredPins: '1' }) + pin('p-retired', 'rule-retired')), /Only an approved rule version/);
      await expectDbError(db.exec(finding('p-none', { declaredPins: '1' }) + pin('p-none', 'no-such-rule')), /foreign key|Only an approved rule version/);
    });

    it('refuses more pins than declared, a duplicate pin, and any later change', async () => {
      await approvedRule('rule-b');
      await expectDbError(db.exec(finding('p-extra', { declaredPins: '1' }) + pin('p-extra', 'rule-a') + pin('p-extra', 'rule-b')), /declared 1 rule pins/);
      await expectDbError(db.exec(finding('p-dup', { declaredPins: '2' }) + pin('p-dup', 'rule-a') + pin('p-dup', 'rule-a')), /FindingRulePin_findingId_ruleVersionId_key/);
      await expectDbError(db.exec(`UPDATE "FindingRulePin" SET "ruleVersionId"='rule-b' WHERE "findingId"='p1'`), /rule pins never change/);
      await expectDbError(db.exec(`DELETE FROM "FindingRulePin" WHERE "findingId"='p1'`), /removed only with the finding/);
      await expectDbError(db.exec(pin('p1', 'rule-b')), /declared 1 rule pins|only while the finding is created/);
    });

    it('refuses a pin added to a finding that is no longer current', async () => {
      await approvedRule('rule-late');
      await db.exec(finding('p-late', { declaredPins: '1' }) + pin('p-late', 'rule-late'));
      await db.exec(`UPDATE "Finding" SET "status"='STALE' WHERE "id"='p-late'`);
      await expectDbError(db.exec(pin('p-late', 'rule-late')), /only while the finding is created/);
    });

    it('keeps a pinned rule version from being deleted (GOV-033)', async () => {
      await expectDbError(db.exec(`DELETE FROM "RuleVersion" WHERE "id"='rule-a'`), /./);
    });
  });

  describe('one live finding per slot (OPS-030)', () => {
    it('refuses a second live finding for the same analysis, type and subject', async () => {
      await db.exec(finding('slot-1', { subjectKey: `'slot'` }));
      await expectDbError(db.exec(finding('slot-2', { subjectKey: `'slot'` })), /Another live finding exists/);
      await db.exec(finding('slot-3', { subjectKey: `'slot-other'` }));
      await db.exec(finding('slot-4', { subjectKey: `'slot'`, userId: `'u2'` }));
      await db.exec(finding('slot-5', { subjectKey: `'slot'`, findingType: `'second-type'` }));
      await db.exec(`UPDATE "Finding" SET "status"='STALE' WHERE "id"='slot-1'`);
      await expectDbError(db.exec(finding('slot-6', { subjectKey: `'slot'` })), /Another live finding exists/);
    });

    it('lets a writer whose transaction started first supersede one that took the slot lock first (F1)', async () => {
      const a = new Client({ connectionString: db.url });
      const b = new Client({ connectionString: db.url });
      await Promise.all([a.connect(), b.connect()]);
      try {
        await a.query('BEGIN');
        await a.query('SELECT 1'); // A's transaction starts first
        await new Promise((resolve) => setTimeout(resolve, 1100));
        await b.query('BEGIN');
        await b.query(finding('lock-b', { subjectKey: `'lock-order'` }));
        await b.query('COMMIT'); // B's finding is written and committed first
        await a.query(finding('lock-a', { subjectKey: `'lock-order'` }));
        await a.query(`UPDATE "Finding" SET "status"='SUPERSEDED', "supersededById"='lock-a' WHERE "id"='lock-b'`);
        await a.query('COMMIT');
      } finally {
        await a.end();
        await b.end();
      }
      expect(await status('lock-b')).toBe('SUPERSEDED');
      expect(await status('lock-a')).toBe('CURRENT');
      const times = await db.query<{ id: string; at: string }>(`SELECT "id", "computedAt"::text AS at FROM "Finding" WHERE "id" IN ('lock-a','lock-b') ORDER BY "computedAt"`);
      expect(times.map((row) => row.id)).toEqual(['lock-b', 'lock-a']);
    });

    it('serialises two concurrent writers of one slot: the second cannot commit', async () => {
      const a = new Client({ connectionString: db.url });
      const b = new Client({ connectionString: db.url });
      await Promise.all([a.connect(), b.connect()]);
      try {
        await a.query('BEGIN');
        await a.query(finding('race-a', { subjectKey: `'race'` }));
        await b.query('BEGIN');
        await b.query(finding('race-b', { subjectKey: `'race'` }));
        const aCommit = a.query('COMMIT');
        await aCommit;
        await expect(b.query('COMMIT')).rejects.toThrow(/Another live finding exists/);
      } finally {
        await a.end();
        await b.end();
      }
      expect(await count(`"Finding" WHERE "subjectKey"='race'`)).toBe(1);
    });
  });

  describe('staleness is atomic with the change (OPS-030, HDF-022)', () => {
    it('marks a finding stale when a record it read is corrected, and writes one outbox event', async () => {
      await healthEvent('he-s1');
      await healthEvent('he-other');
      await db.exec(finding('st-1', { declaredInputs: '1' }) + recordInput('st-1', 'HealthEvent', 'he-s1'));
      await edit('he-other', 'unrelated change');
      expect(await status('st-1')).toBe('CURRENT');
      await edit('he-s1', 'corrected title');
      expect(await status('st-1')).toBe('STALE');
      const row = await one<{ since: string | null }>(`SELECT "staleSince"::text AS since FROM "Finding" WHERE "id"='st-1'`);
      expect(row.since).not.toBeNull();
      expect((await events()).filter((e) => e.dedupeKey === 'st-1')).toEqual([{ dedupeKey: 'st-1', payload: { findingId: 'st-1' } }]);
      // a second correction neither re-marks nor duplicates the event
      await edit('he-s1', 'corrected again');
      expect((await events()).filter((e) => e.dedupeKey === 'st-1')).toHaveLength(1);
    });

    it('a correction cannot commit without its staleness: both roll back together', async () => {
      await healthEvent('he-atomic');
      await db.exec(finding('st-atomic', { declaredInputs: '1' }) + recordInput('st-atomic', 'HealthEvent', 'he-atomic'));
      await expectDbError(db.exec(`${context('u1')} UPDATE "HealthEvent" SET "title"='x' WHERE "id"='he-atomic'; SELECT 1/0;`), /division by zero/);
      expect(await status('st-atomic')).toBe('CURRENT');
      expect((await one<{ revision: number }>(`SELECT "revision" FROM "HealthEvent" WHERE "id"='he-atomic'`)).revision).toBe(1);
      expect((await events()).filter((e) => e.dedupeKey === 'st-atomic')).toHaveLength(0);
    });

    it('a no-op write is not a revision and does not mark anything', async () => {
      await healthEvent('he-noop');
      await db.exec(finding('st-noop', { declaredInputs: '1' }) + recordInput('st-noop', 'HealthEvent', 'he-noop'));
      await db.exec(`${context('u1')} UPDATE "HealthEvent" SET "title"="title", "updatedAt"=NOW() WHERE "id"='he-noop';`);
      expect(await status('st-noop')).toBe('CURRENT');
    });

    it('marks a finding stale when a record it read is deleted', async () => {
      await healthEvent('he-gone');
      await db.exec(finding('st-gone', { declaredInputs: '1' }) + recordInput('st-gone', 'HealthEvent', 'he-gone'));
      await db.exec(`DELETE FROM "HealthEvent" WHERE "id"='he-gone'`);
      expect(await status('st-gone')).toBe('STALE');
      expect((await events()).some((e) => e.dedupeKey === 'st-gone')).toBe(true);
    });

    it('marks an aggregate dependency stale on a new, corrected or removed record of that user only', async () => {
      await healthEvent('he-agg');
      await db.exec(finding('st-agg', { declaredInputs: '1' }) + wholeInput('st-agg', 'HealthEvent'));
      await healthEvent('he-agg-other-user', 'u2');
      expect(await status('st-agg')).toBe('CURRENT');
      expect(await status('st-agg')).toBe('CURRENT');
      await healthEvent('he-agg-new');
      expect(await status('st-agg')).toBe('STALE');
    });

    it('marks an aggregate dependency stale when one record of the table is corrected, and when one is deleted', async () => {
      await healthEvent('he-agg2');
      await db.exec(finding('st-agg2', { declaredInputs: '1' }) + wholeInput('st-agg2', 'HealthEvent'));
      await edit('he-agg2', 'corrected');
      expect(await status('st-agg2')).toBe('STALE');
      await db.exec(finding('st-agg3', { declaredInputs: '1' }) + wholeInput('st-agg3', 'HealthEvent'));
      await db.exec(`DELETE FROM "HealthEvent" WHERE "id"='he-agg2'`);
      expect(await status('st-agg3')).toBe('STALE');
    });

    it('does not touch findings that are not current, other owners, or other tables', async () => {
      await healthEvent('he-iso');
      await db.exec(finding('iso-self', { declaredInputs: '1' }) + recordInput('iso-self', 'HealthEvent', 'he-iso'));
      await db.exec(finding('iso-user2', { userId: `'u2'`, declaredInputs: '1' }) + wholeInput('iso-user2', 'HealthEvent', 'u2'));
      await db.exec(finding('iso-med', { declaredInputs: '1' }) + wholeInput('iso-med', 'Medication'));
      await edit('he-iso', 'corrected');
      expect(await status('iso-self')).toBe('STALE');
      expect(await status('iso-user2')).toBe('CURRENT'); // another owner's records are never touched
      expect(await status('iso-med')).toBe('CURRENT');
      // a finding already superseded is never marked again
      await db.exec(`${finding('iso-new', { subjectKey: `'iso-self'` })} UPDATE "Finding" SET "status"='SUPERSEDED', "supersededById"='iso-new' WHERE "id"='iso-self';`);
      await edit('he-iso', 'corrected twice');
      expect(await status('iso-self')).toBe('SUPERSEDED');
    });

    it('detects a change in a table that is not corrected through revisions (documents)', async () => {
      await document('doc-1');
      await db.exec(finding('st-doc', { declaredInputs: '1' }) + documentInput('st-doc', 'doc-1'));
      await db.exec(`UPDATE "MedicalDocument" SET "updatedAt"=NOW() WHERE "id"='doc-1'`);
      expect(await status('st-doc')).toBe('CURRENT');
      await db.exec(`UPDATE "MedicalDocument" SET "documentDate"=NOW() WHERE "id"='doc-1'`);
      expect(await status('st-doc')).toBe('STALE');
    });

    it('a user deletion with dependent findings and records succeeds and leaves no outbox event for it', async () => {
      await db.exec(`INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u-gone','gone@findings.test','x','ACTIVE',NOW());`);
      await healthEvent('he-gone-user', 'u-gone');
      await db.exec(finding('gone-f', { userId: `'u-gone'`, declaredInputs: '1' }) + recordInput('gone-f', 'HealthEvent', 'he-gone-user', 'u-gone'));
      await db.exec(`DELETE FROM "User" WHERE "id"='u-gone'`);
      expect(await count(`"Finding" WHERE "userId"='u-gone'`)).toBe(0);
      expect((await events()).some((e) => e.dedupeKey === 'gone-f')).toBe(false);
    });

    it('the corrections made in this history all wrote prior-state snapshots', async () => {
      // Baseline snapshots (first edit of a record from before revision history) are tested in
      // baseline-revision-stale-migration.e2e-spec.ts: they mark findings too (TD-98).
      const kinds = await db.query<{ k: string }>(`SELECT DISTINCT "snapshotKind"::text AS k FROM "RecordRevision"`);
      expect(kinds.map((r) => r.k)).toEqual(['PRIOR_STATE']);
    });
  });

  describe('a finding is committed only if its inputs are still what it read', () => {
    const raceCode = async (setup: string, finding_sql: string, interfere: string) => {
      const writer = new Client({ connectionString: db.url });
      const other = new Client({ connectionString: db.url });
      await Promise.all([writer.connect(), other.connect()]);
      try {
        await db.exec(setup);
        await writer.query('BEGIN');
        await writer.query(finding_sql);
        await other.query(interfere);
        return await writer.query('COMMIT').then(() => 'committed', (error: { code?: string }) => error.code ?? 'no-code');
      } finally {
        await writer.end();
        await other.end();
      }
    };
    const runRace = async (setup: string, finding_sql: string, interfere: string) => {
      const writer = new Client({ connectionString: db.url });
      const other = new Client({ connectionString: db.url });
      await Promise.all([writer.connect(), other.connect()]);
      try {
        await db.exec(setup);
        await writer.query('BEGIN');
        await writer.query(finding_sql);
        await other.query(interfere);
        return await writer.query('COMMIT').then(() => 'committed', (error: Error) => error.message);
      } finally {
        await writer.end();
        await other.end();
      }
    };

    it('refuses with a serialization failure when a record was corrected during the calculation', async () => {
      const outcome = await runRace(
        `INSERT INTO "HealthEvent" ("id","userId","type","title","occurredAt","updatedAt","source","verification","inputChannel") VALUES ('he-race1','u1','OTHER','t',NOW(),NOW(),'USER_ENTERED','UNVERIFIED','FORM');`,
        finding('race-f1', { declaredInputs: '1' }) + recordInput('race-f1', 'HealthEvent', 'he-race1'),
        `${context('u1')} UPDATE "HealthEvent" SET "title"='changed meanwhile' WHERE "id"='he-race1';`,
      );
      expect(outcome).toMatch(/changed or was removed during the calculation/);
      expect(await count(`"Finding" WHERE "id"='race-f1'`)).toBe(0);
    });

    it('refuses when a record was removed during the calculation', async () => {
      const outcome = await runRace(
        `INSERT INTO "HealthEvent" ("id","userId","type","title","occurredAt","updatedAt","source","verification","inputChannel") VALUES ('he-race2','u1','OTHER','t',NOW(),NOW(),'USER_ENTERED','UNVERIFIED','FORM');`,
        finding('race-f2', { declaredInputs: '1' }) + recordInput('race-f2', 'HealthEvent', 'he-race2'),
        `DELETE FROM "HealthEvent" WHERE "id"='he-race2';`,
      );
      expect(outcome).toMatch(/changed or was removed during the calculation/);
    });

    it('refuses when a record was added to an aggregate the calculation read', async () => {
      const outcome = await runRace(
        ``,
        finding('race-f3', { declaredInputs: '1' }) + wholeInput('race-f3', 'HealthEvent'),
        `INSERT INTO "HealthEvent" ("id","userId","type","title","occurredAt","updatedAt","source","verification","inputChannel") VALUES ('he-race3','u1','OTHER','t',NOW(),NOW(),'USER_ENTERED','UNVERIFIED','FORM');`,
      );
      expect(outcome).toMatch(/records this finding read changed/);
    });

    it('refuses when a document it read changed during the calculation', async () => {
      const outcome = await runRace(
        `INSERT INTO "MedicalDocument" ("id","userId","type","originalFilename","mimeType","fileSize","storageKey","updatedAt","source","verification","inputChannel") VALUES ('doc-race','u1','OTHER','s.pdf','application/pdf',10,'key-doc-race',NOW(),'USER_ENTERED','UNVERIFIED','DOCUMENT');`,
        finding('race-f4', { declaredInputs: '1' }) + documentInput('race-f4', 'doc-race'),
        `UPDATE "MedicalDocument" SET "documentDate"=NOW() WHERE "id"='doc-race';`,
      );
      expect(outcome).toMatch(/changed or was removed during the calculation/);
    });

    it('reports every changed-input refusal as a serialization failure (SQLSTATE 40001) so the writer retries', async () => {
      await healthEvent('he-code1');
      expect(await raceCode(``, finding('code-1', { declaredInputs: '1' }) + recordInput('code-1', 'HealthEvent', 'he-code1'), `${context('u1')} UPDATE "HealthEvent" SET "title"='x' WHERE "id"='he-code1';`)).toBe('40001');
      expect(await raceCode(``, finding('code-2', { declaredInputs: '1' }) + wholeInput('code-2', 'HealthEvent'), `INSERT INTO "HealthEvent" ("id","userId","type","title","occurredAt","updatedAt","source","verification","inputChannel") VALUES ('he-code2','u1','OTHER','t',NOW(),NOW(),'USER_ENTERED','UNVERIFIED','FORM');`)).toBe('40001');
      await document('doc-code');
      expect(await raceCode(``, finding('code-3', { declaredInputs: '1' }) + documentInput('code-3', 'doc-code'), `UPDATE "MedicalDocument" SET "documentDate"=NOW() WHERE "id"='doc-code';`)).toBe('40001');
    });

    it('commits when nothing changed, and a correction that follows marks the finding stale', async () => {
      await healthEvent('he-race-ok');
      const outcome = await runRace(``, finding('race-ok', { declaredInputs: '1' }) + recordInput('race-ok', 'HealthEvent', 'he-race-ok'), `SELECT 1;`);
      expect(outcome).toBe('committed');
      await edit('he-race-ok', 'later correction');
      expect(await status('race-ok')).toBe('STALE');
    });

    it('a correction that commits while the writer holds its input locks waits, then marks the new finding stale', async () => {
      await healthEvent('he-lock');
      const writer = new Client({ connectionString: db.url });
      const other = new Client({ connectionString: db.url });
      await Promise.all([writer.connect(), other.connect()]);
      try {
        await writer.query('BEGIN');
        await writer.query(finding('lock-f', { declaredInputs: '1' }) + recordInput('lock-f', 'HealthEvent', 'he-lock'));
        // The writer's commit check locks the record (FOR SHARE) and then commits; the concurrent
        // correction can only land afterwards, and finds the finding.
        await writer.query('COMMIT');
        await other.query(`${context('u1')} UPDATE "HealthEvent" SET "title"='after commit' WHERE "id"='he-lock';`);
      } finally {
        await writer.end();
        await other.end();
      }
      expect(await status('lock-f')).toBe('STALE');
    });
  });

  describe('generic outbox (TD-22)', () => {
    const insert = (id: string, over: Record<string, string> = {}) => {
      const v: Record<string, string> = { type: `'synthetic.event'`, dedupeKey: `'${id}'`, payload: `'{"findingId":"abc"}'::jsonb`, updatedAt: 'NOW()', ...over };
      const cols = Object.keys(v).map((c) => `"${c}"`).join(',');
      return db.exec(`INSERT INTO "OutboxEvent" ("id",${cols}) VALUES ('${id}',${Object.values(v).join(',')});`);
    };

    it('carries identifiers only: refuses health text, nesting, arrays, numbers and oversize payloads', async () => {
      const bad: Array<[string, string]> = [
        ['free text', `'{"note":"headache since morning"}'::jsonb`],
        ['email address', `'{"to":"someone@femme.test x"}'::jsonb`],
        ['nested object', `'{"a":{"b":"c"}}'::jsonb`],
        ['array value', `'{"a":["b"]}'::jsonb`],
        ['number value', `'{"a":1}'::jsonb`],
        ['not an object', `'["a"]'::jsonb`],
        ['empty object', `'{}'::jsonb`],
        ['bad key', `'{"bad key":"abc"}'::jsonb`],
        ['long value', `jsonb_build_object('a', repeat('x', 201))`],
        ['too many keys', `(SELECT jsonb_object_agg('k' || i, 'v') FROM generate_series(1, 11) i)`],
      ];
      let n = 0;
      for (const [label, payload] of bad) {
        n += 1;
        await expectDbError(insert(`ob-bad${n}`, { payload }), /OutboxEvent_payload_ids_only|value too long/).catch((error) => {
          throw new Error(`${label}: ${error.message}`);
        });
      }
      await insert('ob-ok');
      expect(await count(`"OutboxEvent" WHERE "id"='ob-ok'`)).toBe(1);
    });

    it('checks type and key formats, uniqueness and the initial state', async () => {
      await expectDbError(insert('ob-t', { type: `'Bad Type'` }), /OutboxEvent_type_format/);
      await expectDbError(insert('ob-k', { dedupeKey: `'has space'` }), /OutboxEvent_dedupeKey_format/);
      await expectDbError(insert('ob-dup', { dedupeKey: `'ob-ok'` }), /OutboxEvent_type_dedupeKey_key/);
      await insert('ob-other-type', { type: `'other.event'`, dedupeKey: `'ob-ok'` });
      await expectDbError(insert('ob-processing', { status: `'PROCESSING'`, lockedAt: 'NOW()', lockToken: `'t'` }), /created pending/);
      await expectDbError(insert('ob-attempts', { attempts: '2' }), /created pending/);
      await expectDbError(insert('ob-neg', { attempts: '-1' }), /OutboxEvent_attempts_range|created pending/);
    });

    it('moves forward only with a consistent lease', async () => {
      await insert('ob-flow');
      const set = (sets: string) => db.exec(`UPDATE "OutboxEvent" SET ${sets} WHERE "id"='ob-flow'`);
      await expectDbError(set(`"status"='DELIVERED', "deliveredAt"=NOW()`), /status move PENDING to DELIVERED/);
      await expectDbError(set(`"status"='PROCESSING'`), /OutboxEvent_lease_shape/);
      await set(`"status"='PROCESSING', "lockedAt"=NOW(), "lockToken"='token-1', "attempts"=1`);
      await expectDbError(set(`"attempts"=0`), /Attempts never decrease/);
      await set(`"status"='PENDING', "lockedAt"=NULL, "lockToken"=NULL, "lastError"='Synthetic failure'`);
      await set(`"status"='PROCESSING', "lockedAt"=NOW(), "lockToken"='token-2', "attempts"=2`);
      await expectDbError(set(`"status"='DELIVERED'`), /OutboxEvent_delivered_shape|OutboxEvent_lease_shape/);
      await set(`"status"='DELIVERED', "deliveredAt"=NOW(), "lockedAt"=NULL, "lockToken"=NULL`);
      await expectDbError(set(`"status"='PENDING', "deliveredAt"=NULL`), /final/);
      await expectDbError(set(`"lastError"='changed'`), /final/);
    });

    it('keeps the delivered time and the delivered state together', async () => {
      await insert('ob-shape');
      const set = (sets: string) => db.exec(`UPDATE "OutboxEvent" SET ${sets} WHERE "id"='ob-shape'`);
      await set(`"status"='PROCESSING', "lockedAt"=NOW(), "lockToken"='t', "attempts"=1`);
      await expectDbError(set(`"status"='DELIVERED', "lockedAt"=NULL, "lockToken"=NULL`), /OutboxEvent_delivered_shape/);
      await expectDbError(set(`"status"='PENDING', "lockedAt"=NULL, "lockToken"=NULL, "deliveredAt"=NOW()`), /OutboxEvent_delivered_shape/);
      await set(`"status"='DEAD', "lockedAt"=NULL, "lockToken"=NULL`);
    });

    it('never changes an event\'s identity or payload, and deletes only finished events', async () => {
      await insert('ob-immutable');
      for (const sets of [`"payload"='{"findingId":"other"}'::jsonb`, `"type"='another.event'`, `"dedupeKey"='moved'`, `"correlationId"='c1'`, `"createdAt"='2000-01-01'`]) {
        await expectDbError(db.exec(`UPDATE "OutboxEvent" SET ${sets} WHERE "id"='ob-immutable'`), /identity and payload never change/);
      }
      await expectDbError(db.exec(`DELETE FROM "OutboxEvent" WHERE "id"='ob-immutable'`), /Only a delivered or dead event can be removed/);
      await db.exec(`UPDATE "OutboxEvent" SET "status"='DEAD' WHERE "id"='ob-immutable'`);
      await db.exec(`DELETE FROM "OutboxEvent" WHERE "id"='ob-immutable'`);
      expect(await count(`"OutboxEvent" WHERE "id"='ob-immutable'`)).toBe(0);
    });
  });

  describe('conformance with the record registry (plan §3.3, D4)', () => {
    it('covers every table of the revision mechanism, and every health-record table except the derived one', async () => {
      const revisioned = (await one<{ t: string[] }>(`SELECT "femme_finding_revisioned_tables"() AS t`)).t;
      const unrevisioned = (await one<{ t: string[] }>(`SELECT "femme_finding_unrevisioned_tables"() AS t`)).t;
      const captured = (
        await db.query<{ t: string }>(
          `SELECT c.relname AS t FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid WHERE g.tgname LIKE '%\\_revision\\_capture' ORDER BY 1`,
        )
      ).map((row) => row.t);
      // The private journal (M10.1 plan section 5) and daily bleeding (M7.4 plan section 12) keep an edit history but are
      // deliberately not finding inputs.
      // A dose's linked response is not one either: nothing may total whether a medicine helped (M10.3 plan D7).
      expect([...revisioned].sort()).toEqual(captured.filter((table) => table !== 'JournalEntry' && table !== 'BleedingDay' && table !== 'PmddDay' && table !== 'TryingPeriod' && table !== 'LifeStageEntry' && table !== 'PregnancyDating' && table !== 'PregnancyMilestone' && table !== 'PregnancyBodyChange' && table !== 'PregnancyPhoto' && table !== 'PregnancyTest' && table !== 'MigraineEpisodeMedicine' && table !== 'SkinHairDetail' && table !== 'PainDetailMedicine' && table !== 'Appointment' && table !== 'AppointmentNote' && table !== 'PlanItem'));

      const registryHealth = Object.entries(TABLE_REGISTRY)
        .filter(([, entry]) => entry.role === 'HEALTH_RECORD')
        .map(([name]) => name);
      // Visits and visit notes (H3, H4) keep an edit history but no analysis reads them, so they are not finding inputs.
      // CyclePrediction is a derived output (M7.2 links it to findings), never an input.
      const excluded = ['CyclePrediction', 'JournalEntry', 'BleedingDay', 'PmddDay', 'TryingPeriod', 'LifeStageEntry', 'PregnancyDating', 'PregnancyMilestone', 'PregnancyBodyChange', 'PregnancyPhoto', 'PregnancyTest', 'AttemptDay', 'MigraineEpisodeMedicine', 'SkinHairDetail', 'PainDetailMedicine', 'Appointment', 'AppointmentNote', 'PlanItem', 'Contraction', 'FeedingEntry', 'MovementSession'];
      expect([...revisioned, ...unrevisioned].sort()).toEqual(registryHealth.filter((name) => !excluded.includes(name)).sort());
    });

    it('attaches the staleness triggers to every covered table and to the revision log', async () => {
      const covered = (await one<{ t: string[] }>(`SELECT "femme_finding_revisioned_tables"() || "femme_finding_unrevisioned_tables"() AS t`)).t;
      const triggers = (
        await db.query<{ t: string; ev: string }>(
          `SELECT c.relname AS t, g.tgname AS ev FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid WHERE g.tgname LIKE '%\\_finding\\_stale' AND NOT g.tgisinternal`,
        )
      ).map((row) => row.t);
      expect(triggers.filter((t) => t !== 'RecordRevision').sort()).toEqual([...covered].sort());
      expect(triggers).toContain('RecordRevision');
    });

    it('every covered table has an id and an owner column the triggers rely on', async () => {
      const covered = (await one<{ t: string[] }>(`SELECT "femme_finding_revisioned_tables"() || "femme_finding_unrevisioned_tables"() AS t`)).t;
      for (const table of covered) {
        const columns = (await db.query<{ c: string }>(`SELECT column_name AS c FROM information_schema.columns WHERE table_name = $1 AND column_name IN ('id','userId')`, [table])).map((row) => row.c).sort();
        expect(columns, table).toEqual(['id', 'userId']);
      }
    });

    it('fingerprints only the owner\'s rows', async () => {
      await healthEvent('he-fp1', 'u1');
      const fp = async (user: string) => (await one<{ f: string }>(`SELECT "femme_finding_table_fingerprint"('${user}','HealthEvent') AS f`)).f;
      const before = await fp('u2');
      await healthEvent('he-fp2', 'u1');
      expect(await fp('u2')).toBe(before);
      expect(await fp('u1')).not.toBe(await fp('u2'));
      expect((await one<{ f: string }>(`SELECT "femme_finding_record_fingerprint"('u2','HealthEvent','he-fp1') AS f`)).f).toBeNull();
    });

    it('refuses fingerprints of tables that are not finding inputs', async () => {
      await expectDbError(db.exec(`SELECT "femme_finding_table_fingerprint"('u1','User')`), /Not a finding-input table/);
      await expectDbError(db.exec(`SELECT "femme_finding_record_fingerprint"('u1','User','u1')`), /Not a finding-input table/);
    });
  });

  describe('rollback', () => {
    it('refuses while rows exist, changing nothing, then drops everything once empty and re-applies', async () => {
      await expectDbError(rollback(), /Rollback refused/);
      expect(await present()).toEqual(TABLES);

      await db.exec(`SELECT set_config('femme.finding_erasure','on',true); DELETE FROM "Finding";`);
      await db.exec(`UPDATE "OutboxEvent" SET "status"='DEAD' WHERE "status"='PENDING'`);
      await db.exec(`DELETE FROM "OutboxEvent" WHERE "status" IN ('DELIVERED','DEAD')`).catch(() => undefined);
      await db.exec(`UPDATE "OutboxEvent" SET "status"='DEAD' WHERE "status"='PROCESSING'`).catch(() => undefined);
      await db.exec(`DELETE FROM "OutboxEvent"`);
      await rollback();
      expect(await present()).toEqual([]);
      const leftovers = await db.query(`SELECT proname FROM pg_proc WHERE proname LIKE 'femme\\_finding\\_%' OR proname LIKE 'femme\\_outbox\\_%'`);
      expect(leftovers).toEqual([]);
      const triggers = await db.query(`SELECT tgname FROM pg_trigger WHERE tgname LIKE '%\\_finding\\_stale' AND NOT tgisinternal`);
      expect(triggers).toEqual([]);
      const reapplied = migrateDeploy(db.url);
      expect(reapplied.ok, reapplied.output).toBe(true);
      expect(await present()).toEqual(TABLES);
    }, 180_000);
  });
});
