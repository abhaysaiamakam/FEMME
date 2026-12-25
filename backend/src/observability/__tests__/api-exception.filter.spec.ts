import {
  BadRequestException,
  HttpException,
  ConflictException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
  type ArgumentsHost,
} from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiExceptionFilter } from '../api-exception.filter.js';
import { JsonLogger } from '../json-logger.js';
import { runWithRequestContext } from '../request-context.js';

const HEALTH_SNIPPET = '{"cycleNotes":"synthetic heavy bleeding note"';

function makeHost(options: { headersSent?: boolean; headerRequestId?: string } = {}) {
  const response = {
    headersSent: options.headersSent ?? false,
    statusCode: 200,
    body: undefined as unknown,
    headers: {} as Record<string, string>,
    status: vi.fn(function (this: { statusCode: number }, code: number) {
      this.statusCode = code;
      return this;
    }),
    json: vi.fn(function (this: { body: unknown }, body: unknown) {
      this.body = body;
      return this;
    }),
    setHeader: vi.fn(function (this: { headers: Record<string, string> }, key: string, value: string) {
      this.headers[key] = value;
    }),
    getHeader: vi.fn(() => options.headerRequestId),
  };
  const request = { headers: {} };

  const host = {
    getType: () => 'http',
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => request,
    }),
  } as unknown as ArgumentsHost;

  return { host, response };
}

describe('ApiExceptionFilter', () => {
  const filter = new ApiExceptionFilter();
  let logLines: string[];

  beforeEach(() => {
    logLines = [];
    Logger.overrideLogger(
      new JsonLogger({ level: 'verbose', write: (line) => logLines.push(line) }),
    );
  });

  afterEach(() => {
    Logger.overrideLogger(true);
  });

  function handle(exception: unknown, requestId = 'req-filter-0001') {
    const { host, response } = makeHost();
    runWithRequestContext({ requestId }, () => filter.catch(exception, host));
    return response;
  }

  it('preserves status, error and message of HttpExceptions and adds requestId', () => {
    const response = handle(new NotFoundException('Cycle record not found'));

    expect(response.statusCode).toBe(404);
    expect(response.body).toEqual({
      statusCode: 404,
      error: 'Not Found',
      message: 'Cycle record not found',
      requestId: 'req-filter-0001',
    });
    expect(response.headers['X-Request-ID']).toBe('req-filter-0001');
  });

  it('keeps validation message arrays intact', () => {
    const response = handle(
      new BadRequestException(['periodStart must use the YYYY-MM-DD calendar date format']),
    );

    expect(response.body).toMatchObject({
      statusCode: 400,
      error: 'Bad Request',
      message: ['periodStart must use the YYYY-MM-DD calendar date format'],
    });
  });

  it('adds a reason phrase when the exception body has no error field', () => {
    const response = handle(new UnauthorizedException());

    expect(response.body).toEqual({
      statusCode: 401,
      error: 'Unauthorized',
      message: 'Unauthorized',
      requestId: 'req-filter-0001',
    });
  });

  it('keeps developer-written 4xx/5xx HttpException messages', () => {
    expect(handle(new ConflictException('A document extraction already exists')).body)
      .toMatchObject({ statusCode: 409, message: 'A document extraction already exists' });
    expect(handle(new ServiceUnavailableException('Email delivery is temporarily unavailable')).body)
      .toMatchObject({ statusCode: 503, message: 'Email delivery is temporarily unavailable' });
  });

  it('uses a generic message for object bodies without a string message', () => {
    const response = handle(new ServiceUnavailableException({ status: 'error', internalHost: 'db-1' }));

    expect(response.body).toEqual({
      statusCode: 503,
      error: 'Service Unavailable',
      message: 'Service Unavailable',
      requestId: 'req-filter-0001',
    });
  });

  it('returns a generic 500 for unknown errors and never leaks their details', () => {
    const error = new Error(
      `insert failed for value ${HEALTH_SNIPPET} using postgresql://femme_app:pw-synthetic@db/femme`,
    );

    const response = handle(error);

    expect(response.body).toEqual({
      statusCode: 500,
      error: 'Internal Server Error',
      message: 'Internal server error',
      requestId: 'req-filter-0001',
    });

    // Logged for diagnosis, with the same request ID and redacted secrets.
    expect(logLines).toHaveLength(1);
    const record = JSON.parse(logLines[0]) as Record<string, unknown>;
    expect(record).toMatchObject({ level: 'error', requestId: 'req-filter-0001', statusCode: 500 });
    expect(logLines[0]).not.toContain('pw-synthetic');
  });

  it('preserves client status of body-parser errors with a safe message (no body echo)', () => {
    const parseError = Object.assign(
      new SyntaxError(`Unexpected token } in JSON at position 42: ${HEALTH_SNIPPET}`),
      { status: 400, statusCode: 400, expose: true, type: 'entity.parse.failed' },
    );
    const tooLarge = Object.assign(new Error('request entity too large'), {
      status: 413,
      statusCode: 413,
      expose: true,
      type: 'entity.too.large',
    });

    const parsed = handle(parseError);
    const large = handle(tooLarge);

    expect(parsed.body).toEqual({
      statusCode: 400,
      error: 'Bad Request',
      message: 'Malformed request',
      requestId: 'req-filter-0001',
    });
    expect(JSON.stringify(parsed.body)).not.toContain('cycleNotes');
    expect(large.body).toMatchObject({ statusCode: 413, message: 'Request body is too large' });
    expect(logLines).toHaveLength(0); // client errors are not logged as server failures
  });

  it('hides body content in parser errors that Nest wraps as HttpExceptions', () => {
    // Exactly what @nestjs/platform-express mapException produces.
    let syntaxError: SyntaxError;
    try {
      JSON.parse('{"cycleNotes": heavy bleeding}');
      throw new Error('unreachable');
    } catch (error) {
      syntaxError = Object.assign(error as SyntaxError, { status: 400 });
    }
    expect(syntaxError.message).toContain('heavy'); // V8 quotes the body

    const wrapped = new BadRequestException(syntaxError.message, { cause: syntaxError });
    const tooLargeCause = Object.assign(new Error('request entity too large'), {
      statusCode: 413,
      expose: true,
    });
    const tooLarge = new HttpException('request entity too large', 413, { cause: tooLargeCause });

    const parsed = handle(wrapped);

    expect(parsed.body).toEqual({
      statusCode: 400,
      error: 'Bad Request',
      message: 'Malformed request',
      requestId: 'req-filter-0001',
    });
    expect(JSON.stringify(parsed.body)).not.toMatch(/heavy|bleeding|cycleNotes/);
    expect(handle(tooLarge).body).toMatchObject({ statusCode: 413, message: 'Request body is too large' });
  });

  it('treats non-exposed or 5xx framework statuses as internal errors', () => {
    expect(handle(Object.assign(new Error('x'), { status: 400, expose: false })).body)
      .toMatchObject({ statusCode: 500 });
    expect(handle(Object.assign(new Error('x'), { status: 502, expose: true })).body)
      .toMatchObject({ statusCode: 500 });
  });

  it('does not write a second response when headers were already sent', () => {
    const { host, response } = makeHost({ headersSent: true });

    filter.catch(new Error('late failure'), host);

    expect(response.status).not.toHaveBeenCalled();
    expect(response.json).not.toHaveBeenCalled();
  });

  it('falls back to the response header request ID outside a request context', () => {
    const { host, response } = makeHost({ headerRequestId: 'hdr-req-00001' });

    filter.catch(new NotFoundException(), host);

    expect((response.body as { requestId: string }).requestId).toBe('hdr-req-00001');
  });
});
