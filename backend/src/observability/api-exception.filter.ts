import {
  ArgumentsHost,
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Request, Response } from 'express';

import { getRequestId, resolveRequestId } from './request-context.js';

/**
 * Standard error envelope for every API error:
 *
 *   { statusCode, error, message, requestId }
 *
 * `statusCode`, `error` and `message` keep the shape Nest already produced
 * (clients and the e2e anti-enumeration tests depend on it); `requestId`
 * is added so a user-reported error can be matched to server logs.
 *
 * - HttpException: status and developer-written message are preserved.
 * - Framework errors with a client status (e.g. malformed JSON, body too
 *   large): status is preserved but the message is replaced with a fixed
 *   safe text, because parser messages can echo request-body content.
 * - Anything else: 500 with a generic message; the details are logged
 *   (redacted) and never returned.
 */
export interface ApiErrorBody {
  statusCode: number;
  error: string;
  message: string | string[];
  requestId: string;
}

const SAFE_CLIENT_MESSAGES: Record<number, string> = {
  400: 'Malformed request',
  413: 'Request body is too large',
  415: 'Unsupported media type',
};

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('ApiExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') {
      throw exception;
    }

    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<Request>();

    const requestId =
      getRequestId() ??
      (response.getHeader('X-Request-ID') as string | undefined) ??
      resolveRequestId(request.headers['x-request-id']);

    const body = this.toBody(exception, requestId);

    if (body.statusCode >= 500) {
      this.logger.error({
        msg: 'request failed',
        requestId,
        statusCode: body.statusCode,
        err: exception,
      });
    }

    if (response.headersSent) {
      return;
    }

    response.setHeader('X-Request-ID', requestId);
    response.status(body.statusCode).json(body);
  }

  private toBody(exception: unknown, requestId: string): ApiErrorBody {
    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();

      // Nest wraps body-parser / http-errors failures (malformed JSON,
      // body too large, bad URI encoding) in an HttpException whose cause is
      // the original error. Their messages can quote the request body
      // (V8: `Unexpected token 'h', ..."heavy blee"... is not valid JSON`),
      // so the status is kept and the message replaced.
      if (isFrameworkClientError(exception.cause)) {
        return {
          statusCode,
          error: reasonPhrase(statusCode),
          message: SAFE_CLIENT_MESSAGES[statusCode] ?? reasonPhrase(statusCode),
          requestId,
        };
      }

      const payload = exception.getResponse();

      if (typeof payload === 'string') {
        return {
          statusCode,
          error: reasonPhrase(statusCode),
          message: payload,
          requestId,
        };
      }

      const record = (payload ?? {}) as Record<string, unknown>;
      const message = record.message;

      return {
        statusCode,
        error:
          typeof record.error === 'string'
            ? record.error
            : reasonPhrase(statusCode),
        message:
          typeof message === 'string' ||
          (Array.isArray(message) &&
            message.every((item) => typeof item === 'string'))
            ? (message as string | string[])
            : reasonPhrase(statusCode),
        requestId,
      };
    }

    const clientStatus = clientErrorStatus(exception);

    if (clientStatus !== undefined) {
      return {
        statusCode: clientStatus,
        error: reasonPhrase(clientStatus),
        message: SAFE_CLIENT_MESSAGES[clientStatus] ?? reasonPhrase(clientStatus),
        requestId,
      };
    }

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      error: 'Internal Server Error',
      message: 'Internal server error',
      requestId,
    };
  }
}

/**
 * Errors from Express middleware (body-parser, http-errors) carry a numeric
 * `status`/`statusCode` and `expose: true` for client errors.
 */
function clientErrorStatus(exception: unknown): number | undefined {
  if (!exception || typeof exception !== 'object') {
    return undefined;
  }

  const candidate = exception as {
    status?: unknown;
    statusCode?: unknown;
    expose?: unknown;
  };
  const status = candidate.statusCode ?? candidate.status;

  if (
    typeof status === 'number' &&
    Number.isInteger(status) &&
    status >= 400 &&
    status < 500 &&
    candidate.expose === true
  ) {
    return status;
  }

  return undefined;
}

/** Errors raised by Express/body-parser/http-errors before a handler runs. */
function isFrameworkClientError(cause: unknown): boolean {
  if (!(cause instanceof Error)) {
    return false;
  }

  const candidate = cause as { status?: unknown; statusCode?: unknown };
  const status = candidate.statusCode ?? candidate.status;

  return typeof status === 'number' && status >= 400 && status < 500;
}

function reasonPhrase(statusCode: number): string {
  const name = HttpStatus[statusCode];

  if (typeof name !== 'string') {
    return statusCode >= 500 ? 'Internal Server Error' : 'Error';
  }

  return name
    .toLowerCase()
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}
