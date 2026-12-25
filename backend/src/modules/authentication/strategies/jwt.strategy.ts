
import {
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';

import { PrismaService } from '../../../database/prisma/prisma.service.js';

interface JwtPayload {
  sub: string;
  email: string;
  sid: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('JWT_ACCESS_SECRET'),
      issuer: config.get<string>('AUTH_ISSUER', 'femme-api'),
      audience: config.get<string>(
        'AUTH_AUDIENCE',
        'femme-platform',
      ),
    });
  }

  async validate(payload: JwtPayload) {
    if (
      !payload ||
      typeof payload.sub !== 'string' ||
      typeof payload.email !== 'string' ||
      typeof payload.sid !== 'string'
    ) {
      throw new UnauthorizedException('Invalid access token');
    }

    const session = await this.prisma.authSession.findUnique({
      where: {
        id: payload.sid,
      },
      select: {
        id: true,
        userId: true,
        expiresAt: true,
        revokedAt: true,
        rotatedAt: true,
        user: {
          select: {
            id: true,
            email: true,
            status: true,
            deletedAt: true,
            emailVerifiedAt: true,
            lockedDownAt: true,
          },
        },
      },
    });

    const now = new Date();

    if (
      !session ||
      session.userId !== payload.sub ||
      session.revokedAt ||
      session.rotatedAt ||
      session.expiresAt <= now
    ) {
      throw new UnauthorizedException('Session is invalid or expired');
    }

    const user = session.user;

    if (
      !user ||
      user.status !== 'ACTIVE' ||
      user.deletedAt ||
      !user.emailVerifiedAt ||
      user.lockedDownAt ||
      user.email !== payload.email
    ) {
      throw new UnauthorizedException('Invalid or inactive account');
    }

    return {
      userId: user.id,
      email: user.email,
      sessionId: session.id,
    };
  }
}
