import {
  Injectable,
  type OnModuleInit,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';

export const STAFF_TOKEN_AUDIENCE = 'femme-staff';
export const STAFF_TOKEN_TYPE = 'staff';
/** Staff sessions and their access tokens last 30 minutes; no refresh (ADR-036). */
export const STAFF_SESSION_MINUTES = 30;

export interface StaffTokenPayload {
  sub: string;
  sid: string;
  typ: typeof STAFF_TOKEN_TYPE;
}

/**
 * Staff access tokens: a separate secret (STAFF_JWT_SECRET), audience and
 * type from patient tokens, so neither kind can be accepted by the other's
 * guard even if one check were removed (ADR-036).
 */
@Injectable()
export class StaffTokenService implements OnModuleInit {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit(): void {
    const secret = this.config.get<string>('STAFF_JWT_SECRET');

    if (!secret && this.config.get<string>('NODE_ENV') === 'production') {
      throw new Error('STAFF_JWT_SECRET must be set in production.');
    }

    if (secret) {
      this.validate(secret);
    }
  }

  async sign(staffId: string, sessionId: string): Promise<string> {
    return this.jwt.signAsync(
      { sub: staffId, sid: sessionId, typ: STAFF_TOKEN_TYPE } satisfies StaffTokenPayload,
      {
        secret: this.secret(),
        audience: STAFF_TOKEN_AUDIENCE,
        issuer: this.issuer(),
        expiresIn: `${STAFF_SESSION_MINUTES}m`,
        algorithm: 'HS256',
      },
    );
  }

  async verify(token: string): Promise<StaffTokenPayload> {
    let payload: Partial<StaffTokenPayload>;

    try {
      payload = await this.jwt.verifyAsync<StaffTokenPayload>(token, {
        secret: this.secret(),
        audience: STAFF_TOKEN_AUDIENCE,
        issuer: this.issuer(),
        algorithms: ['HS256'],
      });
    } catch (error) {
      if (error instanceof ServiceUnavailableException) {
        throw error;
      }

      throw new UnauthorizedException('Invalid staff token');
    }

    if (
      payload.typ !== STAFF_TOKEN_TYPE ||
      typeof payload.sub !== 'string' ||
      typeof payload.sid !== 'string'
    ) {
      throw new UnauthorizedException('Invalid staff token');
    }

    return payload as StaffTokenPayload;
  }

  private issuer(): string {
    return this.config.get<string>('AUTH_ISSUER', 'femme-api');
  }

  private secret(): string {
    const secret = this.config.get<string>('STAFF_JWT_SECRET');

    if (!secret) {
      throw new ServiceUnavailableException('Staff access is not configured.');
    }

    this.validate(secret);
    return secret;
  }

  private validate(secret: string): void {
    if (secret.length < 32) {
      throw new Error('STAFF_JWT_SECRET must be at least 32 characters.');
    }

    if (secret === this.config.get<string>('JWT_ACCESS_SECRET')) {
      throw new Error('STAFF_JWT_SECRET must differ from JWT_ACCESS_SECRET.');
    }
  }
}
