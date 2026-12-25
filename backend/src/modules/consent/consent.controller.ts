
import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { ConsentService } from './consent.service.js';
import { ConsentCentreService } from './consent-centre.service.js';
import { GrantConsentDto } from './dto/grant-consent.dto.js';
import { CheckConsentDto } from './dto/check-consent.dto.js';

interface AuthenticatedRequest extends Request {
  user: {
    userId: string;
    email: string;
    sessionId: string;
  };
}

@Controller('consent')
@UseGuards(JwtAuthGuard)
export class ConsentController {
  constructor(
    private readonly consentService: ConsentService,
    private readonly consentCentre: ConsentCentreService,
  ) {}

  @Get('policies')
  listPolicies() {
    return this.consentService.listActivePolicies();
  }

  /**
   * Consent centre: every purpose with its current policy, her decision,
   * history, available actions and unavailable features (CON-004, IDN-015).
   */
  @Get('centre')
  getCentre(@Req() req: AuthenticatedRequest) {
    return this.consentCentre.getCentre(req.user.userId);
  }

  /** Exact policy text: active policies, or ones she has a decision against. */
  @Get('policies/:id')
  getPolicy(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    return this.consentService.getPolicyForUser(req.user.userId, id);
  }

  @Post('grant')
  grantConsent(
    @Req() req: AuthenticatedRequest,
    @Body() dto: GrantConsentDto,
  ) {
    return this.consentService.grantConsent(
      req.user.userId,
      dto,
    );
  }

  @Get('me')
  getMyHistory(@Req() req: AuthenticatedRequest) {
    return this.consentService.getMyConsentHistory(
      req.user.userId,
    );
  }

  @Post(':id/withdraw')
  withdrawConsent(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    return this.consentService.withdrawConsent(
      req.user.userId,
      id,
    );
  }

  @Get('check')
  checkConsent(
    @Req() req: AuthenticatedRequest,
    @Query() query: CheckConsentDto,
  ) {
    return this.consentService.checkConsent(
      req.user.userId,
      query.type,
      query.purposeKey,
    );
  }
}
