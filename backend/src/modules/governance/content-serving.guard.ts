import { CanActivate, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** Patient access to content is off unless this is exactly `enabled` (owner safeguard at the stage B gate, 2026-12-08). */
export const CONTENT_SERVING_SETTING = 'FEMME_CONTENT_SERVING';

/**
 * While off, a signed-in patient is answered as if the content routes did not exist. Sign-in is checked first, as on every
 * patient route: a staff or missing token is refused with 401 either way.
 */
@Injectable()
export class ContentServingGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(): boolean {
    if (this.config.get<string>(CONTENT_SERVING_SETTING) !== 'enabled') throw new NotFoundException();
    return true;
  }
}
