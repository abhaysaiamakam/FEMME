import { Injectable, SetMetadata, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { mergeMap, type Observable } from 'rxjs';

import { ModuleSelectionService } from './module-selection.service.js';

const OFFERS_MODULE = 'femme:offers-module';

export interface OfferOptions {
  /** Ask for any condition's module, not only the ones that ask to be offered (M5.7, DOC-076: her yes to each). */
  everyModule?: boolean;
}

/** Marks a route that records a condition she named herself (M10.4, D2) or said yes to from a document (M5.7). */
export const OffersModule = (options: OfferOptions = {}) => SetMetadata(OFFERS_MODULE, options);

/**
 * Adds `moduleOffer` to the answer when the condition she has just recorded has a module she could switch on and has never
 * answered about. It only asks: nothing is switched on without her own request to the module switch.
 */
@Injectable()
export class ModuleOfferInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly modules: ModuleSelectionService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const options = this.reflector.get<OfferOptions | undefined>(OFFERS_MODULE, context.getHandler());
    if (!options) return next.handle();
    const { user } = context.switchToHttp().getRequest<{ user: { userId: string } }>();
    return next.handle().pipe(
      mergeMap(async (body) => {
        const offer = await this.modules.offerFor(user.userId, body as { termVocabulary?: string | null; termCode?: string | null }, options);
        return offer ? { ...(body as Record<string, unknown>), moduleOffer: offer } : body;
      }),
    );
  }
}
