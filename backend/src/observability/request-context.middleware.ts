import { Injectable, Logger, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

import {
  REQUEST_ID_HEADER,
  resolveRequestId,
  runWithRequestContext,
} from './request-context.js';

/**
 * Establishes the request context for everything that runs while handling
 * the request (guards, pipes, services, Prisma calls, outgoing HTTP calls)
 * and echoes the request ID in the `X-Request-ID` response header.
 *
 * Completion logs use the matched route template (e.g. `/health/cycles/:id`),
 * never the raw URL, so resource IDs and query parameters do not reach logs.
 */
const PROBE_ROUTES = new Set(['/health', '/health/live', '/health/ready']);

@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  private readonly logger = new Logger('HTTP');

  use(request: Request, response: Response, next: NextFunction): void {
    const requestId = resolveRequestId(request.headers[REQUEST_ID_HEADER]);
    const startedAt = process.hrtime.bigint();

    response.setHeader('X-Request-ID', requestId);

    response.on('finish', () => {
      const durationMs =
        Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      const route = request.route?.path
        ? `${request.baseUrl}${request.route.path}`
        : 'unmatched';
      const statusCode = response.statusCode;
      const fields = {
        requestId,
        method: request.method,
        route,
        statusCode,
        durationMs: Math.round(durationMs * 10) / 10,
      };

      if (statusCode >= 500) {
        this.logger.error({ msg: 'request completed', ...fields });
      } else if (statusCode >= 400) {
        this.logger.warn({ msg: 'request completed', ...fields });
      } else if (PROBE_ROUTES.has(route)) {
        // Orchestrator probes run every few seconds; keep them out of info logs.
        this.logger.debug({ msg: 'request completed', ...fields });
      } else {
        this.logger.log({ msg: 'request completed', ...fields });
      }
    });

    runWithRequestContext({ requestId }, () => next());
  }
}
