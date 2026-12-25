import { Injectable, type ExecutionContext } from '@nestjs/common';
import { ThrottlerGuard, type ThrottlerLimitDetail } from '@nestjs/throttler';

/**
 * ThrottlerGuard that also sets the standard `Retry-After` header (seconds)
 * on 429 responses; named throttlers otherwise only emit
 * `Retry-After-<name>` (SEC-012 acceptance: "429 with Retry-After").
 */
@Injectable()
export class FemmeThrottlerGuard extends ThrottlerGuard {
  protected async throwThrottlingException(
    context: ExecutionContext,
    detail: ThrottlerLimitDetail,
  ): Promise<void> {
    const { res } = this.getRequestResponse(context);
    this.setResponseHeader(res, 'Retry-After', Math.max(1, detail.timeToBlockExpire));

    await super.throwThrottlingException(context, detail);
  }
}
