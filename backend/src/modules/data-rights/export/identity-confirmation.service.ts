import { HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';

import { PrismaService } from '../../../database/prisma/prisma.service.js';
import { AuditAction } from '../../../generated/prisma/client.js';
import { AuditService } from '../../audit/audit.service.js';

/**
 * D24 (IDN-105): when she has no second factor, a data-rights action needs her password again, so that holding her
 * session is not enough. With a second factor the step-up guard on the route has already asked for it.
 */
@Injectable()
export class IdentityConfirmationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async confirm(userId: string, password: string | undefined, action: string, resourceType = 'DATA_EXPORT'): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true, mfaTotpFactor: { select: { enabledAt: true } } } });
    if (user?.mfaTotpFactor?.enabledAt) return;
    const valid = user && password ? await argon2.verify(user.passwordHash, password).catch(() => false) : false;
    if (valid) return;
    await this.audit.record({ subjectId: userId, actorId: userId, action: AuditAction.ACCESS_DENIED, resourceType, metadata: { operation: 'identity_not_confirmed', for: action } });
    throw new UnauthorizedException({ statusCode: HttpStatus.UNAUTHORIZED, error: 'PASSWORD_INVALID', message: 'Enter your password to continue.' });
  }
}
