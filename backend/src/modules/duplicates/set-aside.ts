import { ConflictException, HttpStatus } from '@nestjs/common';

import { AuditAction, Prisma } from '../../generated/prisma/client.js';
import type { AuditService } from '../audit/audit.service.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import type { SetAsideType } from './reconciliation-eligibility.js';

/**
 * The only place that sets a record aside or restores it (M2.4). "A record" is named as the candidate list names it:
 * a row id, or the pairing id of a blood pressure, whose two readings always move together.
 */
export interface StoredRow {
  id: string;
  userId: string;
  revision: number;
  duplicateOfId: string | null;
  type?: string;
  pairingId?: string | null;
}

type Delegate = {
  findMany(args: object): Promise<StoredRow[]>;
  update(args: object): Promise<StoredRow>;
};

const TABLES = { PERIOD: 'CycleRecord', SYMPTOM: 'SymptomEntry', MEASUREMENT: 'Measurement', LABORATORY_RESULT: 'LaboratoryResult' } as const;

const delegateOf = (tx: Prisma.TransactionClient, type: SetAsideType): Delegate =>
  ({ PERIOD: tx.cycleRecord, SYMPTOM: tx.symptomEntry, MEASUREMENT: tx.measurement, LABORATORY_RESULT: tx.laboratoryResult })[type] as unknown as Delegate;

/** Locks, in id order, the subject's rows behind these names, so that two requests cannot cross each other. */
export async function lockRecords(tx: Prisma.TransactionClient, type: SetAsideType, subjectId: string, names: readonly string[]): Promise<void> {
  const named = type === 'MEASUREMENT'
    ? Prisma.sql`("id" IN (${Prisma.join(names)}) OR "pairingId" IN (${Prisma.join(names)}))`
    : Prisma.sql`"id" IN (${Prisma.join(names)})`;
  await tx.$queryRaw`SELECT "id" FROM ${Prisma.raw(`"${TABLES[type]}"`)} WHERE "userId" = ${subjectId} AND ${named} ORDER BY "id" FOR UPDATE`;
}

/** The stored rows behind one name: one row, or the two readings of a blood pressure. Only the subject's own. */
export async function rowsOf(tx: Prisma.TransactionClient, type: SetAsideType, subjectId: string, name: string): Promise<StoredRow[]> {
  const paired = type === 'MEASUREMENT';
  return delegateOf(tx, type).findMany({
    where: { userId: subjectId, ...(paired ? { OR: [{ id: name, pairingId: null }, { pairingId: name }] } : { id: name }) },
    select: { id: true, userId: true, revision: true, duplicateOfId: true, ...(paired ? { type: true, pairingId: true } : {}) },
  });
}

/** Whether another record is set aside for one of these rows. */
export async function hasSetAsideDuplicate(tx: Prisma.TransactionClient, type: SetAsideType, rows: readonly StoredRow[]): Promise<boolean> {
  const found = await delegateOf(tx, type).findMany({ where: { duplicateOfId: { in: rows.map((row) => row.id) } }, select: { id: true }, take: 1 });
  return found.length > 0;
}

/** The rows of the subject that something is set aside for: those cannot themselves be set aside. */
export async function keptRowNames(tx: Prisma.TransactionClient, type: SetAsideType, subjectId: string): Promise<Set<string>> {
  const links = await delegateOf(tx, type).findMany({ where: { userId: subjectId, duplicateOfId: { not: null } }, select: { duplicateOfId: true } });
  if (links.length === 0) return new Set();
  const ids = links.map((link) => link.duplicateOfId!);
  if (type !== 'MEASUREMENT') return new Set(ids);
  const kept = await tx.measurement.findMany({ where: { id: { in: ids }, userId: subjectId }, select: { id: true, pairingId: true } });
  return new Set(kept.map((row) => row.pairingId ?? row.id));
}

async function write(tx: Prisma.TransactionClient, type: SetAsideType, actorId: string, row: StoredRow, duplicateOfId: string | null) {
  // A revision like any other change (ADR-043); the server chooses the reason, and it is never called a correction.
  await preparePatientRevision(tx, { actorId, existing: row, request: {}, changedFields: ['duplicateOfId'], serverReason: 'STATUS_CHANGE' });
  await delegateOf(tx, type).update({ where: { id: row.id }, data: { duplicateOfId }, select: { id: true } });
}

/** Sets the rows of one record aside for the rows of another; readings are matched by their type. */
export async function setAside(tx: Prisma.TransactionClient, type: SetAsideType, actorId: string, aside: readonly StoredRow[], kept: readonly StoredRow[]) {
  for (const row of aside) {
    const target = kept.find((candidate) => candidate.type === row.type)!;
    await write(tx, type, actorId, row, target.id);
  }
}

/** Restores the rows, but only those still set aside for the record this decision kept. */
export async function restore(tx: Prisma.TransactionClient, type: SetAsideType, actorId: string, aside: readonly StoredRow[], kept: readonly StoredRow[]) {
  const keptIds = new Set(kept.map((row) => row.id));
  const linked = aside.filter((row) => row.duplicateOfId !== null && keptIds.has(row.duplicateOfId));
  for (const row of linked) await write(tx, type, actorId, row, null);
  return linked.length > 0;
}

/** D11: refused before anything else is looked at. The database refuses it too. */
export function assertNotSetAside(record: { duplicateOfId?: string | null }): void {
  if (!record.duplicateOfId) return;
  throw new ConflictException({ statusCode: HttpStatus.CONFLICT, error: 'RECORD_SET_ASIDE', message: 'This record is set aside as a duplicate. Restore it before editing.' });
}

/** The records set aside for these. Read **before** deleting them: the deletion restores those (the database does it). */
export function setAsideFor(tx: Prisma.TransactionClient, type: SetAsideType, ids: readonly string[]): Promise<StoredRow[]> {
  return delegateOf(tx, type).findMany({ where: { duplicateOfId: { in: [...ids] } }, select: { id: true, userId: true } });
}

/** After the deletion's own audit event: notes each record it restored. Ids only. */
export async function auditRestoredByDeletion(tx: Prisma.TransactionClient, audit: AuditService, type: SetAsideType, actorId: string, restored: readonly StoredRow[]) {
  for (const row of restored) {
    await audit.record(
      { subjectId: row.userId, actorId, action: AuditAction.UPDATE, resourceType: 'DUPLICATE_RECORD', resourceId: row.id, metadata: { operation: 'duplicate_record_restored_by_deletion', subjectId: row.userId, actorId, recordType: type } },
      tx,
    );
  }
}
