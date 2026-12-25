import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import type { DocumentObservationStatus, DocumentType } from '../../generated/prisma/client.js';
import { readableValue, type ReadableValue } from './ai-document-values.js';

/** Engineering limits (M13.4 plan D20). */
export const MAX_DOCUMENTS = 3;
export const MAX_VALUES = 40;

/** A question that names the kind of report prefers documents of that kind (D23). */
const PREFERRED_TYPE: ReadonlyArray<[RegExp, DocumentType]> = [
  [/\b(scan|scans|ultrasound|mri|x-?ray)\b/i, 'SCAN_REPORT'],
  [/\b(blood|lab|labs|laboratory|test|tests|result sheet)\b/i, 'LAB_REPORT'],
  [/\b(prescription|prescribed)\b/i, 'PRESCRIPTION'],
  [/\b(discharge)\b/i, 'DISCHARGE_SUMMARY'],
];

export interface ReadDocument {
  id: string;
  type: DocumentType;
  /** The document's own date, else the day it was uploaded. */
  when: string | null;
  values: Array<{ observationId: string; page: number; reviewStatus: DocumentObservationStatus; value: ReadableValue }>;
}

export interface ReadDocuments {
  documents: ReadDocument[];
  /** Values whose name, value, unit or range did not have its shape (D21): counted, never kept. */
  dropped: number;
}

const day = (value: Date | null | undefined): string | null => (value ? value.toISOString().slice(0, 10) : null);

/**
 * The only place FEMME AI's reading of a woman's uploaded reports touches the document tables (M13.4 D15, D20, D21; AI-039). It selects
 * **structured values only**: the latest usable extraction of each of her newest documents, never the text of a document, its evidence
 * snippet, its raw extraction, its filename or the file, and never a rejected value, a failed extraction, a value already confirmed as a
 * laboratory result, or a document not yet processed. Every value must have the shape of a test name, a value, a unit and a range, or it
 * is dropped and counted.
 */
@Injectable()
export class AiDocumentReader {
  constructor(private readonly prisma: PrismaService) {}

  async read(userId: string, question: string): Promise<ReadDocuments> {
    const rows = await this.prisma.medicalDocument.findMany({
      where: { userId, status: { in: ['AWAITING_REVIEW', 'CONFIRMED'] }, extractions: { some: { status: { in: ['COMPLETED', 'NEEDS_REVIEW'] } } } },
      orderBy: [{ documentOn: { sort: 'desc', nulls: 'last' } }, { uploadedAt: 'desc' }],
      take: MAX_DOCUMENTS * 2,
      select: {
        id: true,
        type: true,
        documentOn: true,
        uploadedAt: true,
        extractions: {
          where: { status: { in: ['COMPLETED', 'NEEDS_REVIEW'] } },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            observations: {
              where: { reviewStatus: { not: 'REJECTED' }, laboratoryResult: { is: null } },
              orderBy: { position: 'asc' },
              take: MAX_VALUES * 2,
              select: {
                id: true,
                sourcePage: true,
                reviewStatus: true,
                originalTestName: true,
                originalValue: true,
                originalUnit: true,
                originalReferenceRange: true,
                originalReportedFlag: true,
                reviewedTestName: true,
                reviewedValue: true,
                reviewedUnit: true,
                reviewedReferenceRange: true,
                reviewedReportedFlag: true,
              },
            },
          },
        },
      },
    });
    const wanted = PREFERRED_TYPE.find(([words]) => words.test(question))?.[1];
    const chosen = [...rows].sort((a, b) => Number(b.type === wanted) - Number(a.type === wanted)).slice(0, MAX_DOCUMENTS);
    let dropped = 0;
    let kept = 0;
    const documents: ReadDocument[] = [];
    for (const document of chosen) {
      const values: ReadDocument['values'] = [];
      for (const row of document.extractions[0]?.observations ?? []) {
        if (kept >= MAX_VALUES) break;
        const reviewed = row.reviewStatus !== 'PENDING_REVIEW';
        const value = readableValue({
          name: (reviewed ? row.reviewedTestName : null) ?? row.originalTestName,
          value: (reviewed ? row.reviewedValue : null) ?? row.originalValue,
          unit: (reviewed ? row.reviewedUnit : null) ?? row.originalUnit,
          range: (reviewed ? row.reviewedReferenceRange : null) ?? row.originalReferenceRange,
          flag: (reviewed ? row.reviewedReportedFlag : null) ?? row.originalReportedFlag,
        });
        if (!value) {
          dropped += 1;
          continue;
        }
        kept += 1;
        values.push({ observationId: row.id, page: row.sourcePage, reviewStatus: row.reviewStatus, value });
      }
      documents.push({ id: document.id, type: document.type, when: day(document.documentOn) ?? day(document.uploadedAt), values });
    }
    return { documents, dropped };
  }
}
