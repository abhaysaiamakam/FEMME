import { Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { RuleRegistryService } from '../governance/rules/rule-registry.service.js';
import { withdrawnPurposes } from '../consent/withdrawn-purposes.js';
import type { FindingStatus, Prisma } from '../../generated/prisma/client.js';

const detailSelect = {
  id: true,
  analysisKey: true,
  analysisVersion: true,
  findingType: true,
  subjectKey: true,
  contentClass: true,
  outcome: true,
  insufficientReasons: true,
  result: true,
  dataQuality: true,
  missingInformation: true,
  limitations: true,
  uncertainty: true,
  source: true,
  verification: true,
  inputChannel: true,
  inputHash: true,
  consentPurpose: true,
  computedAt: true,
  status: true,
  staleSince: true,
  supersededAt: true,
  supersededById: true,
  inputs: { select: { recordTable: true, recordId: true, wholeTable: true, recordRevision: true }, orderBy: [{ recordTable: 'asc' as const }, { recordId: 'asc' as const }] },
  pins: { select: { ruleVersionId: true } },
} satisfies Prisma.FindingSelect;

type Row = Prisma.FindingGetPayload<{ select: typeof detailSelect }>;

export interface FindingView {
  id: string;
  analysisKey: string;
  analysisVersion: number;
  findingType: string;
  subjectKey: string;
  contentClass: string;
  outcome: string;
  insufficientReasons: string[];
  result: unknown;
  dataQuality: unknown;
  missingInformation: string[];
  limitations: string[];
  uncertainty: unknown;
  provenance: { source: string; verification: string; inputChannel: string };
  inputHash: string;
  consentPurpose: string;
  computedAt: string;
  status: FindingStatus;
  /** True only while the finding reflects her current records. A stale or superseded finding is never current (OPS-030). */
  current: boolean;
  staleSince: string | null;
  supersededAt: string | null;
  supersededById: string | null;
  inputs: Array<{ recordTable: string; recordId: string | null; wholeTable: boolean; recordRevision: number | null }>;
  rules: Array<{ key: string; kind: string; version: number }>;
  /** Present only when she has since withdrawn the permission this was calculated under (M2.7, D20). */
  permissionWithdrawn?: true;
}

export function toFindingView(row: Row, rules: Map<string, { key: string; kind: string; version: number }>): FindingView {
  return {
    id: row.id,
    analysisKey: row.analysisKey,
    analysisVersion: row.analysisVersion,
    findingType: row.findingType,
    subjectKey: row.subjectKey,
    contentClass: row.contentClass,
    outcome: row.outcome,
    insufficientReasons: row.insufficientReasons,
    result: row.result,
    dataQuality: row.dataQuality,
    missingInformation: row.missingInformation,
    limitations: row.limitations,
    uncertainty: row.uncertainty,
    provenance: { source: row.source, verification: row.verification, inputChannel: row.inputChannel },
    inputHash: row.inputHash,
    consentPurpose: row.consentPurpose,
    computedAt: row.computedAt.toISOString(),
    status: row.status,
    current: row.status === 'CURRENT',
    staleSince: row.staleSince?.toISOString() ?? null,
    supersededAt: row.supersededAt?.toISOString() ?? null,
    supersededById: row.supersededById,
    inputs: row.inputs,
    rules: row.pins.flatMap((pin) => {
      const rule = rules.get(pin.ruleVersionId);
      return rule ? [{ key: rule.key, kind: rule.kind, version: rule.version }] : [];
    }),
  };
}

export interface ListFindingsFilter {
  analysisKey?: string;
  findingType?: string;
  status?: FindingStatus;
  includeSuperseded?: boolean;
  take?: number;
}

/** Owner-scoped reads of findings (plan §4). Every query is bound to the owner; there is no cross-owner path. */
@Injectable()
export class FindingsReadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: RuleRegistryService,
  ) {}

  private async views(userId: string, rows: Row[]): Promise<FindingView[]> {
    const described = await this.rules.describeVersions([...new Set(rows.flatMap((row) => row.pins.map((pin) => pin.ruleVersionId)))]);
    const byId = new Map(described.map((rule) => [rule.id, rule]));
    const withdrawn = await withdrawnPurposes(this.prisma, userId);
    return rows.map((row) => ({ ...toFindingView(row, byId), ...(withdrawn.has(row.consentPurpose) ? { permissionWithdrawn: true as const } : {}) }));
  }

  async list(userId: string, filter: ListFindingsFilter = {}): Promise<FindingView[]> {
    const rows = await this.prisma.finding.findMany({
      where: {
        userId,
        ...(filter.analysisKey ? { analysisKey: filter.analysisKey } : {}),
        ...(filter.findingType ? { findingType: filter.findingType } : {}),
        ...(filter.status ? { status: filter.status } : filter.includeSuperseded ? {} : { status: { in: ['CURRENT', 'STALE'] } }),
      },
      orderBy: [{ computedAt: 'desc' }, { id: 'desc' }],
      take: Math.min(Math.max(filter.take ?? 50, 1), 100),
      select: detailSelect,
    });
    return this.views(userId, rows);
  }

  /** The next page of an owner's findings (newest first) after the given one; used by the data export. */
  async listBefore(userId: string, computedAt: string, id: string, take: number): Promise<FindingView[]> {
    const at = new Date(computedAt);
    const rows = await this.prisma.finding.findMany({
      where: { userId, OR: [{ computedAt: { lt: at } }, { computedAt: at, id: { lt: id } }] },
      orderBy: [{ computedAt: 'desc' }, { id: 'desc' }],
      take,
      select: detailSelect,
    });
    return this.views(userId, rows);
  }

  async get(userId: string, id: string): Promise<FindingView> {
    const row = await this.prisma.finding.findFirst({ where: { id, userId }, select: detailSelect });
    if (!row) throw new NotFoundException('Finding not found');
    return (await this.views(userId, [row]))[0];
  }

  /** The supersession chain of one slot, newest first; findings are never rewritten (GOV-033, CXI-063). */
  async history(userId: string, id: string): Promise<FindingView[]> {
    const anchor = await this.prisma.finding.findFirst({ where: { id, userId }, select: { analysisKey: true, findingType: true, subjectKey: true } });
    if (!anchor) throw new NotFoundException('Finding not found');
    const rows = await this.prisma.finding.findMany({
      where: { userId, analysisKey: anchor.analysisKey, findingType: anchor.findingType, subjectKey: anchor.subjectKey },
      orderBy: [{ computedAt: 'desc' }, { id: 'desc' }],
      take: 100,
      select: detailSelect,
    });
    return this.views(userId, rows);
  }
}
