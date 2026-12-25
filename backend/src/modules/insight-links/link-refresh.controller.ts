import { Controller, HttpCode, Post, ServiceUnavailableException, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { DEFAULT_TIME_ZONE } from '../health-profile/language-registry.js';
import { todayIn } from '../pregnancy-dating/pregnancy-dating-summary.js';
import { RelationshipFindingService } from '../cross-condition/relationship/relationship-finding.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/**
 * Her own request to look for links across her records. Owner only; the consent checks and the approved relationships decide what runs,
 * exactly as before. Without this (and the daily pass) a first link was never calculated outside the tests.
 */
@Controller('health/findings')
@UseGuards(JwtAuthGuard)
export class LinkRefreshController {
  constructor(
    private readonly findings: RelationshipFindingService,
    private readonly prisma: PrismaService,
  ) {}

  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: AuthenticatedRequest) {
    const preferences = await this.prisma.userPreferences.findUnique({ where: { userId: req.user.userId }, select: { timeZone: true } });
    const done = await this.findings.refresh(req.user.userId, todayIn(new Date(), preferences?.timeZone ?? DEFAULT_TIME_ZONE)).catch((error: unknown) => {
      // the intelligence service is down or refused the call: say so plainly, with nothing about her
      if (error instanceof Error && error.message === 'CROSS_CONDITION_ANALYSES_UNAVAILABLE') throw new ServiceUnavailableException('Looking for links is not available right now. Try again later.');
      throw error;
    });
    return { calculated: done.length, results: done };
  }
}
