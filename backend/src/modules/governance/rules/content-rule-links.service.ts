import { Injectable } from '@nestjs/common';

import type { Prisma } from '../../../generated/prisma/client.js';

type Db = Prisma.TransactionClient;

/**
 * The link between content and rules (M3.2, GOV-035). It lives here because only this folder reads the rule tables
 * (GOV-030); callers pass their own transaction.
 */
@Injectable()
export class ContentRuleLinks {
  /** The id of `key@version` when it is approved, otherwise null. */
  async approvedId(tx: Db, key: string, version: number): Promise<string | null> {
    const found = await tx.ruleVersion.findFirst({ where: { number: version, status: 'APPROVED', ruleDefinition: { key } }, select: { id: true } });
    return found?.id ?? null;
  }

  /** What one content version cites, as `key` and version. */
  async cited(tx: Db, contentVersionId: string): Promise<Array<{ key: string; version: number }>> {
    const rows = await tx.contentVersionRule.findMany({
      where: { contentVersionId },
      select: { ruleVersion: { select: { number: true, ruleDefinition: { select: { key: true } } } } },
    });
    return rows.map((row) => ({ key: row.ruleVersion.ruleDefinition.key, version: row.ruleVersion.number })).sort((a, b) => a.key.localeCompare(b.key) || a.version - b.version);
  }

  /**
   * At approval: records each cited rule in the usage index, so the affected-consumers report names this content.
   * Returns false, recording nothing, when a cited version is no longer approved.
   */
  async recordApproved(tx: Db, contentVersionId: string): Promise<boolean> {
    const rows = await tx.contentVersionRule.findMany({ where: { contentVersionId }, select: { ruleVersionId: true, ruleVersion: { select: { status: true } } } });
    if (rows.some((row) => row.ruleVersion.status !== 'APPROVED')) return false;
    await tx.ruleUsage.createMany({ data: rows.map((row) => ({ ruleVersionId: row.ruleVersionId, consumerType: 'CONTENT_VERSION' as const, consumerRef: contentVersionId })), skipDuplicates: true });
    return true;
  }

  /** Approved rule versions whose next review is due on or before `until`, for the review report (GOV-041). */
  async reviewsDue(db: Db, until: Date): Promise<Array<{ key: string; version: number; nextReviewDueOn: Date }>> {
    const rows = await db.ruleVersion.findMany({
      where: { status: 'APPROVED', nextReviewDueOn: { lte: until } },
      select: { number: true, nextReviewDueOn: true, ruleDefinition: { select: { key: true } } },
      orderBy: [{ nextReviewDueOn: 'asc' }, { id: 'asc' }],
    });
    return rows.map((row) => ({ key: row.ruleDefinition.key, version: row.number, nextReviewDueOn: row.nextReviewDueOn! }));
  }

  /** Whether any rule a content version cites has been retired. */
  async anyRetired(tx: Db, contentVersionId: string): Promise<boolean> {
    return (await tx.contentVersionRule.count({ where: { contentVersionId, ruleVersion: { status: 'RETIRED' } } })) > 0;
  }

  /** A filter for content that cites no retired rule version (G1). */
  noneRetired(): Prisma.ContentVersionRuleListRelationFilter {
    return { none: { ruleVersion: { status: 'RETIRED' } } };
  }

  /** For each content version, how the rules it cites stand today. */
  async standing(db: Db, contentVersionIds: string[]): Promise<Map<string, Array<{ status: string; newerApproved: boolean }>>> {
    const rows = await db.contentVersionRule.findMany({
      where: { contentVersionId: { in: contentVersionIds } },
      select: { contentVersionId: true, ruleVersion: { select: { status: true, number: true, ruleDefinitionId: true } } },
    });
    const newest = await db.ruleVersion.groupBy({
      by: ['ruleDefinitionId'],
      where: { status: 'APPROVED', ruleDefinitionId: { in: rows.map((row) => row.ruleVersion.ruleDefinitionId) } },
      _max: { number: true },
    });
    const latest = new Map(newest.map((row) => [row.ruleDefinitionId, row._max.number ?? 0]));
    const standing = new Map<string, Array<{ status: string; newerApproved: boolean }>>();
    for (const { contentVersionId, ruleVersion } of rows) {
      const list = standing.get(contentVersionId) ?? [];
      list.push({ status: ruleVersion.status, newerApproved: (latest.get(ruleVersion.ruleDefinitionId) ?? 0) > ruleVersion.number });
      standing.set(contentVersionId, list);
    }
    return standing;
  }
}
