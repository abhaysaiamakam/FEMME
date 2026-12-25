import { ConflictException, NotFoundException } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaModule } from '../src/database/prisma/prisma.module.js';
import { AccessControlService } from '../src/modules/access-control/access-control.service.js';
import { AuditService } from '../src/modules/audit/audit.service.js';
import { ConsentPolicyLifecycleService } from '../src/modules/consent/consent-policy-lifecycle.service.js';
import { ConsentService } from '../src/modules/consent/consent.service.js';
import { PrismaService } from '../src/database/prisma/prisma.service.js';
import {
  createScratchDatabase,
  migrateDeploy,
  migrateResolveRolledBack,
  readRollbackScript,
  withEnvironment,
  type ScratchDatabase,
} from './helpers/scratch-database.js';

const GOVERNANCE_MIGRATION = '20261205130100_consent_policy_governance';

/**
 * TD-12 legacy-data backfill (ADR-035), exercised through the real
 * `prisma migrate deploy` on realistic pre-M1.3 rows:
 * - missing policy IDs, missing purposes and partially populated rows;
 * - provenance preserved and every backfilled row marked legacy;
 * - no consent decision and no share changes outcome (nothing granted,
 *   restored or widened);
 * - a failed migration leaves the database unchanged and is recoverable;
 * - the rollback script restores the original values exactly and refuses
 *   when rolling back would lose consent evidence.
 */
describe('TD-12 consent legacy backfill migration (e2e)', () => {
  let db: ScratchDatabase;

  const T0 = '2025-01-15T09:30:00.000Z';
  const T1 = '2025-03-02T17:05:00.000Z';

  async function columnExists(table: string, column: string): Promise<boolean> {
    const rows = await db.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = $2`,
      [table, column],
    );
    return rows.length > 0;
  }

  async function rollback(): Promise<void> {
    await db.exec(await readRollbackScript(GOVERNANCE_MIGRATION));
  }

  const decisionSnapshot = () =>
    db.query(
      `SELECT "id", "userId", "policyId", "type"::text AS type, "status"::text AS status, "purposeKey",
              "policyVersion", "purpose", "grantedAt", "withdrawnAt", "expiresAt", "createdAt"
       FROM "HealthConsent" ORDER BY "id"`,
    );

  const shareSnapshot = () =>
    db.query(
      `SELECT "id", "ownerId", "recipientId", "scopes", "purposeKey", "status"::text AS status,
              "grantedAt", "acceptedAt", "revokedAt", "expiresAt", "createdAt"
       FROM "SharePermission" ORDER BY "id"`,
    );

  /** App services wired to the scratch database. */
  async function services<T>(
    run: (deps: {
      consent: ConsentService;
      access: AccessControlService;
      lifecycle: ConsentPolicyLifecycleService;
      prisma: PrismaService;
    }) => Promise<T>,
  ): Promise<T> {
    return withEnvironment({ DATABASE_URL: db.url, NODE_ENV: 'test' }, async () => {
      const moduleRef: TestingModule = await Test.createTestingModule({
        imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), PrismaModule],
        providers: [ConsentService, AccessControlService, AuditService, ConsentPolicyLifecycleService],
      }).compile();
      await moduleRef.init();

      try {
        return await run({
          consent: moduleRef.get(ConsentService),
          access: moduleRef.get(AccessControlService),
          lifecycle: moduleRef.get(ConsentPolicyLifecycleService),
          prisma: moduleRef.get(PrismaService),
        });
      } finally {
        await moduleRef.close();
      }
    });
  }

  let originalDecisions: Array<Record<string, unknown>>;
  let originalShares: Array<Record<string, unknown>>;

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m13_legacy');

    // Build the pre-M1.3 schema the way production has it: all migrations,
    // then the M1.3 governance migration rolled back.
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollback();
    expect(await columnExists('HealthConsent', 'legacyBackfill')).toBe(false);

    // Realistic legacy rows, written exactly as the pre-M1.3 schema allowed.
    await db.exec(`
      INSERT INTO "User" ("id","email","passwordHash","status","emailVerifiedAt","updatedAt") VALUES
        ('u1','u1@legacy.test','x','ACTIVE',NOW(),NOW()),
        ('u2','u2@legacy.test','x','ACTIVE',NOW(),NOW()),
        ('u3','u3@legacy.test','x','ACTIVE',NOW(),NOW()),
        ('u4','u4@legacy.test','x','ACTIVE',NOW(),NOW()),
        ('u5','u5@legacy.test','x','ACTIVE',NOW(),NOW()),
        ('clin','clin@legacy.test','x','ACTIVE',NOW(),NOW());

      INSERT INTO "ConsentPolicy" ("id","type","purposeKey","version","title","summary","policyText","status","effectiveAt","createdAt","updatedAt")
      VALUES ('pol_cycle_v1','AI_PROCESSING','CYCLE_PREDICTION','1.0','Cycle predictions','Summary','Historic policy text','ACTIVE','${T0}','${T0}','${T0}');

      INSERT INTO "HealthConsent" ("id","userId","policyId","type","status","purposeKey","policyVersion","purpose","grantedAt","withdrawnAt","createdAt") VALUES
        -- no policy and no purpose
        ('hc1','u1',NULL,'AI_PROCESSING','GRANTED',NULL,'v0','legacy free text','${T0}',NULL,'${T0}'),
        -- purpose but no policy
        ('hc2','u2',NULL,'AI_PROCESSING','GRANTED','CYCLE_PREDICTION','v0',NULL,'${T0}',NULL,'${T0}'),
        -- policy but no purpose (partially populated)
        ('hc3','u3','pol_cycle_v1','AI_PROCESSING','GRANTED',NULL,'1.0',NULL,'${T0}',NULL,'${T0}'),
        -- complete, valid decision (control: must stay authorised)
        ('hc4','u4','pol_cycle_v1','AI_PROCESSING','GRANTED','CYCLE_PREDICTION','1.0','Summary','${T0}',NULL,'${T0}'),
        -- withdrawal without a policy
        ('hc5a','u5',NULL,'AI_PROCESSING','GRANTED','CYCLE_PREDICTION','v0',NULL,'${T0}',NULL,'${T0}'),
        ('hc5b','u5',NULL,'AI_PROCESSING','WITHDRAWN','CYCLE_PREDICTION','v0',NULL,NULL,'${T1}','${T1}'),
        -- other type without a policy (a second legacy policy)
        ('hc6','u1',NULL,'DOCUMENT_PROCESSING','GRANTED','DOCUMENT_REVIEW','v0',NULL,'${T0}',NULL,'${T1}');

      INSERT INTO "SharePermission" ("id","ownerId","recipientId","scopes","purposeKey","status","grantedAt","acceptedAt","createdAt","updatedAt") VALUES
        ('sp_legacy','u1','clin',ARRAY['LAB_RESULTS'],NULL,'ACTIVE','${T0}','${T0}','${T0}','${T0}'),
        ('sp_valid','u2','clin',ARRAY['LAB_RESULTS'],'CLINICAL_CARE','ACTIVE','${T0}','${T0}','${T0}','${T0}');
    `);

    originalDecisions = await decisionSnapshot();
    originalShares = await shareSnapshot();
  }, 180_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('a failed migration changes nothing and recovers with migrate resolve', async () => {
    // Make the migration fail part-way: its trigger function already exists.
    await db.exec(`CREATE FUNCTION "femme_consent_policy_guard"() RETURNS trigger AS $$ BEGIN RETURN NEW; END $$ LANGUAGE plpgsql;`);

    const failed = migrateDeploy(db.url);
    expect(failed.ok).toBe(false);
    expect(failed.output).toContain(GOVERNANCE_MIGRATION);

    // Atomic: nothing from the migration was applied.
    expect(await columnExists('ConsentPolicy', 'reviewStatus')).toBe(false);
    expect(await columnExists('HealthConsent', 'legacyBackfill')).toBe(false);
    expect(await decisionSnapshot()).toEqual(originalDecisions);
    expect(await shareSnapshot()).toEqual(originalShares);

    // Documented recovery: remove the cause, mark rolled back, deploy again.
    await db.exec(`DROP FUNCTION "femme_consent_policy_guard"();`);
    migrateResolveRolledBack(db.url, GOVERNANCE_MIGRATION);
    const recovered = migrateDeploy(db.url);
    expect(recovered.ok, recovered.output).toBe(true);
  }, 180_000);

  it('backfills only what was missing, keeps provenance and marks every backfilled row legacy', async () => {
    const rows = await db.query<Record<string, any>>(
      `SELECT "id", "userId", "policyId", "purposeKey", "status"::text AS status, "grantedAt", "withdrawnAt",
              "createdAt", "policyVersion", "purpose", "legacyBackfill", "policyContentSha256"
       FROM "HealthConsent" ORDER BY "id"`,
    );
    const byId = new Map(rows.map((row) => [row.id, row]));
    const decision = (id: string) => {
      const found = byId.get(id);
      expect(found, `decision ${id}`).toBeDefined();
      return found!;
    };
    const original = new Map(originalDecisions.map((row) => [row.id as string, row]));

    // Who decided, what, and when never change.
    for (const row of rows) {
      const before = original.get(row.id)!;
      for (const column of ['userId', 'status', 'grantedAt', 'withdrawnAt', 'createdAt', 'policyVersion', 'purpose']) {
        expect(row[column], `${row.id}.${column}`).toEqual(before[column]);
      }
      // Pre-M1.3 decisions never claim a recorded policy text hash.
      expect(row.policyContentSha256).toBeNull();
    }

    expect(byId.get('hc1')).toMatchObject({ purposeKey: 'LEGACY_UNSPECIFIED' });
    expect(decision('hc1').policyId).toMatch(/^cpol_legacy_/);
    expect(decision('hc1').legacyBackfill).toMatchObject({
      migration: GOVERNANCE_MIGRATION,
      originalPolicyId: null,
      originalPurposeKey: null,
    });

    expect(byId.get('hc2')).toMatchObject({ purposeKey: 'CYCLE_PREDICTION' });
    expect(decision('hc2').policyId).toMatch(/^cpol_legacy_/);
    expect(decision('hc2').legacyBackfill).toMatchObject({ originalPolicyId: null, originalPurposeKey: 'CYCLE_PREDICTION' });

    // Partially populated: the real policy link is kept, the missing purpose
    // is NOT inferred from the policy (that would newly authorise it).
    expect(byId.get('hc3')).toMatchObject({ policyId: 'pol_cycle_v1', purposeKey: 'LEGACY_UNSPECIFIED' });
    expect(decision('hc3').legacyBackfill).toMatchObject({ originalPolicyId: 'pol_cycle_v1', originalPurposeKey: null });

    // Complete decisions are untouched.
    expect(byId.get('hc4')).toMatchObject({ policyId: 'pol_cycle_v1', purposeKey: 'CYCLE_PREDICTION', legacyBackfill: null });

    for (const id of ['hc1', 'hc2', 'hc3', 'hc5a', 'hc5b', 'hc6']) {
      expect(decision(id).legacyBackfill.note).toContain('not evidence of informed consent');
    }

    // Legacy policies are retired relationship records, never consent text.
    const legacyPolicies = await db.query<Record<string, any>>(
      `SELECT "id", "status"::text AS status, "isLegacy", "effectiveAt", "policyText", "reviewStatus"::text AS "reviewStatus"
       FROM "ConsentPolicy" WHERE "isLegacy"`,
    );
    expect(legacyPolicies.length).toBe(3); // AI_PROCESSING/LEGACY_UNSPECIFIED, AI_PROCESSING/CYCLE_PREDICTION, DOCUMENT_PROCESSING/DOCUMENT_REVIEW
    for (const policy of legacyPolicies) {
      expect(policy).toMatchObject({ status: 'RETIRED', isLegacy: true, effectiveAt: null, reviewStatus: 'NOT_LEGALLY_REVIEWED' });
      expect(policy.policyText).toContain('NOT A CONSENT POLICY');
    }

    // Shares: placeholder purpose that matches nothing; status unchanged.
    const shares = await db.query<Record<string, any>>(
      `SELECT "id", "purposeKey", "status"::text AS status, "legacyBackfill" FROM "SharePermission" ORDER BY "id"`,
    );
    expect(shares.find((row) => row.id === 'sp_legacy')).toMatchObject({
      purposeKey: 'LEGACY_UNSPECIFIED_PURPOSE',
      status: 'ACTIVE',
    });
    const legacyShare = shares.find((row) => row.id === 'sp_legacy');
    expect(legacyShare, 'share sp_legacy').toBeDefined();
    expect(legacyShare!.legacyBackfill).toMatchObject({ originalPurposeKey: null });
    expect(shares.find((row) => row.id === 'sp_valid')).toMatchObject({ purposeKey: 'CLINICAL_CARE', legacyBackfill: null });
  });

  it('changes no access outcome: legacy decisions and shares stay denied, valid ones keep working', async () => {
    await services(async ({ consent, access, lifecycle, prisma }) => {
      const check = (userId: string) => consent.checkConsent(userId, 'AI_PROCESSING', 'CYCLE_PREDICTION');

      // Same outcomes as the pre-M1.3 code: a decision only authorises when it
      // is the latest for the purpose and references the active policy.
      expect(await check('u1')).toEqual({ authorized: false, reason: 'NO_CONSENT_DECISION' });
      expect(await check('u2')).toEqual({ authorized: false, reason: 'RECONSENT_REQUIRED' });
      expect(await check('u3')).toEqual({ authorized: false, reason: 'NO_CONSENT_DECISION' });
      expect(await check('u4')).toMatchObject({ authorized: true, decisionId: 'hc4' });
      expect(await check('u5')).toEqual({ authorized: false, reason: 'CONSENT_NOT_GRANTED' });

      const readAs = (ownerId: string) =>
        prisma.$transaction((tx) =>
          access.authorize(tx, {
            actorId: 'clin',
            ownerId,
            resourceType: 'LAB_RESULT',
            resourceId: `lab-${ownerId}`,
            action: 'READ',
            requiredScope: 'LAB_RESULTS',
            purpose: 'CLINICAL_CARE',
          }),
        );

      expect(await readAs('u1')).toEqual({ authorized: false, reason: 'PURPOSE_MISMATCH' });
      expect(await readAs('u2')).toMatchObject({ authorized: true, reason: 'SHARED_PERMISSION' });

      // A legacy record cannot be activated or granted against.
      const legacy = await prisma.consentPolicy.findFirstOrThrow({ where: { isLegacy: true, purposeKey: 'CYCLE_PREDICTION' } });
      await expect(lifecycle.activatePolicy(legacy.id)).rejects.toThrow(ConflictException);
      await expect(consent.grantConsent('u1', { policyId: legacy.id, accepted: true })).rejects.toThrow(NotFoundException);
    });
  });

  it('rolls back exactly to the original values, and re-applies identically', async () => {
    await rollback();

    expect(await decisionSnapshot()).toEqual(originalDecisions);
    expect(await shareSnapshot()).toEqual(originalShares);
    expect(await db.query(`SELECT 1 FROM "ConsentPolicy" WHERE "id" LIKE 'cpol\\_%'`)).toEqual([]);

    expect(migrateDeploy(db.url).ok).toBe(true);
    const legacyRows = await db.query(`SELECT 1 FROM "HealthConsent" WHERE "legacyBackfill" IS NOT NULL`);
    expect(legacyRows).toHaveLength(6);
  }, 180_000);

  it('refuses to roll back when that would lose consent evidence', async () => {
    await db.exec(`
      UPDATE "ConsentPolicy" SET "status" = 'ACTIVE', "effectiveAt" = NOW() WHERE "id" = 'cpol_placeholder_research';
      INSERT INTO "HealthConsent" ("id","userId","policyId","type","status","purposeKey","policyVersion","grantedAt")
      VALUES ('hc_new','u4','cpol_placeholder_research','RESEARCH','GRANTED','RESEARCH','0.1-placeholder',NOW());
    `);
    const before = await decisionSnapshot();

    await expect(rollback()).rejects.toThrow(/Rollback refused/);

    expect(await columnExists('HealthConsent', 'legacyBackfill')).toBe(true);
    expect(await decisionSnapshot()).toEqual(before);
  });
});
