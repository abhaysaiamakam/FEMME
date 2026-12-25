import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

/**
 * Per-request (or per-job) correlation context.
 *
 * Holds identifiers only. Never store credentials, request bodies or
 * health information here: everything in the context may be logged.
 */
export interface RequestContext {
  requestId: string;
}

export const REQUEST_ID_HEADER = 'x-request-id';

/**
 * Accepted format for client-supplied request IDs: 8–128 characters of
 * letters, digits and `._:-` (covers UUIDs, ULIDs and common tracing IDs).
 * Anything else is replaced by a server-generated UUID, so a caller can
 * never inject log content, newlines or oversized values.
 */
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

const storage = new AsyncLocalStorage<RequestContext>();

export function isValidRequestId(value: unknown): value is string {
  return typeof value === 'string' && REQUEST_ID_PATTERN.test(value);
}

/** Returns the supplied ID when valid, otherwise a new random UUID. */
export function resolveRequestId(candidate: unknown): string {
  const value = Array.isArray(candidate) ? candidate[0] : candidate;

  return isValidRequestId(value) ? value : randomUUID();
}

export function runWithRequestContext<T>(
  context: RequestContext,
  callback: () => T,
): T {
  return storage.run(context, callback);
}

export function getRequestContext(): RequestContext | undefined {
  return storage.getStore();
}

export function getRequestId(): string | undefined {
  return storage.getStore()?.requestId;
}
