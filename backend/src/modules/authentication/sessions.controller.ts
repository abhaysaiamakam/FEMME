import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';

import { SecurityEventsQueryDto } from './dto/security-events.dto.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { SecurityEventsService } from './security-events.service.js';
import { clearRefreshCookie } from './refresh-cookie.js';
import { SessionManagementService } from './session-management.service.js';

/** Session (token family) identifiers are 48 lowercase hex characters. */
const SESSION_ID_PATTERN = /^[a-f0-9]{48}$/;

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/**
 * Logout and session management. Every route requires a live session;
 * revocation takes effect on the very next request because access tokens
 * are validated against their AuthSession row (ADR-005).
 */
@Controller('auth')
@UseGuards(JwtAuthGuard)
export class SessionsController {
  constructor(
    private readonly sessions: SessionManagementService,
    private readonly config: ConfigService,
    private readonly securityEvents: SecurityEventsService,
  ) {}

  /** Her own account-security history (IDN-041): sign-ins, sign-outs, revocations, lockouts and the like. */
  @Get('security-events')
  listSecurityEvents(@Req() request: AuthenticatedRequest, @Query() query: SecurityEventsQueryDto) {
    return this.securityEvents.list(request.user.userId, query);
  }

  /** Ends the current session: revokes its whole refresh-token family. */
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.sessions.logout(request.user.userId, request.user.sessionId);
    clearRefreshCookie(response, this.config);
  }

  /** Lists the user's active sessions (one entry per signed-in device). */
  @Get('sessions')
  async listSessions(@Req() request: AuthenticatedRequest) {
    return {
      data: await this.sessions.listSessions(
        request.user.userId,
        request.user.sessionId,
      ),
    };
  }

  /**
   * Revokes all sessions ("sign out everywhere"), or every session except
   * the current one with `?keepCurrent=true` ("sign out other devices").
   */
  @Delete('sessions')
  @HttpCode(HttpStatus.OK)
  async revokeAllSessions(
    @Req() request: AuthenticatedRequest,
    @Query('keepCurrent') keepCurrentRaw: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const keepCurrent = keepCurrentRaw === 'true';

    const result = await this.sessions.revokeAll(
      request.user.userId,
      request.user.sessionId,
      { keepCurrent },
    );

    if (!keepCurrent) {
      clearRefreshCookie(response, this.config);
    }

    return result;
  }

  /** Revokes one session by ID; unknown or foreign IDs return 404. */
  @Delete('sessions/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async revokeSession(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    if (!SESSION_ID_PATTERN.test(id)) {
      throw new NotFoundException('Session not found');
    }

    const { wasCurrent } = await this.sessions.revokeSession(
      request.user.userId,
      id,
      request.user.sessionId,
    );

    if (wasCurrent) {
      clearRefreshCookie(response, this.config);
    }
  }
}
