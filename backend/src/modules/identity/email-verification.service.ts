
import {
  BadRequestException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { EmailService } from '../email/email.service.js';

@Injectable()
export class EmailVerificationService {
  private readonly logger = new Logger(EmailVerificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
    private readonly configService: ConfigService,
  ) {}

  private getTtlMinutes(): number {
    const value = Number(
      this.configService.getOrThrow<string>(
        'EMAIL_VERIFICATION_TTL_MINUTES',
      ),
    );

    if (!Number.isInteger(value) || value < 5 || value > 1440) {
      throw new Error(
        'EMAIL_VERIFICATION_TTL_MINUTES must be between 5 and 1440.',
      );
    }

    return value;
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  async issue(userId: string, email: string): Promise<void> {
    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = this.hashToken(rawToken);

    const ttlMinutes = this.getTtlMinutes();
    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + ttlMinutes * 60 * 1000,
    );

    await this.prisma.$transaction(async (tx) => {
      await tx.emailVerificationToken.updateMany({
        where: {
          userId,
          usedAt: null,
        },
        data: {
          usedAt: now,
        },
      });

      await tx.emailVerificationToken.create({
        data: {
          userId,
          tokenHash,
          expiresAt,
        },
      });
    });

    await this.emailService.sendVerificationEmail(email, rawToken);

    this.logger.log('Verification email queued for delivery.');
  }

  async verify(rawToken: string): Promise<{ verified: true }> {
    if (
      typeof rawToken !== 'string' ||
      rawToken.length < 40 ||
      rawToken.length > 128
    ) {
      throw new BadRequestException('Invalid or expired verification link.');
    }

    const tokenHash = this.hashToken(rawToken);
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      const token = await tx.emailVerificationToken.findUnique({
        where: { tokenHash },
      });

      if (
        !token ||
        token.usedAt ||
        token.expiresAt <= now
      ) {
        throw new BadRequestException(
          'Invalid or expired verification link.',
        );
      }

      const consumed = await tx.emailVerificationToken.updateMany({
        where: {
          id: token.id,
          usedAt: null,
          expiresAt: { gt: now },
        },
        data: {
          usedAt: now,
        },
      });

      if (consumed.count !== 1) {
        throw new BadRequestException(
          'Invalid or expired verification link.',
        );
      }

      const activated = await tx.user.updateMany({
        where: {
          id: token.userId,
          status: 'PENDING_VERIFICATION',
          emailVerifiedAt: null,
          deletedAt: null,
        },
        data: {
          status: 'ACTIVE',
          emailVerifiedAt: now,
        },
      });

      if (activated.count !== 1) {
        throw new BadRequestException(
          'This account cannot be activated.',
        );
      }

      await tx.emailVerificationToken.updateMany({
        where: {
          userId: token.userId,
          usedAt: null,
        },
        data: {
          usedAt: now,
        },
      });
    });

    return { verified: true };
  }
}
