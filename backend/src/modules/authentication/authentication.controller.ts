
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Ip,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';

import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';

import { AuthenticationService } from './authentication.service.js';
import { LoginDto } from '../identity/dto/login.dto.js';
import {
  REFRESH_COOKIE,
  clearRefreshCookie,
  refreshCookieOptions,
} from './refresh-cookie.js';
import { RateLimitPolicy } from '../../security/rate-limit.policies.js';
import { MfaChallengeDto, exactlyOneFactor } from './mfa/mfa.dto.js';
import { GoogleLoginDto } from './google/google-login.dto.js';
import { GoogleSignInService } from './google/google-sign-in.service.js';

@Controller('auth')
export class AuthenticationController {
  constructor(
    private readonly authenticationService: AuthenticationService,
    private readonly config: ConfigService,
    private readonly googleSignIn: GoogleSignInService,
  ) {}

  private googleClientId(): string | null {
    return this.config.get<string>('GOOGLE_CLIENT_ID')?.trim() || null;
  }

  private getRefreshCookieOptions() {
    return refreshCookieOptions(this.config);
  }

  private setRefreshCookie(response: Response, token: string) {
    response.cookie(
      REFRESH_COOKIE,
      token,
      this.getRefreshCookieOptions(),
    );
  }

  private clearRefreshCookie(response: Response) {
    clearRefreshCookie(response, this.config);
  }

  @Post('login')
  @RateLimitPolicy('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Headers('user-agent') userAgent: string | undefined,
    @Ip() ipAddress: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authenticationService.login(dto, {
      userAgent,
      ipAddress,
    });

    // MFA-enrolled: no session yet; the client completes POST /auth/login/mfa.
    if (result.mfaRequired) {
      return {
        mfaRequired: true,
        mfaToken: result.mfaToken,
        expiresAt: result.expiresAt,
      };
    }

    this.setRefreshCookie(response, result.refreshToken);

    return {
      accessToken: result.accessToken,
      user: result.user,
    };
  }

  /** The public client ID the app's account picker needs; null when Google sign-in is off. */
  @Get('google/client')
  googleClient() {
    return { clientId: this.googleClientId() };
  }

  /** Sign in with a Google ID token from the app's own account picker (ADR-124). */
  @Post('google')
  @RateLimitPolicy('login')
  @HttpCode(HttpStatus.OK)
  async google(
    @Body() dto: GoogleLoginDto,
    @Headers('user-agent') userAgent: string | undefined,
    @Ip() ipAddress: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.googleSignIn.signIn(dto.idToken, { userAgent, ipAddress });
    if (result.mfaRequired) {
      return { mfaRequired: true, mfaToken: result.mfaToken, expiresAt: result.expiresAt };
    }
    this.setRefreshCookie(response, result.refreshToken);
    return { accessToken: result.accessToken, user: result.user };
  }

  /** Second sign-in step: a TOTP code or a recovery code (IDN-037, IDN-070). */
  @Post('login/mfa')
  @RateLimitPolicy('mfaChallenge')
  @HttpCode(HttpStatus.OK)
  async completeMfaLogin(
    @Body() dto: MfaChallengeDto,
    @Headers('user-agent') userAgent: string | undefined,
    @Ip() ipAddress: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (!exactlyOneFactor(dto)) {
      throw new BadRequestException('Provide either code or recoveryCode.');
    }

    const result = await this.authenticationService.completeMfaLogin(
      dto.mfaToken,
      { code: dto.code, recoveryCode: dto.recoveryCode },
      { userAgent, ipAddress },
    );

    this.setRefreshCookie(response, result.refreshToken);

    return {
      accessToken: result.accessToken,
      user: result.user,
    };
  }

  @Post('refresh')
  @RateLimitPolicy('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() request: Request,
    @Headers('user-agent') userAgent: string | undefined,
    @Ip() ipAddress: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const refreshToken = request.cookies?.[REFRESH_COOKIE];

    if (typeof refreshToken !== 'string') {
      throw new UnauthorizedException('Refresh token is required');
    }

    try {
      const result = await this.authenticationService.refresh(
        refreshToken,
        { userAgent, ipAddress },
      );

      this.setRefreshCookie(response, result.refreshToken);

      return {
        accessToken: result.accessToken,
      };
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        this.clearRefreshCookie(response);
      }

      throw error;
    }
  }
}
