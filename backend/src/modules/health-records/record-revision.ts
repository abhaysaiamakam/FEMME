import { ConflictException, ForbiddenException, HttpStatus } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';

import { RevisionReason, type Prisma } from '../../generated/prisma/client.js';
import { recordOfflineChange } from '../idempotency/offline-change.js';

/** Reasons a patient may state for an edit (ADR-043). STATUS_CHANGE is chosen by the server. */
export const PATIENT_REVISION_REASONS = [RevisionReason.USER_EDIT, RevisionReason.USER_CORRECTION] as const;
export type PatientRevisionReason = (typeof PATIENT_REVISION_REASONS)[number];

/**
 * Optional revision fields accepted by every update request (ADR-043). They
 * describe the change; they never carry identity (the actor comes from the
 * authenticated session) and never set provenance.
 */
export class RevisionRequestDto {
  /** Lost-update protection: the revision the client last saw (409 when stale). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedRevision?: number;

  @IsOptional()
  @IsIn(PATIENT_REVISION_REASONS)
  revisionReason?: PatientRevisionReason;

  /** Optional explanation, stored separately from the reason code. */
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  revisionNote?: string;
}

export interface PatientRevisionInput {
  actorId: string;
  existing: { id: string; userId: string; revision: number };
  request: RevisionRequestDto;
  changedFields: string[];
  /** Fields whose change alone is a status change, not an edit or correction. */
  statusFields?: readonly string[];
  /**
   * A reason chosen by the server for a dedicated action (M1.5: an allergy
   * assessment is ASSESSMENT_RECORDED). Never taken from the request.
   */
  serverReason?: RevisionReason;
}

/**
 * Prepares a patient edit inside the caller's transaction, after the record
 * has been locked and authorised:
 * - refuses a stale `expectedRevision` (409);
 * - chooses a truthful reason: the stated one, STATUS_CHANGE when only status
 *   fields change and no correction was stated, otherwise USER_EDIT;
 * - sets the transaction-local revision context the database trigger
 *   requires (`set_config(..., true)` ends with the transaction, so pooled
 *   connections never leak it). The actor is the authenticated user, and the
 *   trigger independently checks that a PATIENT actor owns the record.
 */
export async function preparePatientRevision(tx: Prisma.TransactionClient, input: PatientRevisionInput): Promise<void> {
  const { actorId, existing, request, changedFields, statusFields = [], serverReason } = input;

  if (actorId !== existing.userId) {
    // Shared access is read-only; authorisation already refuses this.
    throw new ForbiddenException('Only the owner can change this record.');
  }

  if (request.expectedRevision !== undefined && request.expectedRevision !== existing.revision) {
    throw new ConflictException({
      statusCode: HttpStatus.CONFLICT,
      error: 'REVISION_CONFLICT',
      // The standard error envelope carries no extra fields: the client reloads the record.
      message: 'This record changed since you last loaded it. Reload and try again.',
    });
  }

  // M2.9: an offline replay is remembered by the very transaction that applies it
  await recordOfflineChange(tx, 'UPDATE', existing);

  const onlyStatus = changedFields.length > 0 && changedFields.every((field) => statusFields.includes(field));
  const reasonCode = serverReason ??
    (request.revisionReason === RevisionReason.USER_CORRECTION
      ? RevisionReason.USER_CORRECTION
      : onlyStatus
        ? RevisionReason.STATUS_CHANGE
        : (request.revisionReason ?? RevisionReason.USER_EDIT));

  await setRevisionContext(tx, {
    actorKind: 'PATIENT',
    actorId,
    workflow: 'PATIENT_API',
    reasonCode,
    note: request.revisionNote?.trim() || null,
  });
}

export interface RevisionContext {
  actorKind: 'PATIENT' | 'CLINICIAN' | 'STAFF' | 'SYSTEM' | 'IMPORT' | 'AI';
  actorId: string;
  workflow: string;
  reasonCode: RevisionReason;
  note: string | null;
}

export async function setRevisionContext(tx: Prisma.TransactionClient, context: RevisionContext): Promise<void> {
  await tx.$queryRaw`SELECT set_config('femme.revision_context', ${JSON.stringify(context)}, true)`;
}

/**
 * Revision marker shown with a record (HDF-020, refinement E). Derived only
 * from the revision columns the database maintains, never from `updatedAt`:
 * - `edited`: a previous revision exists (any edit, status change or system revision);
 * - `corrected`: the patient stated a correction (USER_CORRECTION), the latest at `lastCorrectedAt`.
 * A status change or plain edit is never labelled a correction.
 */
export function revisionMarker(revision: number, lastCorrectedAt: Date | string | null) {
  return {
    revision,
    edited: revision > 1,
    corrected: revision > 1 && lastCorrectedAt !== null,
    lastCorrectedAt,
  };
}
