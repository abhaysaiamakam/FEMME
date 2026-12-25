/**
 * Database errors can quote what was being written: PostgreSQL's detail repeats the rejected row ("Failing row contains
 * (...)"), a unique violation repeats the key, and a Prisma validation message prints the query arguments. None of that
 * may reach a log or error monitoring (R-43). So a database error is never copied: it is described from an **allow-list**
 * (its kind, codes, operation, constraint name and stack frames), and its text is never trusted.
 */

/** Text shapes that carry values. Each is masked to the end of the text: the values have no reliable end marker. */
export const DATABASE_TEXT_PATTERNS: readonly RegExp[] = [
  /Failing row contains[\s\S]*/g,
  /Key \([^)\n]*\)=[\s\S]*/g,
  /Invalid `[^`\n]*` invocation[\s\S]*/g,
  /invalid input (?:syntax|value) for [\s\S]*/g,
];

export const WITHHELD = '[database text withheld]';

export function withoutDatabaseValues(text: string): string {
  return DATABASE_TEXT_PATTERNS.reduce((result, pattern) => result.replace(pattern, WITHHELD), text);
}

type Loose = Record<string, unknown>;
const object = (value: unknown): Loose => (value !== null && typeof value === 'object' ? (value as Loose) : {});
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const identifier = (value: unknown): string | undefined => (typeof value === 'string' && /^[A-Za-z0-9_]{1,128}$/.test(value) ? value : undefined);

/** A Prisma or PostgreSQL driver error. A failure to start or connect holds no row data and is left readable. */
export function isDatabaseError(error: Error): boolean {
  if (error.name === 'PrismaClientInitializationError') return false;
  if (/^(PrismaClient\w*Error|DriverAdapterError)$/.test(error.name)) return true;
  const raw = error as unknown as Loose;
  return typeof raw.severity === 'string' && /^[0-9A-Z]{5}$/.test(text(raw.code));
}

export interface DescribedDatabaseError {
  name: string;
  message: string;
  code?: string;
  sqlState?: string;
  constraint?: string;
  model?: string;
  operation?: string;
  stack?: string;
}

/** What may be said about a database error. */
export function describeDatabaseError(error: Error): DescribedDatabaseError {
  const raw = error as unknown as Loose;
  const meta = object(raw.meta);
  const cause = object(object(meta.driverAdapterError).cause ?? raw.cause);

  const code = identifier(raw.code);
  const sqlState = identifier(cause.originalCode) ?? (typeof raw.severity === 'string' ? code : undefined);
  // Only the database's own message names the constraint; the Prisma message may hold her values.
  const databaseMessage = text(cause.originalMessage) || (typeof raw.severity === 'string' ? error.message : '');
  const constraint = identifier(raw.constraint) ?? identifier(/constraint "([A-Za-z0-9_]+)"/.exec(databaseMessage)?.[1]);
  const operation = /^\s*Invalid `([A-Za-z0-9_$.]+\(\)?)/.exec(error.message)?.[1];

  // Frames only: everything after the message, keeping lines that are a place in a file.
  const stack = error.stack ?? '';
  const afterMessage = error.message && stack.includes(error.message) ? stack.slice(stack.indexOf(error.message) + error.message.length) : stack;
  const frames = afterMessage.split('\n').filter((line) => /^\s+at (?:async )?[^"'`]*:\d+:\d+\)?$/.test(line));

  return {
    name: error.name,
    message: `Database error${operation ? ` in ${operation}` : ''}; message and details withheld`,
    ...(code ? { code } : {}),
    ...(sqlState ? { sqlState } : {}),
    ...(constraint ? { constraint } : {}),
    ...(identifier(meta.modelName) ? { model: identifier(meta.modelName) } : {}),
    ...(operation ? { operation } : {}),
    ...(frames.length ? { stack: frames.join('\n') } : {}),
  };
}
