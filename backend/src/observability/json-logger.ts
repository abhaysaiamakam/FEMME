import type { LoggerService, LogLevel } from '@nestjs/common';

import { describeDatabaseError, isDatabaseError } from './database-errors.js';
import { redact, redactText } from './redaction.js';
import { getRequestId } from './request-context.js';

/**
 * Nest log levels in increasing severity, mapped to conventional names in
 * the JSON output (`log` is emitted as `info`).
 */
const LEVEL_ORDER: LogLevel[] = [
  'verbose',
  'debug',
  'log',
  'warn',
  'error',
  'fatal',
];

const OUTPUT_LEVEL: Record<LogLevel, string> = {
  verbose: 'trace',
  debug: 'debug',
  log: 'info',
  warn: 'warn',
  error: 'error',
  fatal: 'fatal',
};

export interface JsonLoggerOptions {
  level?: LogLevel;
  service?: string;
  /** Destination for log lines; defaults to stdout (stderr for warn+). */
  write?: (line: string, level: LogLevel) => void;
  now?: () => Date;
}

/**
 * Resolves the minimum level from LOG_LEVEL, otherwise from NODE_ENV:
 * production → log, test → warn, anything else → debug.
 */
export function resolveLogLevel(
  env: NodeJS.ProcessEnv = process.env,
): LogLevel {
  const configured = env.LOG_LEVEL?.trim().toLowerCase();

  if (configured === 'info') {
    return 'log';
  }

  if (configured && (LEVEL_ORDER as string[]).includes(configured)) {
    return configured as LogLevel;
  }

  if (env.NODE_ENV === 'production') {
    return 'log';
  }

  return env.NODE_ENV === 'test' ? 'warn' : 'debug';
}

/**
 * Structured JSON logger: one line per record with time, level, service,
 * context, message, the current request ID and any structured fields.
 * Every message, field and stack trace passes through `redact`.
 */
export class JsonLogger implements LoggerService {
  private readonly minimumIndex: number;
  private readonly service: string;
  private readonly write: (line: string, level: LogLevel) => void;
  private readonly now: () => Date;

  constructor(options: JsonLoggerOptions = {}) {
    this.minimumIndex = LEVEL_ORDER.indexOf(options.level ?? resolveLogLevel());
    this.service = options.service ?? 'femme-backend';
    this.now = options.now ?? (() => new Date());
    this.write =
      options.write ??
      ((line, level) => {
        const stream =
          LEVEL_ORDER.indexOf(level) >= LEVEL_ORDER.indexOf('warn')
            ? process.stderr
            : process.stdout;
        stream.write(`${line}\n`);
      });
  }

  isLevelEnabled(level: LogLevel): boolean {
    return LEVEL_ORDER.indexOf(level) >= this.minimumIndex;
  }

  log(message: unknown, ...optionalParams: unknown[]): void {
    this.emit('log', message, optionalParams);
  }

  error(message: unknown, ...optionalParams: unknown[]): void {
    this.emit('error', message, optionalParams);
  }

  warn(message: unknown, ...optionalParams: unknown[]): void {
    this.emit('warn', message, optionalParams);
  }

  debug(message: unknown, ...optionalParams: unknown[]): void {
    this.emit('debug', message, optionalParams);
  }

  verbose(message: unknown, ...optionalParams: unknown[]): void {
    this.emit('verbose', message, optionalParams);
  }

  fatal(message: unknown, ...optionalParams: unknown[]): void {
    this.emit('fatal', message, optionalParams);
  }

  private emit(level: LogLevel, message: unknown, params: unknown[]): void {
    if (!this.isLevelEnabled(level)) {
      return;
    }

    // Nest's static Logger appends its context as the last string argument;
    // for error(), a preceding string argument is the stack trace.
    const remaining = [...params];
    let context: string | undefined;
    let stack: string | undefined;

    if (typeof remaining.at(-1) === 'string') {
      context = remaining.pop() as string;
    }

    const fields: Record<string, unknown> = {};

    for (const param of remaining) {
      if (typeof param === 'string') {
        if ((level === 'error' || level === 'fatal') && stack === undefined) {
          stack = param;
        } else {
          fields.detail = param;
        }
      } else if (param instanceof Error) {
        fields.err = param;
      } else if (param && typeof param === 'object') {
        Object.assign(fields, param);
      }
    }

    let msg: string;

    if (message instanceof Error) {
      // A database error's own message is never the log message (R-43).
      msg = isDatabaseError(message) ? describeDatabaseError(message).message : message.message;
      fields.err ??= message;
    } else if (typeof message === 'string') {
      msg = message;
    } else if (message && typeof message === 'object') {
      const { msg: inner, message: innerMessage, ...rest } =
        message as Record<string, unknown>;
      const text = inner ?? innerMessage;
      msg = typeof text === 'string' ? text : text === undefined ? '' : JSON.stringify(redact(text));
      Object.assign(fields, rest);
    } else {
      msg = String(message);
    }

    const record: Record<string, unknown> = {
      time: this.now().toISOString(),
      level: OUTPUT_LEVEL[level],
      service: this.service,
      ...(context ? { context } : {}),
      msg: redactText(msg),
    };

    const requestId = getRequestId();

    if (requestId) {
      record.requestId = requestId;
    }

    // Reserved keys cannot be overwritten by caller-supplied fields.
    const safeFields = redact(fields) as Record<string, unknown>;

    for (const [key, value] of Object.entries(safeFields)) {
      if (!(key in record) && value !== undefined) {
        record[key] = value;
      }
    }

    if (stack) {
      record.stack = redactText(stack);
    }

    let line: string;

    try {
      line = JSON.stringify(record);
    } catch {
      line = JSON.stringify({
        time: record.time,
        level: record.level,
        service: this.service,
        msg: 'Log record could not be serialised',
      });
    }

    this.write(line, level);
  }
}
