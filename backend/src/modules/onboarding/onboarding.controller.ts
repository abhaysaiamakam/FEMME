import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { IdempotencyService, IdempotentCreate, idempotentRequest } from '../idempotency/idempotency.service.js';
import type { CreateMedicalConditionDto } from '../medical-conditions/dto/create-medical-condition.dto.js';
import { MedicalConditionsService } from '../medical-conditions/medical-conditions.service.js';
import { ConditionStepDto, ModuleChoiceDto, UpdateJourneysDto } from './dto/onboarding.dto.js';
import { OffersModule } from './module-offer.js';
import { ModuleSelectionService } from './module-selection.service.js';
import { OnboardingService } from './onboarding.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/**
 * Adaptive onboarding (M1.6, plan §6). Every route acts on the signed-in
 * user's own choices only (`me`): no owner parameter, no permission scope,
 * so no share or break-glass grant can reach them (D8).
 */
@Controller('onboarding')
@UseGuards(JwtAuthGuard)
export class OnboardingController {
  constructor(
    private readonly onboarding: OnboardingService,
    private readonly conditions: MedicalConditionsService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get('catalogue')
  catalogue() {
    return this.onboarding.catalogue();
  }

  @Get('me')
  getMine(@Req() req: AuthenticatedRequest) {
    return this.onboarding.getMine(req.user.userId);
  }

  @Put('me/journeys')
  setJourneys(@Req() req: AuthenticatedRequest, @Body() dto: UpdateJourneysDto) {
    return this.onboarding.setJourneys(req.user.userId, dto);
  }

  @Post('me/complete')
  @HttpCode(HttpStatus.OK)
  complete(@Req() req: AuthenticatedRequest) {
    return this.onboarding.finish(req.user.userId, 'COMPLETED');
  }

  @Post('me/skip')
  @HttpCode(HttpStatus.OK)
  skip(@Req() req: AuthenticatedRequest) {
    return this.onboarding.finish(req.user.userId, 'SKIPPED');
  }

  /**
   * The records-only journey's condition step (D7, D12): a condition with the
   * status she chose, through the existing conditions service (same table,
   * provenance, revisions, audit; Idempotency-Key as ADR-054). Open only
   * while that journey is ENABLED (D1).
   */
  @Post('me/steps/condition')
  @OffersModule()
  @IdempotentCreate()
  async conditionStep(@Req() req: AuthenticatedRequest, @Body() dto: ConditionStepDto) {
    await this.onboarding.assertStepOpen(req.user.userId, 'records-only.condition');
    const condition = { name: dto.name, status: dto.status } as CreateMedicalConditionDto;
    return this.idempotency.run(
      idempotentRequest(req, 'POST /onboarding/me/steps/condition', 'MedicalCondition', {}, dto),
      (claim) => this.conditions.createCondition(req.user.userId, condition, claim),
      (id) => this.conditions.getCondition(req.user.userId, id),
    );
  }

  @Post('me/steps/:stepKey/skip')
  @HttpCode(HttpStatus.OK)
  skipStep(@Req() req: AuthenticatedRequest, @Param('stepKey') stepKey: string) {
    return this.onboarding.skipStep(req.user.userId, stepKey);
  }

  @Post('me/prompts/stop')
  @HttpCode(HttpStatus.OK)
  stopPrompts(@Req() req: AuthenticatedRequest) {
    return this.onboarding.stopPrompts(req.user.userId);
  }

  @Post('me/prompts/:stepKey/dismiss')
  @HttpCode(HttpStatus.OK)
  dismissPrompt(@Req() req: AuthenticatedRequest, @Param('stepKey') stepKey: string) {
    return this.onboarding.dismissPrompt(req.user.userId, stepKey);
  }

  @Post('me/prompts/:stepKey/postpone')
  @HttpCode(HttpStatus.OK)
  postponePrompt(@Req() req: AuthenticatedRequest, @Param('stepKey') stepKey: string) {
    return this.onboarding.postponePrompt(req.user.userId, stepKey);
  }
}

/**
 * Her modules and experience configuration (IDN-094, PAH-051, PAH-053).
 * Registered before the profile-sections controller so its generic
 * `me/:section` route cannot capture these paths.
 */
@Controller('health/profile/me')
@UseGuards(JwtAuthGuard)
export class ProfileModulesController {
  constructor(private readonly modules: ModuleSelectionService) {}

  @Get('modules')
  listModules(@Req() req: AuthenticatedRequest) {
    return this.modules.listMine(req.user.userId);
  }

  @Put('modules/:moduleKey')
  setModule(@Req() req: AuthenticatedRequest, @Param('moduleKey') moduleKey: string, @Body() dto: ModuleChoiceDto) {
    return this.modules.setMine(req.user.userId, moduleKey, dto.enabled);
  }

  @Get('experience')
  experience(@Req() req: AuthenticatedRequest) {
    return this.modules.experience(req.user.userId);
  }
}
