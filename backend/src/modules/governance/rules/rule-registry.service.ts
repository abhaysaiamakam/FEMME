import { Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../../database/prisma/prisma.service.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { assertRuleKey, assertRuleVersion } from './rule-reference.js';

export interface ResolvedRule {
  /** The version's identifier, for pinning a finding to it (M7.1, CXI-046). */
  id: string;
  key: string;
  kind: string;
  version: number;
  status: 'APPROVED' | 'RETIRED';
  /** A retired version still resolves, so a historical finding can name its original rule (GOV-033). */
  retired: boolean;
  healthDomains: string[];
  analyticalPurpose: string;
  requiredInputs: string[];
  method: string;
  rationale: string;
  limitations: string;
  parameters: Prisma.JsonValue;
  definitionSha256: string;
  effectiveFrom: Date | null;
  evidenceSourceIds: string[];
}

const select = {
  id: true,
  number: true,
  status: true,
  healthDomains: true,
  analyticalPurpose: true,
  requiredInputs: true,
  method: true,
  rationale: true,
  limitations: true,
  parameters: true,
  definitionSha256: true,
  effectiveFrom: true,
  ruleDefinition: { select: { key: true, kind: true } },
  evidence: { select: { evidenceSourceId: true } },
} satisfies Prisma.RuleVersionSelect;

/**
 * Services read rules by `key@version` (GOV-030, plan §3.3). Backend-internal:
 * there is no HTTP route for patients or for the intelligence service.
 * Only APPROVED and RETIRED versions resolve; a draft or a version in review
 * is indistinguishable from one that does not exist.
 */
@Injectable()
export class RuleRegistryService {
  constructor(private readonly prisma: PrismaService) {}

  async get(key: string, version: number): Promise<ResolvedRule> {
    // A malformed reference is refused, never answered with some other version (acceptance review F1).
    assertRuleKey(key);
    assertRuleVersion(version);
    const row = await this.prisma.ruleVersion.findFirst({
      where: { number: version, status: { in: ['APPROVED', 'RETIRED'] }, ruleDefinition: { key } },
      select,
    });
    if (!row) throw new NotFoundException('Rule version not found');
    return this.toResolved(row);
  }

  /** The newest APPROVED version, for new analyses. A retired version is never returned here. */
  async latestApproved(key: string): Promise<ResolvedRule> {
    assertRuleKey(key);
    const row = await this.prisma.ruleVersion.findFirst({
      where: { status: 'APPROVED', ruleDefinition: { key } },
      orderBy: { number: 'desc' },
      select,
    });
    if (!row) throw new NotFoundException('Rule not found');
    return this.toResolved(row);
  }

  /**
   * Every APPROVED version of every RELATIONSHIP rule (M11.2, plan D6), for the cross-condition engine to choose among by
   * date. A draft, a version in review and a retired version are never returned. `evidenceRetired` says a source the
   * version cites has been retired since it was approved.
   */
  async approvedRelationships(): Promise<Array<ResolvedRule & { evidenceRetired: boolean; nextReviewDueOn: Date | null }>> {
    const rows = await this.prisma.ruleVersion.findMany({
      where: { status: 'APPROVED', ruleDefinition: { kind: 'RELATIONSHIP' } },
      select: { ...select, nextReviewDueOn: true, evidence: { select: { evidenceSourceId: true, evidenceSource: { select: { status: true } } } } },
      orderBy: [{ ruleDefinition: { key: 'asc' } }, { number: 'asc' }],
    });
    return rows.map((row) => ({
      ...this.toResolved(row),
      evidenceRetired: row.evidence.some((item) => item.evidenceSource.status === 'RETIRED'),
      nextReviewDueOn: row.nextReviewDueOn,
    }));
  }

  /**
   * The newest APPROVED version of one calculation method (M11.6: the search definition), or null. `evidenceRetired` says
   * a source it cites has been retired since it was approved.
   */
  async approvedMethod(key: string): Promise<(ResolvedRule & { evidenceRetired: boolean }) | null> {
    assertRuleKey(key);
    const row = await this.prisma.ruleVersion.findFirst({
      where: { status: 'APPROVED', ruleDefinition: { key, kind: 'CALCULATION_METHOD' } },
      orderBy: { number: 'desc' },
      select: { ...select, evidence: { select: { evidenceSourceId: true, evidenceSource: { select: { status: true } } } } },
    });
    return row ? { ...this.toResolved(row), evidenceRetired: row.evidence.some((item) => item.evidenceSource.status === 'RETIRED') } : null;
  }

  /**
   * The newest APPROVED version of every SAFETY_RULE already in effect (M3.4). One whose review is overdue is still
   * returned: a warning that is due for review is safer than silence.
   */
  async approvedSafetyRules(now = new Date()): Promise<ResolvedRule[]> {
    const rows = await this.prisma.ruleVersion.findMany({
      where: { status: 'APPROVED', ruleDefinition: { kind: 'SAFETY_RULE' }, OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: now } }] },
      select,
      orderBy: [{ ruleDefinition: { key: 'asc' } }, { number: 'desc' }],
    });
    const newest = rows.filter((row, index) => index === 0 || rows[index - 1].ruleDefinition.key !== row.ruleDefinition.key);
    return newest.map((row) => this.toResolved(row));
  }

  /** Names the rule versions behind identifiers (for example a finding's pins); unknown identifiers are omitted. */
  async describeVersions(ids: readonly string[]): Promise<Array<{ id: string; key: string; kind: string; version: number }>> {
    if (ids.length === 0) return [];
    const rows = await this.prisma.ruleVersion.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, number: true, ruleDefinition: { select: { key: true, kind: true } } },
    });
    return rows.map((row) => ({ id: row.id, key: row.ruleDefinition.key, kind: row.ruleDefinition.kind, version: row.number }));
  }

  private toResolved(row: Prisma.RuleVersionGetPayload<{ select: typeof select }>): ResolvedRule {
    return {
      id: row.id,
      key: row.ruleDefinition.key,
      kind: row.ruleDefinition.kind,
      version: row.number,
      status: row.status as 'APPROVED' | 'RETIRED',
      retired: row.status === 'RETIRED',
      healthDomains: row.healthDomains,
      analyticalPurpose: row.analyticalPurpose,
      requiredInputs: row.requiredInputs,
      method: row.method,
      rationale: row.rationale,
      limitations: row.limitations,
      parameters: row.parameters,
      definitionSha256: row.definitionSha256,
      effectiveFrom: row.effectiveFrom,
      evidenceSourceIds: row.evidence.map((citation) => citation.evidenceSourceId),
    };
  }
}
