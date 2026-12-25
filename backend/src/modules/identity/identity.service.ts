
import { Injectable, Logger } from '@nestjs/common';

import * as argon2 from 'argon2';

import { Prisma } from '../../generated/prisma/client.js';
import { demoWithoutEmail } from '../demo/demo-mode.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { RegisterDto } from './dto/register.dto.js';
import { EmailVerificationService } from './email-verification.service.js';
import { PASSWORD_HASH_OPTIONS } from './password-hashing.js';

/** Identical response for every registration outcome (no account enumeration). */
export const REGISTRATION_ACCEPTED = {
  message:
    'If this email address can be registered, a verification email will be sent. Please check your inbox.',
} as const;

@Injectable()
export class IdentityService {
  private readonly logger = new Logger(IdentityService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailVerificationService: EmailVerificationService,
  ) {}

  /**
   * Registration is enumeration-safe (SEC-010, IDN-031): a new address, an
   * already registered address, a concurrent duplicate and a verification
   * email failure all return the same 201 response, after the same argon2
   * work. The verification email is dispatched without awaiting SMTP so that
   * delivery latency does not distinguish new accounts either.
   *
   * In a demonstration copy that sends no email the new account is ready at once; the response is the same.
   */
  async register(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase();

    // Always hash first so both paths spend the same time.
    const passwordHash = await argon2.hash(dto.password, PASSWORD_HASH_OPTIONS);

    const existingUser = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });

    if (!existingUser) {
      const noEmail = demoWithoutEmail();
      let created: { id: string; email: string } | null = null;

      try {
        created = await this.prisma.user.create({
          data: {
            email,
            passwordHash,
            ...(noEmail ? { status: 'ACTIVE' as const, emailVerifiedAt: new Date() } : { status: 'PENDING_VERIFICATION' as const }),
          },
          select: { id: true, email: true },
        });
      } catch (error) {
        // A concurrent registration of the same address won the race.
        const duplicate =
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002';

        if (!duplicate) {
          throw error;
        }
      }

      if (created && !noEmail) {
        const { id, email: address } = created;

        void this.emailVerificationService.issue(id, address).catch((error) => {
          // The account stays pending; the user can use resend-verification.
          this.logger.error({
            msg: 'Verification email could not be issued after registration',
            userId: id,
            err: error,
          });
        });
      }
    }

    return REGISTRATION_ACCEPTED;
  }

async resendVerification(emailInput: string) {
  const email = emailInput.trim().toLowerCase();

  const user = await this.prisma.user.findFirst({
    where: {
      email,
      status: 'PENDING_VERIFICATION',
      emailVerifiedAt: null,
      deletedAt: null,
    },
    select: {
      id: true,
      email: true,
    },
  });

  if (user) {
    await this.emailVerificationService.issue(user.id, user.email);
  }

  return {
    message:
      'If an account requires verification, a verification email will be sent.',
  };
}

}
