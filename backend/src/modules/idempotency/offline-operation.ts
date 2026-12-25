import { BadRequestException, ConflictException, HttpStatus, Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';

/**
 * Offline replays (M2.9, PLT-017; plan §3). A client that was offline marks what it sends from its queue; the server then
 * remembers the operation for the whole offline window. A request without the header behaves exactly as before.
 */
export const OFFLINE_OPERATION_HEADER = 'offline-operation';
export const OFFLINE_QUEUED_AT_HEADER = 'offline-queued-at';
/** D4: how long an operation may wait offline, and how long it is remembered. */
export const OFFLINE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
/** A device clock may run a little ahead; further than this is not a usable time. */
const CLOCK_AHEAD_MS = 24 * 60 * 60 * 1000;

/**
 * The creates that accept an offline operation (D3). Every other route refuses the header, so that a client is never
 * left believing an operation is protected when it is not.
 */
export const OFFLINE_CREATE_ROUTES: ReadonlySet<string> = new Set(
  [
    'cycles', 'bleeding-days', 'symptoms', 'symptoms/quick', 'sleep', 'sleep/quick', 'check-ins', 'check-ins/quick',
    'activities', 'activities/quick', 'food', 'food/quick', 'hydration', 'hydration/quick', 'journal', 'measurements',
    'measurements/blood-pressure', 'medications/:medicationId/doses', 'reproductive-observations',
  ].map((path) => `POST /health/${path}`),
);

/** The updates and deletes that accept an offline operation (stage B): the same kinds of entry as the creates. */
export const OFFLINE_CHANGE_ROUTES: ReadonlySet<string> = new Set(
  [
    'cycles/:id', 'bleeding-days/:id', 'symptoms/:id', 'sleep/:id', 'check-ins/:id', 'activities/:id', 'food/:id', 'hydration/:id',
    'journal/:id', 'measurements/:id', 'measurements/blood-pressure/:pairingId', 'medications/:medicationId/doses/:doseLogId',
    'reproductive-observations/:id',
  ].flatMap((path) => [`PATCH /health/${path}`, `DELETE /health/${path}`]),
);

export type OfflineRequest = Request & { offlineOperation?: string; offlineBaseRevision?: number };

/**
 * An offline update says which revision it was based on in its body (`expectedRevision`), a delete in its query
 * (`?expectedRevision=`). Without it, the change is refused: it could overwrite or remove something she never saw.
 */
export function baseRevision(request: Pick<Request, 'method'> & { body?: unknown; query?: unknown }): number | undefined {
  if (request.method === 'POST') return undefined;
  const given = request.method === 'DELETE' ? (request.query as Record<string, unknown> | undefined)?.expectedRevision : (request.body as Record<string, unknown> | undefined)?.expectedRevision;
  const value = typeof given === 'string' && /^[1-9]\d{0,8}$/.test(given) ? Number(given) : given;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw invalid('OFFLINE_BASE_REVISION_REQUIRED', 'An offline change must send expectedRevision: the revision it was based on.');
  }
  return value;
}

const QUEUED_AT = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;
const OPERATION_ID = /^[A-Za-z0-9_-]{16,128}$/;

const invalid = (error: string, message: string) => new BadRequestException({ statusCode: HttpStatus.BAD_REQUEST, error, message });

/** The operation id of a valid offline request, or undefined when it is not one. */
export function offlineOperation(request: Pick<Request, 'method' | 'headers'> & { route?: { path?: string }; baseUrl?: string }, now = Date.now()): string | undefined {
  const id = request.headers[OFFLINE_OPERATION_HEADER];
  const queuedAt = request.headers[OFFLINE_QUEUED_AT_HEADER];
  if (id === undefined && queuedAt === undefined) return undefined;
  const route = `${request.method} ${request.baseUrl ?? ''}${request.route?.path ?? ''}`;
  if (!OFFLINE_CREATE_ROUTES.has(route) && !OFFLINE_CHANGE_ROUTES.has(route)) {
    throw invalid('OFFLINE_NOT_SUPPORTED', 'This request cannot be replayed from an offline queue.');
  }
  const day = typeof queuedAt === 'string' ? QUEUED_AT.exec(queuedAt)?.[1] : undefined;
  const queued = day ? Date.parse(queuedAt as string) : Number.NaN;
  // 31 February is not a time, although Date would read it as one
  const realDay = day !== undefined && !Number.isNaN(Date.parse(`${day}T00:00:00Z`)) && new Date(`${day}T00:00:00Z`).toISOString().startsWith(day);
  if (typeof id !== 'string' || !OPERATION_ID.test(id) || !realDay || Number.isNaN(queued) || queued > now + CLOCK_AHEAD_MS) {
    throw invalid('OFFLINE_OPERATION_INVALID', 'Send Offline-Operation (16 to 128 letters, digits, "-" or "_") and Offline-Queued-At (a time with its zone).');
  }
  if (request.headers['idempotency-key'] !== undefined) {
    throw invalid('OFFLINE_OPERATION_INVALID', 'Send either Offline-Operation or Idempotency-Key, not both.');
  }
  // the client's clock only ever refuses: it can never make the server remember less than it should
  if (now - queued > OFFLINE_WINDOW_MS) {
    throw new ConflictException({ statusCode: HttpStatus.CONFLICT, error: 'SYNC_TOO_OLD', message: 'This waited offline longer than can be replayed safely. Check the record and enter it again if needed.' });
  }
  return id;
}

/** Checks the offline headers of every request once, after sign-in and before anything is done. */
@Injectable()
export class OfflineOperationInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    const request = context.switchToHttp().getRequest<OfflineRequest>();
    request.offlineOperation = offlineOperation(request);
    if (request.offlineOperation !== undefined) request.offlineBaseRevision = baseRevision(request);
    return next.handle();
  }
}
