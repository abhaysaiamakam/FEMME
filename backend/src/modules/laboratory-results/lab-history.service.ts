import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { Prisma, type LaboratoryResult } from '../../generated/prisma/client.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { storedDate } from '../health-records/record-dates.js';
import { convertDecimal, normaliseUnitText } from '../units/unit-conversion.js';
import { getUnit } from '../units/unit-registry.js';
import { LAB_PANELS, LAB_TEST_TERMS, type LabPanel } from '../vocabularies/laboratory-tests.js';
import { parsePrintedRange, positionInRange } from './lab-ranges.js';
import { laboratoryResultResponse } from './laboratory-results.service.js';

const PAGE = 50;
const MAX_PAGE = 100;
/**
 * Unit kinds whose conversions hold for any test. A kind tied to one substance (glucose) or one without a fixed size
 * (international and arbitrary units) is never converted for comparison (D6): that needs a test-specific factor and a
 * clinical review.
 */
const UNCONVERTIBLE_KINDS = new Set(['GLUCOSE_CONCENTRATION', 'INTERNATIONAL_UNIT', 'ARBITRARY_UNIT']);

export interface HistoryQuery {
  testCode?: string;
  panel?: string;
  q?: string;
  conditionId?: string;
  documentId?: string;
  from?: string;
  to?: string;
  limit?: number;
  cursor?: string;
}

/** The date a result is placed at: when it was collected, else reported; month- or year-only dates at their start. */
const placed = (row: LaboratoryResult) => storedDate(row as unknown as Record<string, unknown>, 'collected') ?? storedDate(row as unknown as Record<string, unknown>, 'reported');
const valueText = (row: LaboratoryResult) => (row.value === null ? null : row.value.toString());
const unitKey = (row: LaboratoryResult) => (row.unitCode ? `code:${row.unitCode}` : row.unit ? `text:${normaliseUnitText(row.unit)}` : null);
const plain = (value: string) => value.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');

/**
 * Her laboratory history (M5.5 stage B; DOC-050 to DOC-055, IDN-011): filtered and paged, one test over time, and
 * panels. Owner only. It reads only: the one writer of laboratory results is LaboratoryResultsService. Results set aside as duplicates are left out. Nothing here labels a result or a trend: it lists
 * what was printed, in order, says where a value falls against its own printed range, and converts a value only where
 * the unit registry can do so exactly and for any test.
 */
@Injectable()
export class LabHistoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
  ) {}

  private async authorizeList(tx: Prisma.TransactionClient, ownerId: string) {
    const decision = await this.accessControl.authorize(tx, {
      actorId: ownerId,
      ownerId,
      resourceType: 'LAB_RESULT_COLLECTION',
      resourceId: ownerId,
      action: 'READ',
      requiredScope: 'LAB_RESULTS',
      purpose: 'PERSONAL_HEALTH_MANAGEMENT',
    });
    if (!decision.authorized) throw new ForbiddenException('Unable to access laboratory results');
  }

  async history(ownerId: string, query: HistoryQuery) {
    const limit = Math.min(query.limit ?? PAGE, MAX_PAGE);
    if (query.panel && !(query.panel in LAB_PANELS)) throw new BadRequestException('panel is not a laboratory panel');
    const panelCodes = query.panel ? LAB_TEST_TERMS.filter((term) => term.panel === (query.panel as LabPanel)).map((term) => term.code) : null;
    const sortAt = Prisma.sql`COALESCE(r."collectedAt", r."collectedOn"::timestamp, r."reportedAt", r."reportedOn"::timestamp, r."createdAt")`;
    let after = Prisma.empty;
    if (query.cursor) {
      const [at, id] = query.cursor.split('_') as [string, string];
      after = Prisma.sql`AND (${sortAt} < ${new Date(Number(at))} OR (${sortAt} = ${new Date(Number(at))} AND r."id" < ${id}))`;
    }
    return this.prisma.$transaction(async (tx) => {
      await this.authorizeList(tx, ownerId);
      const ids = await tx.$queryRaw<Array<{ id: string; at: Date }>>`
        SELECT r."id", ${sortAt} AS "at" FROM "LaboratoryResult" r
        WHERE r."userId" = ${ownerId} AND r."duplicateOfId" IS NULL
          ${query.testCode ? Prisma.sql`AND r."testCode" = ${query.testCode} AND r."testMapping"::text IN ('EXACT', 'CHOSEN')` : Prisma.empty}
          ${panelCodes ? Prisma.sql`AND r."testCode" IN (${Prisma.join(panelCodes)}) AND r."testMapping"::text IN ('EXACT', 'CHOSEN')` : Prisma.empty}
          ${query.q ? Prisma.sql`AND (r."testName" ILIKE ${`%${query.q.replace(/[\\%_]/g, '\\$&')}%`} OR r."testDisplay" ILIKE ${`%${query.q.replace(/[\\%_]/g, '\\$&')}%`})` : Prisma.empty}
          ${query.conditionId ? Prisma.sql`AND r."conditionId" = ${query.conditionId}` : Prisma.empty}
          ${query.documentId ? Prisma.sql`AND r."sourceDocumentId" = ${query.documentId}` : Prisma.empty}
          ${query.from ? Prisma.sql`AND ${sortAt} >= ${new Date(`${query.from}T00:00:00.000Z`)}` : Prisma.empty}
          ${query.to ? Prisma.sql`AND ${sortAt} < ${new Date(new Date(`${query.to}T00:00:00.000Z`).getTime() + 86_400_000)}` : Prisma.empty}
          ${after}
        ORDER BY ${sortAt} DESC, r."id" DESC
        LIMIT ${limit + 1}`;
      const page = ids.slice(0, limit);
      const rows = await tx.laboratoryResult.findMany({ where: { id: { in: page.map((row) => row.id) }, userId: ownerId } });
      const byId = new Map(rows.map((row) => [row.id, row]));
      const last = page.at(-1);
      return {
        data: page.map((row) => byId.get(row.id)).filter((row): row is LaboratoryResult => Boolean(row)).map(laboratoryResultResponse),
        nextCursor: ids.length > limit && last ? `${last.at.getTime()}_${last.id}` : null,
      };
    });
  }

  /** One test over time (DOC-051, DOC-052, DOC-054): every result in date order, each with its own printed range. */
  async series(ownerId: string, testCode: string) {
    const term = LAB_TEST_TERMS.find((item) => item.code === testCode);
    if (!term) throw new NotFoundException('Laboratory test not found');
    return this.prisma.$transaction(async (tx) => {
      await this.authorizeList(tx, ownerId);
      const rows = await tx.laboratoryResult.findMany({ where: { userId: ownerId, testCode, testMapping: { in: ['EXACT', 'CHOSEN'] }, duplicateOfId: null } });
      const dated = rows.map((row) => ({ row, date: placed(row) }));
      const ordered = dated
        .filter((item) => item.date)
        .sort((a, b) => (a.date!.sortKey() ?? 0) - (b.date!.sortKey() ?? 0) || a.row.createdAt.getTime() - b.row.createdAt.getTime() || a.row.id.localeCompare(b.row.id));

      // the unit most of her numeric results were printed in; ties go to the most recent
      const counts = new Map<string, number>();
      for (const { row } of ordered) {
        const key = unitKey(row);
        if (key && row.value !== null) counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      let reference: string | null = null;
      for (const { row } of ordered) {
        const key = unitKey(row);
        if (key && row.value !== null && (reference === null || (counts.get(key) ?? 0) >= (counts.get(reference) ?? 0))) reference = key;
      }
      const referenceRow = ordered.find(({ row }) => unitKey(row) === reference)?.row ?? null;

      const point = (row: LaboratoryResult, date: ReturnType<typeof placed>) => {
        const value = valueText(row);
        const range = parsePrintedRange(row.referenceRange);
        const comparison = this.compare(row, reference);
        return {
          id: row.id,
          date: date ? { precision: date.precision, sortKey: date.sortKey() } : null,
          collected: laboratoryResultResponse(row).collectedOn ?? null,
          value: value === null ? null : plain(value),
          textValue: row.textValue,
          unit: row.unit,
          referenceRange: row.referenceRange,
          // where the value falls against its own printed range, in its own unit; never a judgement
          positionInItsRange: positionInRange(value === null ? null : plain(value), range),
          reportedFlag: (row.metadata as { reportedFlag?: string } | null)?.reportedFlag ?? null,
          ...comparison,
          sourceDocumentId: row.sourceDocumentId,
        };
      };
      return {
        test: { code: term.code, display: term.display, loinc: term.loinc, panel: term.panel },
        referenceUnit: referenceRow ? { unit: referenceRow.unit, unitCode: referenceRow.unitCode } : null,
        points: ordered.map(({ row, date }) => point(row, date)),
        // results with no date cannot be placed in time; they are listed apart
        undated: dated.filter((item) => !item.date).map(({ row }) => point(row, null)),
        notice: 'Each result is shown with the range its own report printed. Nothing here is a diagnosis or a trend.',
      };
    });
  }

  /** The value in the reference unit when the registry converts it exactly for any test; otherwise why not. */
  private compare(row: LaboratoryResult, reference: string | null): { valueInReferenceUnit: string | null; notComparedBecause: string | null } {
    const value = valueText(row);
    if (value === null) return { valueInReferenceUnit: null, notComparedBecause: 'NOT_A_NUMBER' };
    const key = unitKey(row);
    if (!key) return { valueInReferenceUnit: null, notComparedBecause: 'NO_UNIT' };
    if (reference === null) return { valueInReferenceUnit: null, notComparedBecause: 'NO_REFERENCE_UNIT' };
    if (key === reference) return { valueInReferenceUnit: plain(value), notComparedBecause: null };
    const from = row.unitCode ? getUnit(row.unitCode) : undefined;
    const to = reference.startsWith('code:') ? getUnit(reference.slice(5)) : undefined;
    if (!from || !to) return { valueInReferenceUnit: null, notComparedBecause: 'UNIT_NOT_RECOGNISED' };
    if (from.kind !== to.kind) return { valueInReferenceUnit: null, notComparedBecause: 'DIFFERENT_KIND_OF_UNIT' };
    if (UNCONVERTIBLE_KINDS.has(from.kind)) return { valueInReferenceUnit: null, notComparedBecause: 'NEEDS_A_TEST_SPECIFIC_FACTOR' };
    return { valueInReferenceUnit: plain(convertDecimal(value, from.code, to.code, 5)), notComparedBecause: null };
  }

  /** Grouping only (DOC-053): for each panel, the latest result of each of its tests. */
  async panels(ownerId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.authorizeList(tx, ownerId);
      const rows = await tx.laboratoryResult.findMany({ where: { userId: ownerId, testMapping: { in: ['EXACT', 'CHOSEN'] }, testCode: { not: null }, duplicateOfId: null } });
      const latest = new Map<string, LaboratoryResult>();
      const key = (row: LaboratoryResult) => [placed(row)?.sortKey() ?? Number.NEGATIVE_INFINITY, row.createdAt.getTime()] as const;
      for (const row of rows) {
        const seen = latest.get(row.testCode!);
        if (!seen || key(row)[0] > key(seen)[0] || (key(row)[0] === key(seen)[0] && key(row)[1] > key(seen)[1])) latest.set(row.testCode!, row);
      }
      return {
        panels: (Object.keys(LAB_PANELS) as LabPanel[])
          .map((panel) => ({
            panel,
            display: LAB_PANELS[panel],
            tests: LAB_TEST_TERMS.filter((term) => term.panel === panel && latest.has(term.code)).map((term) => {
              const row = latest.get(term.code)!;
              const value = valueText(row);
              return {
                code: term.code,
                display: term.display,
                latest: { id: row.id, value: value === null ? null : plain(value), textValue: row.textValue, unit: row.unit, referenceRange: row.referenceRange, positionInItsRange: positionInRange(value === null ? null : plain(value), parsePrintedRange(row.referenceRange)), collectedOn: laboratoryResultResponse(row).collectedOn ?? null },
              };
            }),
          }))
          .filter((group) => group.tests.length > 0),
      };
    });
  }
}
