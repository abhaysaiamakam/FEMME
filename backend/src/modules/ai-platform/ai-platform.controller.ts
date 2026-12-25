import { Controller, Get, Header, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { RequireStaffPermission, StaffAuthenticated } from '../staff/staff-auth.guard.js';
import { AiGateway } from './ai-gateway.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** What a woman can learn about AI: whether it can answer now, and whether she has allowed it. Never which provider, never a limit or a key. */
@Controller('ai')
@UseGuards(JwtAuthGuard)
export class AiStatusController {
  constructor(private readonly gateway: AiGateway) {}

  @Get('status')
  @Header('Cache-Control', 'private, no-store')
  async status(@Req() req: AuthenticatedRequest) {
    return { available: this.gateway.available, consentGranted: await this.gateway.hasConsent(req.user.userId) };
  }
}

/** Staff monitoring of the AI platform: numbers only, never a prompt, an answer or a patient. */
@Controller('staff/ai')
@StaffAuthenticated()
export class StaffAiController {
  constructor(private readonly gateway: AiGateway) {}

  @Get('status')
  @RequireStaffPermission('INTELLIGENCE_MONITOR')
  status() {
    return this.gateway.snapshot();
  }

  @Post('connectivity-check')
  @RequireStaffPermission('INTELLIGENCE_MONITOR')
  check() {
    return this.gateway.connectivityCheck();
  }
}
