import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { runConsentAdmin, type CliIo } from '../src/cli/consent-admin.js';
import { ConsentAdminModule } from '../src/cli/consent-admin.module.js';
import {
  CONSENT_PURPOSE_LIST,
  NOT_LEGALLY_REVIEWED_MARKER,
  PLACEHOLDER_POLICY_VERSION,
} from '../src/modules/consent/consent-purposes.js';
import { createScratchDatabase, migrateDeploy, withEnvironment, type ScratchDatabase } from './helpers/scratch-database.js';

/**
 * CON-003 fresh-database bootstrap, the audited administration CLI and the
 * production safeguards (ADR-033, ADR-034). Every test runs against a
 * scratch database migrated from empty with `prisma migrate deploy`.
 */
describe('Consent bootstrap and policy administration (fresh database e2e)', () => {
  let db: ScratchDatabase;
  const OPERATOR = 'e2e.consent.operator';
  const REASON = 'M1.3 automated bootstrap verification';

  interface PolicyRow {
    id: string;
    type: string;
    purposeKey: string;
    version: string;
    status: string;
    reviewStatus: string;
    title: string;
    policyText: string;
    contentSha256: string | null;
    isLegacy: boolean;
  }

  const policies = () =>
    db.query<PolicyRow>(
      `SELECT "id", "type"::text AS type, "purposeKey", "version", "status"::text AS status,
              "reviewStatus"::text AS "reviewStatus", "title", "policyText", "contentSha256", "isLegacy"
       FROM "ConsentPolicy" ORDER BY "purposeKey", "version"`,
    );

  /** Runs the real CLI entry point in-process against the scratch database. */
  async function cli(
    args: string[],
    env: Record<string, string | undefined> = {},
  ): Promise<{ code: number; out: string; err: string }> {
    let out = '';
    let err = '';
    const io: CliIo = { out: (line) => (out += `${line}\n`), err: (line) => (err += `${line}\n`) };

    const code = await withEnvironment(
      {
        DATABASE_URL: db.url,
        NODE_ENV: 'test',
        CONSENT_ADMIN_OPERATORS: `${OPERATOR},second.operator`,
        ...env,
      },
      () =>
        runConsentAdmin(args, io, () =>
          NestFactory.createApplicationContext(ConsentAdminModule, { logger: false }),
        ),
    );

    return { code, out, err };
  }

  const auth = (reason = REASON) => ['--operator', OPERATOR, '--reason', reason];

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m13_fresh');
    const migrated = migrateDeploy(db.url);
    expect(migrated.ok, migrated.output).toBe(true);
  }, 120_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('seeds exactly one DRAFT placeholder per registered purpose, none active, all marked NOT LEGALLY REVIEWED', async () => {
    const rows = await policies();

    expect(rows.map((row) => `${row.type}/${row.purposeKey}`).sort()).toEqual(
      CONSENT_PURPOSE_LIST.map((purpose) => `${purpose.consentType}/${purpose.key}`).sort(),
    );

    for (const row of rows) {
      expect(row).toMatchObject({
        version: PLACEHOLDER_POLICY_VERSION,
        status: 'DRAFT',
        reviewStatus: 'NOT_LEGALLY_REVIEWED',
        isLegacy: false,
      });
      expect(row.title).toContain(NOT_LEGALLY_REVIEWED_MARKER);
      expect(row.policyText).toContain(NOT_LEGALLY_REVIEWED_MARKER);
      expect(row.contentSha256).toMatch(/^[a-f0-9]{64}$/);
    }
  });

  it('refuses operators that are not allow-listed, and a missing reason, and audits both refusals', async () => {
    const stranger = await cli(['bootstrap', '--operator', 'someone.else', '--reason', REASON]);
    expect(stranger.code).toBe(2);
    expect(stranger.err).toContain('CONSENT_ADMIN_NOT_AUTHORISED');

    const noReason = await cli(['bootstrap', '--operator', OPERATOR]);
    expect(noReason.code).toBe(2);

    const noOperators = await cli(['bootstrap', ...auth()], { CONSENT_ADMIN_OPERATORS: '' });
    expect(noOperators.code).toBe(2);

    expect((await policies()).filter((row) => row.status === 'ACTIVE')).toEqual([]);

    const denials = await db.query<{ metadata: Record<string, unknown> }>(
      `SELECT "metadata" FROM "AuditEvent" WHERE "resourceType" = 'CONSENT_POLICY_ADMINISTRATION' AND "action" = 'ACCESS_DENIED'`,
    );
    expect(denials).toHaveLength(3);
    expect(denials.map((row) => row.metadata.operator)).toContain('someone.else');
    expect(denials.every((row) => typeof row.metadata.osUser === 'string' && typeof row.metadata.host === 'string')).toBe(true);
  });

  it('refuses to bootstrap placeholder policies outside development and test', async () => {
    for (const env of ['production', 'staging', undefined]) {
      // --emergency (ADR-040) gets past the CLI gate; the placeholder rule must still refuse.
      const result = await cli(['bootstrap', ...auth(), '--confirm-production', '--emergency'], { NODE_ENV: env });
      expect(result.code, `NODE_ENV=${env}`).toBe(2);
      expect(result.err).toContain('PLACEHOLDER_POLICY_ACTIVATION_BLOCKED');
    }

    expect((await policies()).filter((row) => row.status === 'ACTIVE')).toEqual([]);
  });

  it('bootstraps every CURRENT purpose to ACTIVE in test, keeps PLANNED purposes DRAFT, and audits each activation', async () => {
    const result = await cli(['bootstrap', ...auth()]);
    expect(result.code, result.err).toBe(0);

    const rows = await policies();
    for (const purpose of CONSENT_PURPOSE_LIST) {
      const row = rows.find((candidate) => candidate.purposeKey === purpose.key);
      expect(row?.status, purpose.key).toBe(purpose.lifecycle === 'CURRENT' ? 'ACTIVE' : 'DRAFT');
    }

    const audits = await db.query<{ resourceId: string; occurredAt: Date; metadata: Record<string, unknown> }>(
      `SELECT "resourceId", "occurredAt", "metadata" FROM "AuditEvent"
       WHERE "resourceType" = 'CONSENT_POLICY' AND "metadata"->>'decision' = 'ACTIVATED'`,
    );
    expect(audits).toHaveLength(16);
    for (const audit of audits) {
      expect(audit.metadata).toMatchObject({
        channel: 'cli',
        operator: OPERATOR,
        reason: REASON,
        environment: 'test',
        reviewStatus: 'NOT_LEGALLY_REVIEWED',
        version: PLACEHOLDER_POLICY_VERSION,
      });
      expect(audit.metadata.contentSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(audit.occurredAt).toBeInstanceOf(Date);
    }

    const command = await db.query<{ metadata: Record<string, unknown> }>(
      `SELECT "metadata" FROM "AuditEvent" WHERE "resourceType" = 'CONSENT_POLICY_ADMINISTRATION' AND "metadata"->>'command' = 'bootstrap' AND "metadata"->>'decision' = 'SUCCEEDED'`,
    );
    expect(command).toHaveLength(1);
    expect((command[0].metadata.details as { activated: string[] }).activated).toHaveLength(16);

    // Idempotent: a second run activates nothing new.
    const again = await cli(['bootstrap', ...auth()]);
    expect(again.code).toBe(0);
    expect(JSON.parse(again.out)).toMatchObject({ activated: [] });
    expect(JSON.parse(again.out).alreadyActive).toHaveLength(16);
  });

  it('refuses to activate a PLANNED purpose even when asked explicitly', async () => {
    const planned = (await policies()).find((row) => row.purposeKey === 'WEARABLE_DATA');
    const result = await cli(['activate', '--policy', planned!.id, ...auth()]);

    expect(result.code).toBe(2);
    expect(result.err).toContain('PLANNED purpose');
    expect((await policies()).find((row) => row.purposeKey === 'WEARABLE_DATA')?.status).toBe('DRAFT');
  });

  it('in production: imports reviewed text, refuses placeholders, and activates reviewed text only with confirmation', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'femme-consent-'));
    const reviewed = join(dir, 'reviewed.json');
    const placeholderLike = join(dir, 'placeholder.json');

    await writeFile(
      reviewed,
      JSON.stringify({
        purposeKey: 'DOCUMENT_REVIEW',
        version: '1.0',
        title: 'Reading values from your medical documents',
        summary: 'We extract values from documents you upload so you can confirm them.',
        policyText: 'E2E reviewed policy text for document extraction. Withdraw at any time.',
        approvedBy: 'counsel.reviewer',
        reviewReference: 'LEGAL-E2E-001',
      }),
    );
    await writeFile(
      placeholderLike,
      JSON.stringify({
        purposeKey: 'DOCUMENT_REVIEW',
        version: '1.1',
        title: 'Document extraction',
        summary: 'Summary',
        policyText: 'PLACEHOLDER text that was never reviewed.',
        approvedBy: 'counsel.reviewer',
        reviewReference: 'LEGAL-E2E-002',
      }),
    );

    const production = { NODE_ENV: 'production' };

    // A placeholder can never be imported as reviewed.
    const rejected = await cli(['import-reviewed', '--file', placeholderLike, ...auth(), '--confirm-production', '--emergency'], production);
    expect(rejected.code).toBe(1);
    expect(rejected.err).toContain('placeholder markers');

    // Without --confirm-production nothing changes in production.
    const unconfirmed = await cli(['import-reviewed', '--file', reviewed, ...auth(), '--emergency'], production);
    expect(unconfirmed.code).toBe(2);

    // Since M1.4 (ADR-040) the CLI outside development/test is emergency-only.
    const notEmergency = await cli(['import-reviewed', '--file', reviewed, ...auth(), '--confirm-production'], production);
    expect(notEmergency.code).toBe(2);
    expect(notEmergency.err).toContain('--emergency');
    const emergencyRefusals = await db.query<{ metadata: Record<string, any> }>(
      `SELECT "metadata" FROM "AuditEvent" WHERE "resourceType" = 'CONSENT_POLICY_ADMINISTRATION' AND "metadata"->'details'->>'reason' = 'EMERGENCY_FLAG_MISSING'`,
    );
    expect(emergencyRefusals.length).toBeGreaterThanOrEqual(1);

    const imported = await cli(['import-reviewed', '--file', reviewed, ...auth(), '--confirm-production', '--emergency'], production);
    expect(imported.code, imported.err).toBe(0);
    const reviewedPolicy = JSON.parse(imported.out) as { id: string; status: string; reviewStatus: string };
    expect(reviewedPolicy).toMatchObject({ status: 'DRAFT', reviewStatus: 'LEGALLY_REVIEWED' });

    // A DRAFT placeholder (NOT LEGALLY REVIEWED) is refused in production.
    await db.query(
      `INSERT INTO "ConsentPolicy" ("id","type","purposeKey","version","title","summary","policyText","status","createdAt","updatedAt")
       VALUES ('e2e_prod_placeholder','ANALYTICS','ANALYTICS','0.2-placeholder','Draft analytics policy','Draft','Unreviewed draft text','DRAFT',NOW(),NOW())`,
    );
    const blocked = await cli(['activate', '--policy', 'e2e_prod_placeholder', ...auth(), '--confirm-production', '--emergency'], production);
    expect(blocked.code).toBe(2);
    expect(blocked.err).toContain('PLACEHOLDER_POLICY_ACTIVATION_BLOCKED');
    expect((await policies()).find((row) => row.id === 'e2e_prod_placeholder')?.status).toBe('DRAFT');

    const activated = await cli(['activate', '--policy', reviewedPolicy.id, ...auth(), '--confirm-production', '--emergency'], production);
    expect(activated.code, activated.err).toBe(0);

    const rows = await policies();
    const documentPolicies = rows.filter((row) => row.purposeKey === 'DOCUMENT_REVIEW');
    expect(documentPolicies.find((row) => row.id === reviewedPolicy.id)?.status).toBe('ACTIVE');
    // The placeholder it replaced was retired in the same transaction.
    expect(documentPolicies.find((row) => row.version === PLACEHOLDER_POLICY_VERSION)?.status).toBe('RETIRED');

    const importAudit = await db.query<{ metadata: Record<string, unknown> }>(
      `SELECT "metadata" FROM "AuditEvent" WHERE "resourceId" = $1 AND "metadata"->>'decision' = 'REVIEWED_POLICY_IMPORTED'`,
      [reviewedPolicy.id],
    );
    expect(importAudit[0]?.metadata).toMatchObject({
      reviewApprovedBy: 'counsel.reviewer',
      reviewReference: 'LEGAL-E2E-001',
      operator: OPERATOR,
      environment: 'production',
    });
  });

  it('retires a policy with an audit record', async () => {
    const analytics = (await policies()).find((row) => row.purposeKey === 'ANALYTICS' && row.status === 'ACTIVE')!;
    const result = await cli(['retire', '--policy', analytics.id, ...auth('Retiring analytics placeholder in e2e')]);

    expect(result.code).toBe(0);
    expect((await policies()).find((row) => row.id === analytics.id)?.status).toBe('RETIRED');

    const audit = await db.query<{ metadata: Record<string, unknown> }>(
      `SELECT "metadata" FROM "AuditEvent" WHERE "resourceId" = $1 AND "metadata"->>'decision' = 'RETIRED'`,
      [analytics.id],
    );
    expect(audit[0]?.metadata).toMatchObject({ operator: OPERATOR, reason: 'Retiring analytics placeholder in e2e' });
  });

  it('enforces policy and decision integrity in the database itself', async () => {
    const active = (await policies()).find((row) => row.status === 'ACTIVE')!;

    // Content of a non-DRAFT policy is immutable.
    await expect(
      db.query(`UPDATE "ConsentPolicy" SET "policyText" = 'changed' WHERE "id" = $1`, [active.id]),
    ).rejects.toThrow(/immutable once it leaves DRAFT/);

    // A placeholder can never be relabelled as legally reviewed.
    await expect(
      db.query(
        `UPDATE "ConsentPolicy" SET "reviewStatus" = 'LEGALLY_REVIEWED', "reviewApprovedBy" = 'x', "reviewApprovedAt" = NOW(), "reviewReference" = 'x' WHERE "id" = $1`,
        [active.id],
      ),
    ).rejects.toThrow(/review attestation/);

    // Reviewed text cannot carry the placeholder marker, and needs an attestation.
    await expect(
      db.query(
        `INSERT INTO "ConsentPolicy" ("id","type","purposeKey","version","title","summary","policyText","status","reviewStatus","reviewApprovedBy","reviewApprovedAt","reviewReference","createdAt","updatedAt")
         VALUES ('bad1','RESEARCH','RESEARCH','9.0','Research','S','Text — NOT LEGALLY REVIEWED','DRAFT','LEGALLY_REVIEWED','a',NOW(),'r',NOW(),NOW())`,
      ),
    ).rejects.toThrow(/reviewed_has_no_placeholder_marker/);
    await expect(
      db.query(
        `INSERT INTO "ConsentPolicy" ("id","type","purposeKey","version","title","summary","policyText","status","reviewStatus","createdAt","updatedAt")
         VALUES ('bad2','RESEARCH','RESEARCH','9.1','Research','S','Text','DRAFT','LEGALLY_REVIEWED',NOW(),NOW())`,
      ),
    ).rejects.toThrow(/review_attested/);

    // A legacy record can never be active.
    await expect(
      db.query(
        `INSERT INTO "ConsentPolicy" ("id","type","purposeKey","version","title","summary","policyText","status","isLegacy","createdAt","updatedAt")
         VALUES ('bad3','RESEARCH','RESEARCH','9.2','L','S','T','ACTIVE',true,NOW(),NOW())`,
      ),
    ).rejects.toThrow(/legacy_is_retired/);

    // New rows cannot use the reserved legacy purpose keys.
    await db.query(
      `INSERT INTO "User" ("id","email","passwordHash","status","updatedAt") VALUES ('u_guard','guard@femme.test','x','ACTIVE',NOW())`,
    );
    await expect(
      db.query(
        `INSERT INTO "HealthConsent" ("id","userId","policyId","type","status","purposeKey","policyVersion")
         VALUES ('hc_guard','u_guard',$1,'RESEARCH','GRANTED','LEGACY_UNSPECIFIED','x')`,
        [active.id],
      ),
    ).rejects.toThrow(/legacy_purpose_only_backfilled/);

    // Decisions are append-only.
    await db.query(
      `INSERT INTO "HealthConsent" ("id","userId","policyId","type","status","purposeKey","policyVersion","grantedAt")
       VALUES ('hc_ok','u_guard',$1,$2::"ConsentType",'GRANTED',$3,$4,NOW())`,
      [active.id, active.type, active.purposeKey, active.version],
    );
    await expect(
      db.query(`UPDATE "HealthConsent" SET "status" = 'WITHDRAWN' WHERE "id" = 'hc_ok'`),
    ).rejects.toThrow(/append-only/);
    await expect(
      db.query(`UPDATE "HealthConsent" SET "policyId" = $1 WHERE "id" = 'hc_ok'`, ['bad']),
    ).rejects.toThrow(/append-only|foreign key/);
  });

  it('keeps exactly one active policy per purpose when two operators bootstrap concurrently', async () => {
    const second = await createScratchDatabase('femme_m13_race');

    try {
      expect(migrateDeploy(second.url).ok).toBe(true);
      const original = db;
      db = second;

      try {
        const [a, b] = await Promise.all([cli(['bootstrap', ...auth()]), cli(['bootstrap', ...auth()])]);
        expect([a.code, b.code]).toEqual([0, 0]);
      } finally {
        db = original;
      }

      const active = await second.query<{ purposeKey: string; count: string }>(
        `SELECT "purposeKey", COUNT(*)::text AS count FROM "ConsentPolicy" WHERE "status" = 'ACTIVE' GROUP BY "purposeKey"`,
      );
      expect(active).toHaveLength(16);
      expect(active.every((row) => row.count === '1')).toBe(true);

      const activations = await second.query(
        `SELECT 1 FROM "AuditEvent" WHERE "metadata"->>'decision' = 'ACTIVATED'`,
      );
      expect(activations).toHaveLength(16);
    } finally {
      await second.drop();
    }
  }, 120_000);
});
