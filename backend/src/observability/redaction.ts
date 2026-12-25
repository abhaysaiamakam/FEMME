/**
 * Centralised redaction for anything that may be written to logs.
 *
 * Two layers:
 * 1. Key-based: values under credential, personal or health-related keys
 *    are replaced entirely, at any nesting depth (objects, arrays, headers,
 *    error metadata).
 * 2. Pattern-based: free text (log messages, error messages, stack traces)
 *    is scrubbed for bearer tokens, JWTs, credentials embedded in URLs,
 *    key=value secrets and email addresses.
 *
 * Database errors are the exception to both: they are described from an allow-list
 * and never copied (database-errors.ts, R-43).
 *
 * The rule for callers is still: never pass request bodies or health
 * records to the logger. Redaction is the safety net, not the policy.
 */

import { describeDatabaseError, isDatabaseError, withoutDatabaseValues } from './database-errors.js';

export const REDACTED = '[REDACTED]';

const MAX_DEPTH = 6;
const MAX_STRING_LENGTH = 2_000;
const MAX_ARRAY_ITEMS = 50;
const MAX_OBJECT_KEYS = 100;

/** Credential and session material (substring match, case-insensitive). */
const SECRET_KEY_PATTERN =
  /pass(word|wd|phrase)?|secret|token|authorization|cookie|api[-_]?key|credential|private[-_]?key|signature|session[-_]?id|otp|recovery[-_]?code|refresh/i;

/**
 * Exact keys (case-insensitive) that carry personal or health information
 * in FEMME request/response payloads and Prisma models. Matching keys are
 * redacted wholesale, including nested objects.
 */
const SENSITIVE_EXACT_KEYS = new Set(
  [
    // request/response envelopes
    'body',
    'payload',
    'data',
    'query',
    'params',
    // command arguments: Redis puts the password in those of a failed sign-in (TD-108)
    'args',
    // personal data
    'email',
    'displayName',
    'dateOfBirth',
    'phone',
    'phoneNumber',
    'address',
    'ip',
    'ipAddress',
    // free text and clinical content
    'notes',
    'note',
    'cycleNotes',
    'description',
    'instructions',
    'impact',
    'associatedFactors',
    'details',
    'reviewNote',
    'journal',
    // values and measurements
    'value',
    'numericValue',
    'textValue',
    'valueCode',
    'originalValue',
    'reviewedValue',
    'referenceRange',
    'originalReferenceRange',
    'reviewedReferenceRange',
    'originalEvidence',
    'extractedData',
    'observations',
    // named clinical entities
    'name',
    'testName',
    'originalTestName',
    'reviewedTestName',
    'brandName',
    'activeIngredient',
    'bodyLocation',
    // who she saw and where
    'clinicianName',
    'facilityName',
    // database error internals that quote the written values
    'driverAdapterError',
    'originalMessage',
    // profile JSON
    'reproductiveHistory',
    'familyHistory',
    'profileMetadata',
    'originalFilename',
  ].map((key) => key.toLowerCase()),
);

const TEXT_PATTERNS: Array<[RegExp, string]> = [
  // Authorization header values
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, `$1 ${REDACTED}`],
  // JSON Web Tokens
  [/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g, REDACTED],
  // credentials embedded in connection strings / URLs
  [/([a-z][a-z0-9+.-]*:\/\/[^:/\s@]+:)[^@\s]+@/gi, `$1${REDACTED}@`],
  // key=value or key: value secrets in free text
  [
    /\b(password|passwd|secret|token|api[-_]?key|authorization|cookie)\b(\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s,;&]+)/gi,
    `$1$2${REDACTED}`,
  ],
  // email addresses
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]'],
];

export function isSensitiveKey(key: string): boolean {
  return (
    SENSITIVE_EXACT_KEYS.has(key.toLowerCase()) ||
    SECRET_KEY_PATTERN.test(key)
  );
}

export function redactText(text: string): string {
  const safe = withoutDatabaseValues(text);
  let result =
    safe.length > MAX_STRING_LENGTH
      ? `${safe.slice(0, MAX_STRING_LENGTH)}…[truncated]`
      : safe;

  for (const [pattern, replacement] of TEXT_PATTERNS) {
    result = result.replace(pattern, replacement);
  }

  return result;
}

/**
 * Returns a redacted, JSON-safe copy. Never mutates the input.
 * Handles nested objects, arrays, Map/Set, Error instances and cycles.
 */
export function redact(value: unknown): unknown {
  return redactValue(value, 0, new WeakSet());
}

function redactValue(
  value: unknown,
  depth: number,
  seen: WeakSet<object>,
): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === 'string') {
    return redactText(value);
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'bigint') {
    return value.toString();
  }

  if (typeof value === 'function' || typeof value === 'symbol') {
    return undefined;
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }

  if (typeof value !== 'object') {
    return undefined;
  }

  if (seen.has(value)) {
    return '[Circular]';
  }

  if (depth >= MAX_DEPTH) {
    return '[Truncated]';
  }

  seen.add(value);

  try {
    if (value instanceof Error) {
      return redactError(value, depth, seen);
    }

    if (Array.isArray(value)) {
      const items = value
        .slice(0, MAX_ARRAY_ITEMS)
        .map((item) => redactValue(item, depth + 1, seen));

      if (value.length > MAX_ARRAY_ITEMS) {
        items.push(`[${value.length - MAX_ARRAY_ITEMS} more items]`);
      }

      return items;
    }

    if (value instanceof Map) {
      return redactEntries([...value.entries()], depth, seen);
    }

    if (value instanceof Set) {
      return redactValue([...value], depth, seen);
    }

    if (Buffer.isBuffer(value) || ArrayBuffer.isView(value)) {
      return '[Binary]';
    }

    return redactEntries(Object.entries(value), depth, seen);
  } finally {
    seen.delete(value);
  }
}

function redactEntries(
  entries: Array<[unknown, unknown]>,
  depth: number,
  seen: WeakSet<object>,
): Record<string, unknown> {
  const output: Record<string, unknown> = {};

  for (const [index, [rawKey, entryValue]] of entries.entries()) {
    if (index >= MAX_OBJECT_KEYS) {
      output['[truncated]'] = `${entries.length - MAX_OBJECT_KEYS} more keys`;
      break;
    }

    const key = String(rawKey);

    output[key] = isSensitiveKey(key)
      ? REDACTED
      : redactValue(entryValue, depth + 1, seen);
  }

  return output;
}

function redactError(
  error: Error,
  depth: number,
  seen: WeakSet<object>,
): Record<string, unknown> {
  // Nothing of a database error is copied, its properties and causes included.
  if (isDatabaseError(error)) {
    return { ...describeDatabaseError(error) };
  }

  const output: Record<string, unknown> = {
    name: error.name,
    message: redactText(error.message),
  };

  const code = (error as { code?: unknown }).code;

  if (typeof code === 'string' || typeof code === 'number') {
    output.code = code;
  }

  if (error.stack) {
    output.stack = redactText(error.stack);
  }

  // Own enumerable properties (e.g. Prisma `meta`, axios `config`) go
  // through key-based redaction like any other object.
  for (const [key, entryValue] of Object.entries(error)) {
    if (key in output) {
      continue;
    }

    output[key] = isSensitiveKey(key)
      ? REDACTED
      : redactValue(entryValue, depth + 1, seen);
  }

  if (error.cause !== undefined) {
    output.cause = redactValue(error.cause, depth + 1, seen);
  }

  return output;
}
