import type { PrismaService } from '../../src/database/prisma/prisma.service.js';

/**
 * Teardown for staff accounts created by e2e suites (TD-58).
 *
 * `createStaff` registers every account it creates here, before anything else
 * can fail. Each suite calls `removeTestStaff` from `afterAll`, which runs even
 * when a test or `beforeAll` fails. Vitest isolates modules per test file, so
 * the registry only ever holds the current file's accounts.
 *
 * Ownership: only the registered accounts and, transitively, accounts they
 * invited are test-owned. Nothing else is touched: no other staff account and
 * no audit event, role, grant or review that does not reference a test-owned
 * account.
 */
const registered = new Set<string>();

/** Marks a staff account as created by the current test file. */
export function registerTestStaff(staffId: string): void {
  registered.add(staffId);
}

/** Staff accounts the current test file has registered and not yet removed. */
export function registeredTestStaff(): string[] {
  return [...registered];
}

/**
 * Deletes the given test-owned staff accounts (by default every account the
 * current file registered), the accounts they invited, and the evidence that
 * references them, in one transaction. Returns the removed account ids.
 *
 * Append-only evidence is removed only inside that transaction:
 * - audit events through the database's own transaction-local purge setting
 *   (`femme.audit_retention_purge`, ADR-039), so the audit guard stays enabled;
 * - access reviews with their guard disabled by `ALTER TABLE` inside the
 *   transaction. DDL is transactional and holds an exclusive table lock, so no
 *   other session ever sees the guard disabled, and a failure rolls it back.
 */
export async function removeTestStaff(prisma: PrismaService, staffIds: readonly string[] = registeredTestStaff()): Promise<string[]> {
  if (staffIds.length === 0) return [];

  const removed = await prisma.$transaction(
    async (tx) => {
      const owned = await tx.$queryRaw<{ id: string }[]>`
        WITH RECURSIVE owned(id) AS (
          SELECT "id" FROM "StaffAccount" WHERE "id" = ANY(${[...staffIds]}::text[])
          UNION
          SELECT invited."id" FROM "StaffAccount" invited JOIN owned ON invited."invitedById" = owned."id"
        )
        SELECT "id" FROM owned`;
      const ids = owned.map((row) => row.id);
      if (ids.length === 0) return [];

      await tx.$queryRaw`SELECT set_config('femme.audit_retention_purge', 'on', true)`;
      await tx.$executeRaw`DELETE FROM "AuditEvent" WHERE "staffActorId" = ANY(${ids}::text[])`;

      const [{ reviews }] = await tx.$queryRaw<{ reviews: number }[]>`
        SELECT count(*)::int AS reviews FROM "StaffAccessReview" WHERE "reviewerId" = ANY(${ids}::text[])`;
      if (reviews > 0) {
        await tx.$executeRawUnsafe(`ALTER TABLE "StaffAccessReview" DISABLE TRIGGER "StaffAccessReview_guard"`);
        await tx.$executeRaw`DELETE FROM "StaffAccessReview" WHERE "reviewerId" = ANY(${ids}::text[])`;
        await tx.$executeRawUnsafe(`ALTER TABLE "StaffAccessReview" ENABLE TRIGGER "StaffAccessReview_guard"`);
      }

      // M3.3 rule rows reference staff and evidence sources with RESTRICT. Only rows that
      // reference a test-owned account are removed, with the guards lifted by transactional DDL.
      // This runs before the evidence-source cleanup below, which would otherwise be blocked.
      const [{ rules }] = await tx.$queryRaw<{ rules: number }[]>`
        SELECT (
          (SELECT count(*) FROM "RuleDefinition" WHERE "createdById" = ANY(${ids}::text[]))
          + (SELECT count(*) FROM "RuleVersion" WHERE "authorId" = ANY(${ids}::text[]) OR "reviewerId" = ANY(${ids}::text[]))
          + (SELECT count(*) FROM "RuleVersionEvidence" WHERE "evidenceSourceId" IN (
              SELECT "id" FROM "EvidenceSource" WHERE "createdById" = ANY(${ids}::text[]) OR "assessedById" = ANY(${ids}::text[]) OR "retiredById" = ANY(${ids}::text[])))
        )::int AS rules`;
      if (rules > 0) {
        await tx.$executeRawUnsafe(`ALTER TABLE "RuleUsage" DISABLE TRIGGER "RuleUsage_guard"`);
        await tx.$executeRawUnsafe(`ALTER TABLE "RuleVersion" DISABLE TRIGGER "RuleVersion_delete_guard"`);
        await tx.$executeRawUnsafe(`ALTER TABLE "RuleVersionEvidence" DISABLE TRIGGER "RuleVersionEvidence_guard"`);
        await tx.$executeRaw`
          DELETE FROM "RuleUsage" WHERE "ruleVersionId" IN (
            SELECT "id" FROM "RuleVersion" WHERE "authorId" = ANY(${ids}::text[]) OR "reviewerId" = ANY(${ids}::text[])
               OR "ruleDefinitionId" IN (SELECT "id" FROM "RuleDefinition" WHERE "createdById" = ANY(${ids}::text[])))`;
        // M3.2: content that cites these rule versions would block their removal (RESTRICT).
        await tx.$executeRawUnsafe(`ALTER TABLE "ContentVersionRule" DISABLE TRIGGER "ContentVersionRule_guard"`);
        await tx.$executeRaw`
          DELETE FROM "ContentVersionRule" WHERE "ruleVersionId" IN (
            SELECT "id" FROM "RuleVersion" WHERE "authorId" = ANY(${ids}::text[]) OR "reviewerId" = ANY(${ids}::text[])
               OR "ruleDefinitionId" IN (SELECT "id" FROM "RuleDefinition" WHERE "createdById" = ANY(${ids}::text[])))`;
        await tx.$executeRawUnsafe(`ALTER TABLE "ContentVersionRule" ENABLE TRIGGER "ContentVersionRule_guard"`);
        await tx.$executeRaw`
          DELETE FROM "RuleVersion"
          WHERE "authorId" = ANY(${ids}::text[]) OR "reviewerId" = ANY(${ids}::text[])
             OR "ruleDefinitionId" IN (SELECT "id" FROM "RuleDefinition" WHERE "createdById" = ANY(${ids}::text[]))`;
        await tx.$executeRaw`DELETE FROM "RuleDefinition" WHERE "createdById" = ANY(${ids}::text[])`;
        await tx.$executeRaw`
          DELETE FROM "RuleVersionEvidence"
          WHERE "evidenceSourceId" IN (
            SELECT "id" FROM "EvidenceSource"
            WHERE "createdById" = ANY(${ids}::text[]) OR "assessedById" = ANY(${ids}::text[]) OR "retiredById" = ANY(${ids}::text[]))`;
        await tx.$executeRawUnsafe(`ALTER TABLE "RuleUsage" ENABLE TRIGGER "RuleUsage_guard"`);
        await tx.$executeRawUnsafe(`ALTER TABLE "RuleVersion" ENABLE TRIGGER "RuleVersion_delete_guard"`);
        await tx.$executeRawUnsafe(`ALTER TABLE "RuleVersionEvidence" ENABLE TRIGGER "RuleVersionEvidence_guard"`);
      }

      // M3.1 governance rows reference staff with RESTRICT. Only rows that reference a
      // test-owned account are removed; the guards are lifted by transactional DDL like
      // the access-review guard above.
      const [{ governance }] = await tx.$queryRaw<{ governance: number }[]>`
        SELECT (
          (SELECT count(*) FROM "EvidenceSource" WHERE "createdById" = ANY(${ids}::text[]) OR "assessedById" = ANY(${ids}::text[]) OR "retiredById" = ANY(${ids}::text[]))
          + (SELECT count(*) FROM "ContentItem" WHERE "createdById" = ANY(${ids}::text[]))
          + (SELECT count(*) FROM "ContentVersion" WHERE "authorId" = ANY(${ids}::text[]) OR "reviewerId" = ANY(${ids}::text[]))
        )::int AS governance`;
      if (governance > 0) {
        await tx.$executeRawUnsafe(`ALTER TABLE "ContentVersion" DISABLE TRIGGER "ContentVersion_delete_guard"`);
        await tx.$executeRawUnsafe(`ALTER TABLE "ContentVersionEvidence" DISABLE TRIGGER "ContentVersionEvidence_guard"`);
        await tx.$executeRaw`
          DELETE FROM "ContentVersion"
          WHERE "authorId" = ANY(${ids}::text[]) OR "reviewerId" = ANY(${ids}::text[])
             OR "contentItemId" IN (SELECT "id" FROM "ContentItem" WHERE "createdById" = ANY(${ids}::text[]))`;
        await tx.$executeRaw`DELETE FROM "ContentItem" WHERE "createdById" = ANY(${ids}::text[])`;
        await tx.$executeRaw`
          DELETE FROM "ContentVersionEvidence"
          WHERE "evidenceSourceId" IN (
            SELECT "id" FROM "EvidenceSource"
            WHERE "createdById" = ANY(${ids}::text[]) OR "assessedById" = ANY(${ids}::text[]) OR "retiredById" = ANY(${ids}::text[]))`;
        await tx.$executeRaw`
          DELETE FROM "EvidenceSource"
          WHERE "createdById" = ANY(${ids}::text[]) OR "assessedById" = ANY(${ids}::text[]) OR "retiredById" = ANY(${ids}::text[])`;
        await tx.$executeRawUnsafe(`ALTER TABLE "ContentVersion" ENABLE TRIGGER "ContentVersion_delete_guard"`);
        await tx.$executeRawUnsafe(`ALTER TABLE "ContentVersionEvidence" ENABLE TRIGGER "ContentVersionEvidence_guard"`);
      }

      await tx.$executeRaw`
        DELETE FROM "StaffAccessGrant"
        WHERE "requestedById" = ANY(${ids}::text[]) OR "approvedById" = ANY(${ids}::text[])
           OR "revokedById" = ANY(${ids}::text[]) OR "reviewedById" = ANY(${ids}::text[])`;
      await tx.$executeRaw`
        DELETE FROM "StaffRoleAssignment"
        WHERE "staffId" = ANY(${ids}::text[]) OR "grantedById" = ANY(${ids}::text[]) OR "revokedById" = ANY(${ids}::text[])`;
      // Invitations between removed accounts would otherwise block deletion (RESTRICT).
      await tx.$executeRaw`UPDATE "StaffAccount" SET "invitedById" = NULL WHERE "id" = ANY(${ids}::text[])`;
      // Sessions and invitations cascade.
      await tx.$executeRaw`DELETE FROM "StaffAccount" WHERE "id" = ANY(${ids}::text[])`;
      return ids;
    },
    { timeout: 30_000 },
  );

  for (const id of removed) registered.delete(id);
  return removed;
}
