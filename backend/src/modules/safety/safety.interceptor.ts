import { Injectable, SetMetadata, UseInterceptors, applyDecorators, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { mergeMap, type Observable } from 'rxjs';

import type { SafetyKind } from './safety-records.js';
import { SafetyService } from './safety.service.js';

export const SAFETY_KIND = 'femme:safety-kind';

/** Adds `safety` to the answer of a write. A replayed write is answered the same way (D4, D5). */
@Injectable()
export class SafetyInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly safety: SafetyService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const kind = this.reflector.get<SafetyKind>(SAFETY_KIND, context.getHandler());
    return next.handle().pipe(mergeMap(async (body) => ({ ...(body as Record<string, unknown>), safety: await this.safety.check(kind, body) })));
  }
}

/** Marks a route that creates or changes a checked record. A guard test fails when one is missing. */
export const SafetyChecked = (kind: SafetyKind) => applyDecorators(SetMetadata(SAFETY_KIND, kind), UseInterceptors(SafetyInterceptor));
