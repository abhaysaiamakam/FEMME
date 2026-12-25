import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';

import { PrismaService } from '../../../database/prisma/prisma.service.js';
import { MfaService } from './mfa.service.js';

/**
 * Step-up MFA for sensitive actions (IDN-037). When the user has MFA
 * enabled, the request's session must have completed a second-factor check
 * (MFA sign-in or POST /auth/mfa/step-up) within the step-up window;
 * otherwise 403 MFA_STEP_UP_REQUIRED. Users without MFA pass.
 *
 * Must run after JwtAuthGuard (apply @UseGuards(JwtAuthGuard) on the class).
 * Apply to sharing, export and account deletion routes when they are built
 * (M9.1, M2.7); today it protects MFA management itself.
 */
@Injectable()
export class MfaStepUpGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mfa: MfaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{
      user?: { userId: string; sessionId: string };
    }>();

    if (!request.user) {
      throw new UnauthorizedException();
    }

    const { userId, sessionId } = request.user;

    if (!(await this.mfa.isEnabled(userId))) {
      return true;
    }

    const session = await this.prisma.authSession.findFirst({
      where: { id: sessionId, userId },
      select: { mfaVerifiedAt: true },
    });

    const verifiedAt = session?.mfaVerifiedAt?.getTime();

    if (verifiedAt !== undefined && Date.now() - verifiedAt <= this.mfa.stepUpWindowMs()) {
      return true;
    }

    throw new ForbiddenException({
      statusCode: HttpStatus.FORBIDDEN,
      error: 'MFA_STEP_UP_REQUIRED',
      message: 'Confirm it is you with your authenticator app or a recovery code to continue.',
    });
  }
}

/** Requires a recent second-factor check when MFA is enabled. */
export const RequireMfaStepUp = () => UseGuards(MfaStepUpGuard);
