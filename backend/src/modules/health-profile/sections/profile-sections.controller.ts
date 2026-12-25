import { Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { IdempotencyService, IdempotentCreate, idempotentRequest } from '../../idempotency/idempotency.service.js';

import { JwtAuthGuard } from '../../authentication/guards/jwt-auth.guard.js';
import { ProfileSectionsService } from './profile-sections.service.js';
import { ASSERTION_ROUTE_KEYS, SECTIONS, type AssertionSection } from './section-definitions.js';
import {
  AllergyAssessmentDto,
  CreateAllergyDto,
  CreateContraceptionDto,
  CreateFamilyHistoryDto,
  CreateGoalDto,
  CreatePregnancyDto,
  LifestyleDto,
  ReproductiveHistoryDto,
  SectionAssertionDto,
  UpdateAllergyDto,
  UpdateContraceptionDto,
  UpdateFamilyHistoryDto,
  UpdateGoalDto,
  UpdatePregnancyDto,
} from './section-dtos.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

const SHARED_LISTS = new Set(['pregnancies', 'contraception', 'allergies', 'family-history']);
const SHARED_SINGLES = new Set(['reproductive-history', 'lifestyle']);

/** The validated body's own fields as a plain record for the generic section writer. */
function fields(dto: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(dto));
}

function assertionSection(routeKey: string): AssertionSection {
  const section = ASSERTION_ROUTE_KEYS[routeKey];
  if (!section) throw new NotFoundException('Profile section not found');
  return section;
}

/**
 * Typed profile sections (M1.5 stage B). Her own routes under `me/`; read-only
 * shared routes for an authorised clinician; goals are owner-only.
 */
@Controller('health/profile')
@UseGuards(JwtAuthGuard)
export class ProfileSectionsController {
  constructor(
    private readonly sections: ProfileSectionsService,
    private readonly idempotency: IdempotencyService,
  ) {}

  // ---- one-per-user sections
  @Get('me/reproductive-history') getReproductive(@Req() req: AuthenticatedRequest) {
    return this.sections.getSingle(req.user.userId, req.user.userId, 'reproductive-history');
  }
  @Put('me/reproductive-history') putReproductive(@Req() req: AuthenticatedRequest, @Body() dto: ReproductiveHistoryDto) {
    return this.sections.upsertSingle(req.user.userId, 'reproductive-history', fields(dto));
  }
  @Delete('me/reproductive-history') deleteReproductive(@Req() req: AuthenticatedRequest) {
    return this.sections.remove(req.user.userId, 'reproductive-history');
  }
  @Get('me/lifestyle') getLifestyle(@Req() req: AuthenticatedRequest) {
    return this.sections.getSingle(req.user.userId, req.user.userId, 'lifestyle');
  }
  @Put('me/lifestyle') putLifestyle(@Req() req: AuthenticatedRequest, @Body() dto: LifestyleDto) {
    return this.sections.upsertSingle(req.user.userId, 'lifestyle', fields(dto));
  }
  @Delete('me/lifestyle') deleteLifestyle(@Req() req: AuthenticatedRequest) {
    return this.sections.remove(req.user.userId, 'lifestyle');
  }

  // ---- list sections: create / update per section (typed bodies)
  @Post('me/pregnancies') @IdempotentCreate() createPregnancy(@Req() req: AuthenticatedRequest, @Body() dto: CreatePregnancyDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/profile/me/pregnancies', 'Pregnancy', {}, dto),
      (claim) => this.sections.create(req.user.userId, 'pregnancies', fields(dto), claim),
      (id) => this.sections.getOne(req.user.userId, 'pregnancies', id),
    );
  }
  @Patch('me/pregnancies/:id') updatePregnancy(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: UpdatePregnancyDto) {
    return this.sections.update(req.user.userId, 'pregnancies', id, fields(dto));
  }
  @Post('me/contraception') @IdempotentCreate() createContraception(@Req() req: AuthenticatedRequest, @Body() dto: CreateContraceptionDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/profile/me/contraception', 'ContraceptionPeriod', {}, dto),
      (claim) => this.sections.create(req.user.userId, 'contraception', fields(dto), claim),
      (id) => this.sections.getOne(req.user.userId, 'contraception', id),
    );
  }
  @Patch('me/contraception/:id') updateContraception(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: UpdateContraceptionDto) {
    return this.sections.update(req.user.userId, 'contraception', id, fields(dto));
  }
  @Post('me/allergies') @IdempotentCreate() createAllergy(@Req() req: AuthenticatedRequest, @Body() dto: CreateAllergyDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/profile/me/allergies', 'Allergy', {}, dto),
      (claim) => this.sections.create(req.user.userId, 'allergies', fields(dto), claim),
      (id) => this.sections.getOne(req.user.userId, 'allergies', id),
    );
  }
  @Patch('me/allergies/:id') updateAllergy(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: UpdateAllergyDto) {
    return this.sections.update(req.user.userId, 'allergies', id, fields(dto));
  }
  @Post('me/allergies/:id/assessment') assessAllergy(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: AllergyAssessmentDto) {
    return this.sections.recordAllergyAssessment(req.user.userId, id, dto);
  }
  @Post('me/family-history') @IdempotentCreate() createFamily(@Req() req: AuthenticatedRequest, @Body() dto: CreateFamilyHistoryDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/profile/me/family-history', 'FamilyHistoryEntry', {}, dto),
      (claim) => this.sections.create(req.user.userId, 'family-history', fields(dto), claim),
      (id) => this.sections.getOne(req.user.userId, 'family-history', id),
    );
  }
  @Patch('me/family-history/:id') updateFamily(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: UpdateFamilyHistoryDto) {
    return this.sections.update(req.user.userId, 'family-history', id, fields(dto));
  }
  @Post('me/goals') @IdempotentCreate() createGoal(@Req() req: AuthenticatedRequest, @Body() dto: CreateGoalDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/profile/me/goals', 'HealthGoal', {}, dto),
      (claim) => this.sections.create(req.user.userId, 'goals', fields(dto), claim),
      (id) => this.sections.getOne(req.user.userId, 'goals', id),
    );
  }
  @Patch('me/goals/:id') updateGoal(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: UpdateGoalDto) {
    return this.sections.update(req.user.userId, 'goals', id, fields(dto));
  }

  // ---- section assertions (§3.8)
  @Get('me/sections/:section/assertion') getAssertion(@Req() req: AuthenticatedRequest, @Param('section') section: string) {
    return this.sections.getAssertion(req.user.userId, req.user.userId, assertionSection(section));
  }
  @Put('me/sections/:section/assertion') putAssertion(@Req() req: AuthenticatedRequest, @Param('section') section: string, @Body() dto: SectionAssertionDto) {
    return this.sections.putAssertion(req.user.userId, assertionSection(section), dto.kind);
  }
  @Delete('me/sections/:section/assertion') withdrawAssertion(@Req() req: AuthenticatedRequest, @Param('section') section: string) {
    return this.sections.withdrawAssertion(req.user.userId, assertionSection(section));
  }

  // ---- list sections: generic list / read / delete (same rules for every section)
  @Get('me/:section') listMine(@Req() req: AuthenticatedRequest, @Param('section') section: string, @Query('include') include?: string) {
    if (SECTIONS[section as keyof typeof SECTIONS]?.kind !== 'list') throw new NotFoundException('Profile section not found');
    return this.sections.list(req.user.userId, req.user.userId, section, { includeRefuted: include === 'all' });
  }
  @Get('me/:section/:id') getMine(@Req() req: AuthenticatedRequest, @Param('section') section: string, @Param('id') id: string) {
    return this.sections.getOne(req.user.userId, section, id);
  }
  @Delete('me/:section/:id') deleteMine(@Req() req: AuthenticatedRequest, @Param('section') section: string, @Param('id') id: string) {
    if (SECTIONS[section as keyof typeof SECTIONS]?.kind !== 'list') throw new NotFoundException('Profile section not found');
    return this.sections.remove(req.user.userId, section, id);
  }

  // ---- shared, read-only (authorised clinician with the section's scope)
  @Get('shared/:ownerId/sections/:section/assertion') getSharedAssertion(@Req() req: AuthenticatedRequest, @Param('ownerId') ownerId: string, @Param('section') section: string) {
    return this.sections.getAssertion(req.user.userId, ownerId, assertionSection(section));
  }
  @Get('shared/:ownerId/:section') listShared(@Req() req: AuthenticatedRequest, @Param('ownerId') ownerId: string, @Param('section') section: string, @Query('include') include?: string) {
    if (SHARED_SINGLES.has(section)) return this.sections.getSingle(req.user.userId, ownerId, section);
    if (!SHARED_LISTS.has(section)) throw new NotFoundException('Profile section not found');
    return this.sections.list(req.user.userId, ownerId, section, { includeRefuted: include === 'all' });
  }
  @Get('shared/:ownerId/:section/:id') getShared(@Req() req: AuthenticatedRequest, @Param('section') section: string, @Param('id') id: string) {
    if (!SHARED_LISTS.has(section)) throw new NotFoundException('Profile section not found');
    return this.sections.getOne(req.user.userId, section, id);
  }
}
