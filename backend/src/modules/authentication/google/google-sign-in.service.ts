import { Injectable, UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { randomBytes } from 'node:crypto';

import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../database/prisma/prisma.service.js';
import { PASSWORD_HASH_OPTIONS } from '../../identity/password-hashing.js';
import { AuthenticationService, type LoginResult } from '../authentication.service.js';
import { GOOGLE_REFUSED, GoogleTokenVerifier } from './google-token.verifier.js';

/**
 * Sign in with Google (ADR-124). A proven Google address opens the account
 * with that address, or creates one. The same account rules as a password
 * sign-in apply, and a second factor is still asked for.
 */
@Injectable()
export class GoogleSignInService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly google: GoogleTokenVerifier,
    private readonly authentication: AuthenticationService,
  ) {}

  async signIn(idToken: string, metadata: { userAgent?: string; ipAddress?: string }): Promise<LoginResult> {
    const { email } = await this.google.verify(idToken);
    let user;
    try {
      user = await this.account(email);
    } catch (error) {
      // Two first sign-ins raced: the loser finds the winner's account.
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
      user = await this.account(email);
    }
    if (user.status !== 'ACTIVE' || !user.emailVerifiedAt || user.deletedAt) {
      throw new UnauthorizedException(GOOGLE_REFUSED);
    }
    return this.authentication.openSession(user, metadata);
  }

  private async account(email: string) {
    // No password was chosen: an unguessable one is stored. A password reset sets a real one.
    const passwordHash = await argon2.hash(randomBytes(48).toString('base64url'), PASSWORD_HASH_OPTIONS);
    const include = { mfaTotpFactor: { select: { enabledAt: true } } } as const;
    const proven = { passwordHash, status: 'ACTIVE' as const, emailVerifiedAt: new Date() };

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { email }, include });
      if (!user) return tx.user.create({ data: { email, ...proven }, include });
      // Whoever registered this address never proved it was theirs, so their password goes.
      if (user.status === 'PENDING_VERIFICATION' && !user.deletedAt) return tx.user.update({ where: { id: user.id }, data: proven, include });
      return user;
    });
  }
}
