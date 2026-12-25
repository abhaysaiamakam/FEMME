import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { AdaptationFeedbackDto, RecordEngagementDto, ResetDto, SetPreferenceDto } from './personalisation.dto.js';
import { RequireStaffPermission, StaffAuthenticated } from '../staff/staff-auth.guard.js';
import { EvaluationService } from './evaluation.service.js';
import { OutcomesService } from './outcomes.service.js';
import { PersonalisationService } from './personalisation.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** Her preference store and its transparency (M14.1). Her own account only; nothing here is health data. */
@Controller('personalisation')
@UseGuards(JwtAuthGuard)
export class PersonalisationController {
  constructor(
    private readonly service: PersonalisationService,
    private readonly outcomes: OutcomesService,
  ) {}

  @Get() view(@Req() req: AuthenticatedRequest) { return this.service.view(req.user.userId); }
  @Get('registry') registry() { return this.service.registry(); }
  @Get('changelog') changelog(@Req() req: AuthenticatedRequest, @Query('limit') limit?: string) { return this.service.changelog(req.user.userId, limit ? Number.parseInt(limit, 10) || 50 : 50); }
  @Get('outcomes') mine(@Req() req: AuthenticatedRequest, @Query('limit') limit?: string) { return this.outcomes.mine(req.user.userId, limit ? Number.parseInt(limit, 10) || 50 : 50); }
  @Post('changelog/:changeId/feedback') @HttpCode(200) feedback(@Req() req: AuthenticatedRequest, @Param('changeId') changeId: string, @Body() dto: AdaptationFeedbackDto) { return this.outcomes.feedback(req.user.userId, changeId, dto.verdict); }
  @Get('experience') experience(@Req() req: AuthenticatedRequest) { return this.service.experience(req.user.userId); }

  @Put('preferences/:key')
  set(@Req() req: AuthenticatedRequest, @Param('key') key: string, @Body() dto: SetPreferenceDto) { return this.service.set(req.user.userId, key, dto.value, dto.expectedVersion); }

  @Delete('preferences/:key') clear(@Req() req: AuthenticatedRequest, @Param('key') key: string) { return this.service.clear(req.user.userId, key); }
  @Post('preferences/:key/revert') @HttpCode(200) revert(@Req() req: AuthenticatedRequest, @Param('key') key: string) { return this.service.revert(req.user.userId, key); }

  @Post('suggestions/refresh') @HttpCode(200) refresh(@Req() req: AuthenticatedRequest) { return this.service.refreshSuggestions(req.user.userId); }
  @Post('suggestions/:key/accept') @HttpCode(200) accept(@Req() req: AuthenticatedRequest, @Param('key') key: string) { return this.service.answer(req.user.userId, key, 'ACCEPT'); }
  @Post('suggestions/:key/reject') @HttpCode(200) reject(@Req() req: AuthenticatedRequest, @Param('key') key: string) { return this.service.answer(req.user.userId, key, 'REJECT'); }

  @Post('reset') @HttpCode(200) reset(@Req() req: AuthenticatedRequest, @Body() dto: ResetDto) { return this.service.reset(req.user.userId, dto.level); }
  @Post('collection/pause') @HttpCode(200) pause(@Req() req: AuthenticatedRequest) { return this.service.pause(req.user.userId); }
  @Post('collection/resume') @HttpCode(200) resume(@Req() req: AuthenticatedRequest) { return this.service.resume(req.user.userId); }

  @Post('engagement') @HttpCode(200) record(@Req() req: AuthenticatedRequest, @Body() dto: RecordEngagementDto) { return this.service.record(req.user.userId, dto.events); }
  @Delete('engagement') forget(@Req() req: AuthenticatedRequest) { return this.service.forget(req.user.userId); }
}

/** Staff's view of how personalisation is working: aggregates only, a group under five withheld, never a woman or a value (M14.3 D4). */
@Controller('staff/personalisation')
@StaffAuthenticated()
export class StaffPersonalisationEvaluationController {
  constructor(private readonly evaluation: EvaluationService) {}

  @Get('evaluation')
  @Header('Cache-Control', 'no-store')
  @RequireStaffPermission('INTELLIGENCE_MONITOR')
  report(@Query('days') days?: string) {
    return this.evaluation.report(new Date(), Math.min(Math.max(Number.parseInt(days ?? '90', 10) || 90, 7), 180));
  }

  @Get('evaluation/trend')
  @Header('Cache-Control', 'no-store')
  @RequireStaffPermission('INTELLIGENCE_MONITOR')
  trend(@Query('metric') metric = 'AUTO_APPLIED', @Query('scope') scope = 'ALL', @Query('days') days?: string) {
    return this.evaluation.trend(metric.slice(0, 32), scope.slice(0, 64), Number.parseInt(days ?? '90', 10) || 90);
  }
}
