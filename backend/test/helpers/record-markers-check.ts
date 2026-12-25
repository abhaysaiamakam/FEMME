import { isDeepStrictEqual } from 'node:util';

import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from '@nestjs/common';
import { map, type Observable } from 'rxjs';

import { withRecordMarkers } from '../../src/modules/health-records/record-markers.js';

/**
 * E2E guard (M2.6, TD-39, ADR-055): every response must already carry the
 * provenance and revision markers of each record in it. `withRecordMarkers`
 * is idempotent and each object's markers depend only on its own stored
 * fields, so a body it would change is a body where some route forgot to
 * map a record. Such a response fails with 500 and the route in the message.
 * Registered for every e2e app (test only; production has no such check).
 */
@Injectable()
export class RecordMarkersCheckInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      map((body: unknown) => {
        if (!isDeepStrictEqual(withRecordMarkers(body), body)) {
          const req = context.switchToHttp().getRequest<{ method?: string; route?: { path?: string } }>();
          throw new Error(`Record markers missing in the response of ${req.method} ${req.route?.path}`);
        }
        return body;
      }),
    );
  }
}
