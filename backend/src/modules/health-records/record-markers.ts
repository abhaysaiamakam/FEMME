import { InternalServerErrorException, Logger, StreamableFile } from '@nestjs/common';

import { InputChannel, RecordSource, VerificationStatus } from '../../generated/prisma/client.js';
import { InvalidProvenanceError, informationClassOfPair } from './provenance.js';
import { revisionMarker } from './record-revision.js';

const SOURCES = new Set<string>(Object.values(RecordSource));
const VERIFICATIONS = new Set<string>(Object.values(VerificationStatus));
const CHANNELS = new Set<string>(Object.values(InputChannel));

const MAX_DEPTH = 8;
const logger = new Logger('RecordMarkers');

/** The derived provenance every record response carries (HDF-010, ADR-042). */
export interface ProvenanceMarker {
  informationClass: string;
  source: RecordSource;
  verification: VerificationStatus;
  inputChannel: InputChannel;
  sourceDocumentId?: string | null;
  sourceObservationId?: string | null;
}

/** Stored provenance columns of a health-record row (ADR-041, ADR-042). */
export interface StoredProvenance {
  source: RecordSource;
  verification: VerificationStatus;
  inputChannel: InputChannel;
}

/** Database-maintained revision columns of an editable record (ADR-043). */
export interface RevisionColumns {
  revision: number;
  lastCorrectedAt: Date | string | null;
}

/** A record response with its derived provenance (HDF-010). */
export type WithProvenance<R> = R & { provenance: ProvenanceMarker };

/** An editable record response with provenance and revision markers (M2.2). */
export type WithRevisionMarker<R> = WithProvenance<R> & { edited: boolean; corrected: boolean };

/**
 * Typed mapper for a non-editable record (documents, predictions,
 * assertions): the row plus `provenance` (M2.6, TD-39, ADR-055).
 */
export function withProvenance<R extends StoredProvenance>(row: R): WithProvenance<R> {
  const record = row as unknown as Record<string, unknown>;
  // The reference rules (`decorate`): an existing provenance is final, and a
  // row without complete stored provenance is left unchanged.
  if ('provenance' in record || !hasStoredProvenance(record)) return row as WithProvenance<R>;
  return { ...row, provenance: provenanceOf(record) };
}

/**
 * Typed mapper for an editable record: the row plus `provenance`, `edited`
 * and `corrected` from the database-maintained revision columns.
 */
export function withRevisionMarker<R extends StoredProvenance & RevisionColumns>(row: R): WithRevisionMarker<R> {
  const marked = withProvenance(row);
  const record = row as unknown as Record<string, unknown>;
  if ('corrected' in record || typeof record.revision !== 'number' || !('lastCorrectedAt' in record) || !hasStoredProvenance(record)) {
    return marked as WithRevisionMarker<R>;
  }
  const marker = revisionMarker(row.revision, row.lastCorrectedAt);
  return { ...marked, edited: marker.edited, corrected: marker.corrected };
}

/**
 * Reference implementation of the record markers (M2.6, TD-39, ADR-055;
 * behaviour of the former app-wide `ProvenanceResponseInterceptor`).
 * Production responses use the typed mappers above; this deep form is the
 * yardstick the e2e guard (`test/helpers/record-markers-check.ts`) and the
 * unit spec compare them against.
 *
 * Every plain object in `value` (up to 8 levels deep) that carries stored
 * provenance gains `provenance`; editable records also gain `edited` and
 * `corrected` from the database-maintained revision columns. The class
 * depends only on the stored (source, verification) pair; a pair outside
 * the taxonomy fails the response, never defaulted. An existing
 * `provenance` object (timeline items) is final. Idempotent.
 */
export function withRecordMarkers<T>(value: T): T {
  return decorate(value, 0) as T;
}

/** Applies `withRecordMarkers` to a service result. */
export async function recordResponse<T>(result: Promise<T> | T): Promise<T> {
  return withRecordMarkers(await result);
}

function decorate(value: unknown, depth: number): unknown {
  if (depth > MAX_DEPTH || value === null || typeof value !== 'object') {
    return value;
  }

  if (value instanceof Date || value instanceof StreamableFile || Buffer.isBuffer(value)) {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => decorate(item, depth + 1));
  }

  if (Object.getPrototypeOf(value) !== Object.prototype) {
    // Only plain JSON-like objects (Prisma rows and DTO literals).
    return value;
  }

  const record = value as Record<string, unknown>;
  const decorated: Record<string, unknown> = {};

  for (const [key, child] of Object.entries(record)) {
    decorated[key] = key === 'provenance' ? child : decorate(child, depth + 1);
  }

  if (!('provenance' in record) && hasStoredProvenance(record)) {
    decorated.provenance = provenanceOf(record);
  }

  // Revision marker of editable records (M2.2, refinement E): from the
  // database-maintained columns only.
  if (
    !('corrected' in record) &&
    typeof record.revision === 'number' &&
    'lastCorrectedAt' in record &&
    hasStoredProvenance(record)
  ) {
    const marker = revisionMarker(record.revision, record.lastCorrectedAt as Date | string | null);
    decorated.edited = marker.edited;
    decorated.corrected = marker.corrected;
  }

  return decorated;
}

function hasStoredProvenance(record: Record<string, unknown>): boolean {
  return (
    typeof record.source === 'string' &&
    SOURCES.has(record.source) &&
    typeof record.verification === 'string' &&
    VERIFICATIONS.has(record.verification) &&
    typeof record.inputChannel === 'string' &&
    CHANNELS.has(record.inputChannel)
  );
}

function provenanceOf(record: Record<string, unknown>): ProvenanceMarker {
  const source = record.source as RecordSource;
  const verification = record.verification as VerificationStatus;

  try {
    return {
      informationClass: informationClassOfPair(source, verification),
      source,
      verification,
      inputChannel: record.inputChannel as InputChannel,
      ...('sourceDocumentId' in record ? { sourceDocumentId: (record.sourceDocumentId as string | null) ?? null } : {}),
      ...('sourceObservationId' in record ? { sourceObservationId: (record.sourceObservationId as string | null) ?? null } : {}),
    };
  } catch (error) {
    if (error instanceof InvalidProvenanceError) {
      logger.error({ msg: 'Stored provenance outside the taxonomy', source, verification });
      throw new InternalServerErrorException('Record provenance could not be determined.');
    }
    throw error;
  }
}
