import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';

import { Prisma } from '../../generated/prisma/client.js';
import type { AccessControlService } from '../access-control/access-control.service.js';
import type { AuthorizationAction } from '../access-control/types/authorization.types.js';
import type { PartialDate } from '../health-records/partial-date.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { WELLBEING_PRIVACY } from './wellbeing-privacy.js';

/**
 * What the M10.1 log services share: who may read, the list order, and the one rule that spans fields. Each service writes
 * its own table (the health-record registry names it as the only writer).
 */
export type LogTable = Extract<keyof typeof WELLBEING_PRIVACY, 'SleepEntry' | 'ActivityEntry' | 'FoodEntry' | 'HydrationEntry' | 'WellbeingCheckIn' | 'JournalEntry'>;

/** How the entry reached us; chosen by the route, never by the request body (ADR-041). */
export type LogChannel = 'FORM' | 'QUICK_LOG' | 'TEXT' | 'CONNECTED_DATA';

export const logProvenance = (channel: LogChannel) =>
  channel === 'CONNECTED_DATA' ? WORKFLOW_PROVENANCE.deviceCount : channel === 'QUICK_LOG' ? WORKFLOW_PROVENANCE.patientQuickLog : channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry;

/** `date`: the partial date a table is listed by. */
const NAMES: Record<LogTable, { resource: string; collection: string; label: string; date: 'started' | 'occurred' }> = {
  SleepEntry: { resource: 'SLEEP_ENTRY', collection: 'SLEEP_COLLECTION', label: 'Sleep entry', date: 'started' },
  ActivityEntry: { resource: 'ACTIVITY_ENTRY', collection: 'ACTIVITY_COLLECTION', label: 'Activity entry', date: 'started' },
  FoodEntry: { resource: 'FOOD_ENTRY', collection: 'FOOD_COLLECTION', label: 'Food entry', date: 'occurred' },
  HydrationEntry: { resource: 'HYDRATION_ENTRY', collection: 'HYDRATION_COLLECTION', label: 'Drink entry', date: 'occurred' },
  WellbeingCheckIn: { resource: 'CHECK_IN', collection: 'CHECK_IN_COLLECTION', label: 'Check-in', date: 'occurred' },
  JournalEntry: { resource: 'JOURNAL_ENTRY', collection: 'JOURNAL_COLLECTION', label: 'Journal entry', date: 'occurred' },
};

export const logResourceType = (table: LogTable) => NAMES[table].resource;

/**
 * Her own use, or an explicit clinical share of the scope the privacy table names (G4). Writes are owner-only. A record
 * with no scope (the journal) cannot be shared: anyone but her is refused before any share is looked at.
 */
const decide = async (access: AccessControlService, tx: Prisma.TransactionClient, table: LogTable, actorId: string, ownerId: string, resourceType: string, resourceId: string, action: AuthorizationAction) => {
  const { scope } = WELLBEING_PRIVACY[table];
  if (scope === null && actorId !== ownerId) return { authorized: false as const };
  return access.authorize(tx, {
    actorId,
    ownerId,
    resourceType,
    resourceId,
    action,
    // For her own use of an unshareable record, the wellbeing scope states what kind of data it is.
    requiredScope: scope ?? 'WELLBEING',
    purpose: actorId === ownerId ? 'PERSONAL_HEALTH_MANAGEMENT' : 'CLINICAL_CARE',
  });
};

export async function authorizeLogEntry(access: AccessControlService, tx: Prisma.TransactionClient, table: LogTable, actorId: string, entry: { id: string; userId: string }, action: AuthorizationAction): Promise<void> {
  const decision = await decide(access, tx, table, actorId, entry.userId, NAMES[table].resource, entry.id, action);
  // Never says that somebody else's record exists.
  if (!decision.authorized) throw new NotFoundException(`${NAMES[table].label} not found`);
}

export async function authorizeLogList(access: AccessControlService, tx: Prisma.TransactionClient, table: LogTable, actorId: string, ownerId: string): Promise<void> {
  const decision = await decide(access, tx, table, actorId, ownerId, NAMES[table].collection, ownerId, 'READ');
  if (!decision.authorized) throw new ForbiddenException(`Unable to access ${NAMES[table].label.toLowerCase()} records`);
}

/** Locks one entry for an edit or delete, so concurrent changes are serialised. */
export async function lockLogEntry(tx: Prisma.TransactionClient, table: LogTable, id: string): Promise<void> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM ${Prisma.raw(`"${table}"`)} WHERE "id" = ${id} FOR UPDATE`;
  if (rows.length === 0) throw new NotFoundException(`${NAMES[table].label} not found`);
}

// Newest first; a period by its start; an UNKNOWN time by when it was saved (ordering only). Matches the index.
const orderOf = (table: LogTable) => {
  const date = NAMES[table].date;
  return Prisma.raw(`COALESCE("${date}At", "${date}On"::timestamp, "createdAt")`);
};

/** One page of her entry ids, newest first. The cursor is an entry id of the same owner. */
export async function logPageIds(tx: Prisma.TransactionClient, table: LogTable, ownerId: string, limit: number, cursor?: string): Promise<{ ids: string[]; nextCursor: string | null }> {
  const from = Prisma.raw(`"${table}"`);
  const order = orderOf(table);
  if (cursor) {
    const known = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM ${from} WHERE "id" = ${cursor} AND "userId" = ${ownerId}`;
    if (known.length === 0) throw new BadRequestException('The pagination cursor is invalid');
  }
  const after = cursor ? Prisma.sql`AND (${order}, "id") < (SELECT ${order}, "id" FROM ${from} WHERE "id" = ${cursor})` : Prisma.empty;
  const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM ${from} WHERE "userId" = ${ownerId} ${after} ORDER BY ${order} DESC, "id" DESC LIMIT ${limit + 1}`;
  const ids = rows.slice(0, limit).map((row) => row.id);
  return { ids, nextCursor: rows.length > limit ? ids[ids.length - 1] : null };
}

/** Rows in the order of the page's ids. */
export function inPageOrder<R extends { id: string }>(ids: readonly string[], rows: readonly R[]): R[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/** Refused only when certainly wrong (ADR-066, D7): longer than the widest span the two dates allow. */
export function assertDurationFits(started: PartialDate | null, ended: PartialDate | null, minutes: number | null): void {
  const from = started?.instantRange();
  const to = ended?.instantRange();
  if (minutes === null || !from || !to) return;
  if (minutes * 60_000 > to.endExclusive - from.start) {
    throw new BadRequestException('durationMinutes is longer than the time between the start and the end');
  }
}

/** A check-in or journal entry belongs to a day, or to an exact time. */
export function assertDayOrTime(date: PartialDate): void {
  if (date.precision !== 'DAY' && date.precision !== 'DATETIME') {
    throw new BadRequestException('A day or an exact time is required here');
  }
}
