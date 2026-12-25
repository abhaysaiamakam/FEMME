import { REDACTED } from './redaction.js';

/**
 * ioredis attaches the failed command to the error it raises. When Redis rejects
 * the password that command is the sign-in itself, password included (TD-108).
 * The arguments are replaced on the error object, so that nothing which later
 * prints it (any logger, `console`, a crash report) can show them.
 */
export function withoutCommandArguments(error: unknown): void {
  const command = (error as { command?: { args?: unknown } } | null | undefined)?.command;

  if (command?.args !== undefined) {
    command.args = REDACTED;
  }
}
