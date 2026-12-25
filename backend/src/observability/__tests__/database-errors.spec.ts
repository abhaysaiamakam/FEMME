import { describe, expect, it } from 'vitest';

import { DATABASE_TEXT_PATTERNS, WITHHELD, describeDatabaseError, isDatabaseError, withoutDatabaseValues } from '../database-errors.js';
import { redact, redactText } from '../redaction.js';
// The code error monitoring runs on every error before it leaves the process (not part of its public entry point).
import { OperationTraceRegistry } from '../../../node_modules/@nestjs/observe/dist/services/operation-trace.registry.js';
import { LogRedactor } from '../../../node_modules/@nestjs/observe/dist/utils/log-redactor.js';

// Synthetic values only.
const MARK = 'ZEBRAWORD';
const named = (name: string, message: string, extra: object = {}) => Object.assign(new Error(message), { name }, extra);

const driverFailure = () =>
  named('error', 'new row for relation "SymptomEntry" violates check constraint "SymptomEntry_x"', {
    severity: 'ERROR',
    code: '23514',
    constraint: 'SymptomEntry_x',
    detail: `Failing row contains (id, ${MARK}).`,
    where: `COPY ${MARK}`,
    hint: MARK,
  });

describe('describing a database error (R-43)', () => {
  it('knows Prisma, driver adapter and PostgreSQL errors, and leaves a failure to connect readable', () => {
    for (const name of ['PrismaClientKnownRequestError', 'PrismaClientUnknownRequestError', 'PrismaClientValidationError', 'PrismaClientRustPanicError', 'DriverAdapterError']) {
      expect(isDatabaseError(named(name, 'x')), name).toBe(true);
    }
    expect(isDatabaseError(driverFailure())).toBe(true);
    expect(isDatabaseError(named('PrismaClientInitializationError', 'Cannot reach the database server'))).toBe(false);
    expect(isDatabaseError(new Error('ordinary'))).toBe(false);
    expect(JSON.stringify(redact(named('PrismaClientInitializationError', 'Cannot reach the database server')))).toContain('Cannot reach');
  });

  it('keeps kind, codes and constraint, and copies no detail, hint, context, property or cause', () => {
    expect(describeDatabaseError(driverFailure())).toMatchObject({ name: 'error', code: '23514', sqlState: '23514', constraint: 'SymptomEntry_x' });
    for (const error of [driverFailure(), named('DriverAdapterError', MARK, { cause: { detail: MARK, originalMessage: MARK }, extra: MARK })]) {
      expect(JSON.stringify(redact({ err: error }))).not.toContain(MARK);
    }
  });

  it('is not fooled by values that look like a stack frame, a constraint name or an operation', () => {
    const value = `${MARK}\n    at someone (/tmp/x.js:1:1)\nconstraint "${MARK}"`;
    const error = named('PrismaClientValidationError', `\nInvalid \`prisma.journalEntry.create()\` invocation:\n\n{ content: "${value}" }`);
    const described = describeDatabaseError(error);
    expect(JSON.stringify(described)).not.toContain(MARK);
    expect(described.operation).toBe('prisma.journalEntry.create()');
  });

  it('masks value-carrying shapes in plain text, to the end of the text', () => {
    for (const shape of [`Failing row contains (a, ${MARK}).`, `Key (email)=(${MARK}) already exists.`, `Invalid \`prisma.x.create()\` invocation: ${MARK}`, `invalid input syntax for type integer: "${MARK}"`, `invalid input value for enum "MealType": "${MARK}"`]) {
      expect(withoutDatabaseValues(`before ${shape}\nafter ${MARK}`), shape).toBe(`before ${WITHHELD}`);
      expect(redactText(`before ${shape}`), shape).not.toContain(MARK);
    }
    expect(withoutDatabaseValues('an ordinary message')).toBe('an ordinary message');
  });

  it('holds in error monitoring even for a message long enough to be cut into parts', () => {
    const build = Reflect.get(OperationTraceRegistry.prototype, 'toErrorPayload') as (this: object, error: Error) => unknown;
    const redactor = new LogRedactor({ patterns: [...DATABASE_TEXT_PATTERNS] });
    for (const times of [10, 2_000, 20_000]) {
      const error = named('PrismaClientValidationError', `Invalid \`prisma.journalEntry.create()\` invocation:\n{ content: "${`${MARK} words `.repeat(times)}" }`);
      expect(JSON.stringify(build.call({ redactor, sourceContext: false }, error)), String(times)).not.toContain(MARK);
    }
  });
});
