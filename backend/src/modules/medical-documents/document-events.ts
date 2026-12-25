import { DocumentEventKind, DocumentObservationReviewAction, type Prisma } from '../../generated/prisma/client.js';

/** What may be said beside an event: ids and codes only, never a value, a name she wrote or text from the document. */
export type DocumentEventDetail = Record<string, string | null>;

type Db = Pick<Prisma.TransactionClient, 'documentEvent' | '$executeRaw'>;

/**
 * Records one event in a document's history (M5.5 stage C; DOC-008, D11), in the transaction of the action it records,
 * so the history never says something happened that did not, or misses something that did. The one writer of the table.
 */
export function recordDocumentEvent(db: Db, event: { userId: string; documentId: string; kind: DocumentEventKind; detail?: DocumentEventDetail; at?: Date }) {
  return db.documentEvent.create({
    data: { userId: event.userId, documentId: event.documentId, kind: event.kind, occurredAt: event.at ?? new Date(), ...(event.detail ? { detail: event.detail } : {}) },
  });
}

export const reviewEventKind = (action: DocumentObservationReviewAction): DocumentEventKind =>
  action === DocumentObservationReviewAction.CONFIRMED
    ? DocumentEventKind.VALUE_CONFIRMED
    : action === DocumentObservationReviewAction.CORRECTED
      ? DocumentEventKind.VALUE_CORRECTED
      : DocumentEventKind.VALUE_REJECTED;

/**
 * Adds one review to the day's correction counts for the pipeline version that read the value (DOC-062, D12): counts
 * only, with no person, document or value, in the review's own transaction.
 */
export function countReview(db: Db, processingVersion: string | null, action: DocumentObservationReviewAction, at: Date) {
  const version = (processingVersion ?? 'unknown').slice(0, 80);
  const day = at.toISOString().slice(0, 10);
  const confirmed = action === DocumentObservationReviewAction.CONFIRMED ? 1 : 0;
  const corrected = action === DocumentObservationReviewAction.CORRECTED ? 1 : 0;
  const rejected = action === DocumentObservationReviewAction.REJECTED ? 1 : 0;
  return db.$executeRaw`
    INSERT INTO "ExtractionCorrectionCount" ("id", "day", "processingVersion", "confirmed", "corrected", "rejected", "updatedAt")
    VALUES (${`ecc_${crypto.randomUUID().replaceAll('-', '')}`}, ${day}::date, ${version}, ${confirmed}, ${corrected}, ${rejected}, now())
    ON CONFLICT ("day", "processingVersion") DO UPDATE SET
      "confirmed" = "ExtractionCorrectionCount"."confirmed" + EXCLUDED."confirmed",
      "corrected" = "ExtractionCorrectionCount"."corrected" + EXCLUDED."corrected",
      "rejected" = "ExtractionCorrectionCount"."rejected" + EXCLUDED."rejected",
      "updatedAt" = now()`;
}
