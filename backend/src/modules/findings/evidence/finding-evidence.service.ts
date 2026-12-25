import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../database/prisma/prisma.service.js';
import type { FindingView } from '../findings-read.service.js';
import { EVIDENCE_DECLARATIONS } from './declarations.js';
import { recordRevisions } from './record-revisions.js';
import { LINKING, type MissingKind } from './types.js';

export const EVIDENCE_PAGE = 500;

export interface Gap {
  kind: MissingKind;
  code: string;
  /** How many there are and how many are needed, where that is what is missing. Never a zero standing for unknown. */
  have?: number;
  need?: number;
}

/**
 * The evidence of one finding (M11.4, CXI-030): nine elements, every one present. It reads the finding as stored and its
 * recorded contributors; it recalculates nothing and changes nothing. Owner only: the caller has authorised the finding
 * as hers, and every query is by her account.
 */
@Injectable()
export class FindingEvidenceService {
  constructor(private readonly prisma: PrismaService) {}

  async answer(userId: string, view: FindingView, chain: ReadonlyArray<{ id: string; analysisVersion: number; computedAt: string; status: string; rules: FindingView['rules'] }>, after?: string) {
    const finding = view;
    const declaration = EVIDENCE_DECLARATIONS[finding.analysisKey];
    return this.prisma.$transaction(async (tx) => {
      const set = await tx.findingEvidenceSet.findFirst({ where: { findingId: finding.id, userId } });
      const rows = set ? await tx.findingEvidence.findMany({ where: { findingId: finding.id, userId }, orderBy: { id: 'asc' } }) : [];
      const now = await recordRevisions(tx, userId, rows);
      const stateOf = (row: (typeof rows)[number]) => {
        const revision = now.get(`${row.recordTable}:${row.recordId}`);
        return revision === undefined ? ('REMOVED' as const) : row.recordRevision !== null && revision !== row.recordRevision ? ('CHANGED' as const) : ('SAME' as const);
      };
      const states = rows.map(stateOf);
      const changed = states.filter((state) => state === 'CHANGED').length;
      const removed = states.filter((state) => state === 'REMOVED').length;

      // every count, re-added from all rows, whatever page of them is returned (T1)
      const units = new Map<string, Set<number>>();
      for (const row of rows) if (row.countKey && row.countKey !== LINKING) units.set(row.countKey, (units.get(row.countKey) ?? new Set()).add(row.unit!));
      const start = after ? rows.findIndex((row) => row.id > after) : 0;
      const page = start < 0 ? [] : rows.slice(start, start + EVIDENCE_PAGE);

      const successor = finding.supersededById;
      const replaced = successor ? await this.whyReplaced(tx, userId, finding, successor, chain, { changed, removed, rows }) : null;

      return {
        // 1. the finding
        finding: {
          id: finding.id, analysisKey: finding.analysisKey, findingType: finding.findingType, subjectKey: finding.subjectKey,
          contentClass: finding.contentClass, outcome: finding.outcome, insufficientReasons: finding.insufficientReasons,
          result: finding.result, status: finding.status, current: finding.current,
        },
        // 2. supporting records
        supportingRecords: {
          state: set ? ('RECORDED' as const) : ('NOT_RECORDED_FOR_THIS_VERSION' as const),
          total: set ? rows.length : null,
          counts: set ? Object.fromEntries([...units].map(([count, members]) => [count, members.size])) : null,
          records: page.map((row) => ({ table: row.recordTable, recordId: row.recordId, role: row.role, reason: row.reason, count: row.countKey, unit: row.unit, now: stateOf(row) })),
          nextAfter: start >= 0 && start + EVIDENCE_PAGE < rows.length ? page[page.length - 1].id : null,
        },
        // 3. calculation method
        method: {
          analysisKey: finding.analysisKey,
          analysisVersion: finding.analysisVersion,
          rules: finding.rules,
          howCalculated: declaration?.howCalculated ?? [],
        },
        // 4. relevant dates
        relevantDates: {
          evaluationDate: set ? set.evaluationDate.toISOString().slice(0, 10) : null,
          computedAt: finding.computedAt, staleSince: finding.staleSince, supersededAt: finding.supersededAt,
          months: monthsIn(finding.result),
        },
        // 5. data quality
        dataQuality: finding.dataQuality,
        // 6. missing information
        missingInformation: gaps(finding, declaration, rows, set !== null),
        // 7. limitations
        limitations: finding.limitations,
        doesNotShow: declaration?.doesNotShow ?? [],
        // 8. uncertainty
        uncertainty: finding.uncertainty,
        // 9. provenance
        provenance: {
          ...view.provenance,
          inputHash: finding.inputHash,
          consentPurpose: finding.consentPurpose,
          ...(finding.permissionWithdrawn ? { permissionWithdrawn: true as const } : {}),
          versions: chain.map((item) => ({ id: item.id, computedAt: item.computedAt, status: item.status, analysisVersion: item.analysisVersion })),
          replaced,
          // T2 and §4.1: an older version's counts re-add; its whole calculation cannot be run again once a source changed
          reproducibility: !set ? ('NOT_RECORDED' as const) : finding.status === 'CURRENT' && changed + removed === 0 ? ('CAN_BE_RERUN_WHILE_UNCHANGED' as const) : ('COUNTS_ONLY' as const),
        },
      };
    });
  }

  /** Why a newer version replaced this one, from what is recorded: never a guess. */
  private async whyReplaced(
    tx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0],
    userId: string,
    finding: FindingView,
    successorId: string,
    chain: ReadonlyArray<{ id: string; analysisVersion: number; rules: FindingView['rules'] }>,
    old: { changed: number; removed: number; rows: Array<{ recordTable: string; recordId: string }> },
  ) {
    const successor = chain.find((item) => item.id === successorId);
    const later = await tx.findingEvidence.findMany({ where: { findingId: successorId, userId }, select: { recordTable: true, recordId: true } });
    const before = new Set(old.rows.map((row) => `${row.recordTable}:${row.recordId}`));
    const because: string[] = [];
    if (old.changed) because.push('RECORDS_CHANGED');
    if (old.removed) because.push('RECORDS_REMOVED');
    if (old.rows.length && later.some((row) => !before.has(`${row.recordTable}:${row.recordId}`))) because.push('RECORDS_ADDED');
    if (successor && successor.analysisVersion !== finding.analysisVersion) because.push('ANALYSIS_VERSION_CHANGED');
    if (successor && JSON.stringify(successor.rules) !== JSON.stringify(finding.rules)) because.push('RULES_CHANGED');
    return { by: successorId, because: because.length ? because : ['CALCULATED_AGAIN'] };
  }
}

function monthsIn(result: unknown): string[] | null {
  const months = (result as { months?: Array<{ month?: string }> } | null)?.months;
  return Array.isArray(months) ? months.map((item) => item.month!) : null;
}

/** Each gap with its kind (§4.4). Nothing here is ever a count of zero standing for "unknown". */
export function gaps(finding: FindingView, declaration: (typeof EVIDENCE_DECLARATIONS)[string] | undefined, rows: ReadonlyArray<{ role: string; reason: string | null; recordId: string; countKey: string | null }>, recorded: boolean): Gap[] {
  const found: Gap[] = finding.missingInformation.map((code) => ({ kind: declaration?.missing[code] ?? 'NOTHING_RECORDED', code }));
  if (finding.outcome === 'INSUFFICIENT_DATA') {
    for (const reason of finding.insufficientReasons) {
      if (reason === 'RULE_NOT_APPLICABLE') found.push({ kind: 'NOT_APPLICABLE', code: reason });
      else if (declaration) {
        const have = new Set(rows.filter((row) => row.role === 'COUNTED' && row.countKey !== LINKING).map((row) => row.recordId)).size;
        found.push({ kind: 'FEWER_THAN_NEEDED', code: declaration.needs.code, ...(recorded ? { have } : {}), need: declaration.needs.minimum });
      }
    }
  }
  const leftOut = new Map<string, number>();
  for (const row of rows) if (row.role === 'LEFT_OUT') leftOut.set(row.reason!, (leftOut.get(row.reason!) ?? 0) + 1);
  for (const [reason, have] of [...leftOut].sort(([a], [b]) => a.localeCompare(b))) found.push({ kind: 'LEFT_OUT', code: reason, have });
  if (finding.permissionWithdrawn) found.push({ kind: 'NOT_INCLUDED_BY_HER_SETTINGS', code: finding.consentPurpose });
  if (!recorded) found.push({ kind: 'NOT_RECORDED_FOR_THIS_VERSION', code: 'SUPPORTING_RECORDS' });
  return found;
}
