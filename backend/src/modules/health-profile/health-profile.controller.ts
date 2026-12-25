import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { UpdateNotificationPreferencesDto, UpdatePreferencesDto, ReviewLegacyDataDto } from './dto/update-preferences.dto.js';
import { UpsertHealthProfileDto } from './dto/upsert-health-profile.dto.js';
import { HealthProfileService } from './health-profile.service.js';
import { LegacyDataService } from './legacy-data.service.js';
import { ProfileOverviewService } from './overview/profile-overview.service.js';
import { PreferencesService } from './preferences.service.js';

interface AuthenticatedRequest extends Request {
  user: {
    userId: string;
    email: string;
    sessionId: string;
  };
}

/** Her own profile. Every route acts on the authenticated user only. */
@Controller('health/profile')
@UseGuards(JwtAuthGuard)
export class HealthProfileController {
  constructor(
    private readonly healthProfileService: HealthProfileService,
    private readonly preferencesService: PreferencesService,
    private readonly legacyDataService: LegacyDataService,
    private readonly overview: ProfileOverviewService,
  ) {}

  @Get('me')
  getMyProfile(@Req() req: AuthenticatedRequest) {
    return this.healthProfileService.getMyProfile(req.user.userId);
  }

  @Put('me')
  upsertMyProfile(@Req() req: AuthenticatedRequest, @Body() dto: UpsertHealthProfileDto) {
    return this.healthProfileService.upsertMyProfile(req.user.userId, dto);
  }

  // No DELETE /me: deleting the profile row would remove the frozen legacy columns that ADR-048
  // and OD-8 keep until M2.7. Owner decision 2026-12-05: temporary HDF-025 exemption (DD-057).

  /**
   * Completeness (IDN-018): the identity fields as before, plus per-section
   * state from the canonical records. Guidance only, never a gate.
   */
  @Get('me/completeness')
  async getCompleteness(@Req() req: AuthenticatedRequest) {
    const identity = await this.healthProfileService.getCompleteness(req.user.userId);
    return { ...identity, ...(await this.overview.getSectionCompleteness(req.user.userId)) };
  }

  /** Profile overview from the canonical records (IDN-001, IDN-005, IDN-006, HDF-015); `status` filters conditions by exact value. */
  @Get('me/overview')
  getOverview(@Req() req: AuthenticatedRequest, @Query('status') status?: string) {
    return this.overview.getOverview(req.user.userId, status);
  }

  /** Medical history (IDN-003): conditions plus procedure, treatment and admission events. */
  @Get('me/medical-history')
  getMedicalHistory(@Req() req: AuthenticatedRequest, @Query('status') status?: string) {
    return this.overview.getMedicalHistory(req.user.userId, status);
  }

  // Preferences (ADR-049)
  @Get('me/preferences')
  getPreferences(@Req() req: AuthenticatedRequest) {
    return this.preferencesService.getMine(req.user.userId);
  }

  @Patch('me/preferences')
  updatePreferences(@Req() req: AuthenticatedRequest, @Body() dto: UpdatePreferencesDto) {
    return this.preferencesService.updateMine(req.user.userId, dto);
  }

  @Put('me/preferences/notifications')
  updateNotifications(@Req() req: AuthenticatedRequest, @Body() dto: UpdateNotificationPreferencesDto) {
    return this.preferencesService.updateNotifications(req.user.userId, dto);
  }

  // Unreviewed legacy profile data (ADR-048), owner-only
  @Get('me/legacy-data')
  listLegacyData(@Req() req: AuthenticatedRequest) {
    return this.legacyDataService.listMine(req.user.userId);
  }

  @Post('me/legacy-data/:id/review')
  reviewLegacyData(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: ReviewLegacyDataDto) {
    return this.legacyDataService.review(req.user.userId, id, dto.reviewState);
  }

  @Delete('me/legacy-data/:id')
  deleteLegacyData(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.legacyDataService.remove(req.user.userId, id);
  }
}
