import { describe, expect, it } from 'vitest';

import { JsonLogger } from '../json-logger.js';
import { withoutCommandArguments } from '../redis-errors.js';

// Made up; the test looks for it in what is written.
const SENT = ['synthetic', 'refused', 'value'].join('-');

// The shape ioredis raises when the password is refused (RESP3, then RESP2).
const rejectedSignIns = () => [
  Object.assign(new Error('WRONGPASS invalid username-password pair'), { command: { name: 'hello', args: ['3', 'AUTH', 'default', SENT] } }),
  Object.assign(new Error('WRONGPASS invalid username-password pair'), { command: { name: 'auth', args: [SENT] } }),
];

describe('Redis sign-in errors (TD-108)', () => {
  it('the logger never writes command arguments, however the error is passed', () => {
    const lines: string[] = [];
    const logger = new JsonLogger({ level: 'verbose', write: (line) => lines.push(line) });

    for (const error of rejectedSignIns()) {
      logger.warn({ msg: 'queue connection error', err: error }, 'Test');
      logger.error(error, 'Test');
      logger.error({ msg: 'wrapped', err: new Error('outer', { cause: error }) }, 'Test');
    }

    expect(lines).toHaveLength(6);
    expect(lines.join('\n')).toContain('WRONGPASS');
    expect(lines.join('\n')).not.toContain(SENT);
  });

  it('removes the arguments from the error object itself', () => {
    for (const error of rejectedSignIns()) {
      withoutCommandArguments(error);

      expect(JSON.stringify(error)).not.toContain(SENT);
    }
  });

  it('accepts anything that is not a command error', () => {
    for (const value of [undefined, null, 'text', new Error('connect ECONNREFUSED')]) {
      expect(() => withoutCommandArguments(value)).not.toThrow();
    }
  });
});
