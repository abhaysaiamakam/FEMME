import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';

import { RequireStaffPermission, StaffAuthenticated, type StaffPrincipal } from '../../staff/staff-auth.guard.js';
import { CurrentStaff, IdParamPipe } from '../../staff/staff-request.js';
import { ReasonDto } from '../../staff/staff.dto.js';
import { RuleAdminService } from './rule-admin.service.js';
import { ApproveRuleVersionDto, CreateRuleDto, EditRuleDraftDto, NewRuleVersionDto, RuleQueryDto } from './rules.dto.js';
import { paged } from '../governance-paging.js';

/**
 * Rule and relationship registry (M3.3, GOV-030, CXI-040). Staff only.
 * Drafting needs the draft permission; the review actions need the review
 * permission and, checked in the service, the clinical reviewer role.
 * No patient route, no service-account route, no route that reads a rule's
 * definition for consumers (that is the internal `RuleRegistryService`).
 */
@Controller('staff/governance/rules')
@StaffAuthenticated()
export class RulesController {
  constructor(private readonly rules: RuleAdminService) {}

  @Get()
  @RequireStaffPermission('GOVERNANCE_RULE_READ')
  async list(@Query() query: RuleQueryDto, @Res({ passthrough: true }) response: Response) {
    return paged(response, await this.rules.list(query), query.limit ?? 200);
  }

  @Get(':id')
  @RequireStaffPermission('GOVERNANCE_RULE_READ')
  get(@Param('id', IdParamPipe) id: string) {
    return this.rules.get(id);
  }

  @Post()
  @RequireStaffPermission('GOVERNANCE_RULE_DRAFT')
  create(@CurrentStaff() staff: StaffPrincipal, @Body() dto: CreateRuleDto) {
    return this.rules.create(staff, dto);
  }

  @Post(':id/versions')
  @RequireStaffPermission('GOVERNANCE_RULE_DRAFT')
  newVersion(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string, @Body() dto: NewRuleVersionDto) {
    return this.rules.newVersion(staff, id, dto);
  }

  @Put(':id/versions/:versionId')
  @RequireStaffPermission('GOVERNANCE_RULE_DRAFT')
  editDraft(
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id', IdParamPipe) id: string,
    @Param('versionId', IdParamPipe) versionId: string,
    @Body() dto: EditRuleDraftDto,
  ) {
    return this.rules.editDraft(staff, id, versionId, dto);
  }

  @Post(':id/versions/:versionId/submit')
  @RequireStaffPermission('GOVERNANCE_RULE_DRAFT')
  @HttpCode(HttpStatus.OK)
  submit(
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id', IdParamPipe) id: string,
    @Param('versionId', IdParamPipe) versionId: string,
    @Body() dto: ReasonDto,
  ) {
    return this.rules.submit(staff, id, versionId, dto.reason);
  }

  @Post(':id/versions/:versionId/approve')
  @RequireStaffPermission('GOVERNANCE_RULE_REVIEW')
  @HttpCode(HttpStatus.OK)
  approve(
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id', IdParamPipe) id: string,
    @Param('versionId', IdParamPipe) versionId: string,
    @Body() dto: ApproveRuleVersionDto,
  ) {
    return this.rules.approve(staff, id, versionId, dto);
  }

  @Post(':id/versions/:versionId/request-changes')
  @RequireStaffPermission('GOVERNANCE_RULE_REVIEW')
  @HttpCode(HttpStatus.OK)
  requestChanges(
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id', IdParamPipe) id: string,
    @Param('versionId', IdParamPipe) versionId: string,
    @Body() dto: ReasonDto,
  ) {
    return this.rules.requestChanges(staff, id, versionId, dto.reason);
  }

  @Post(':id/versions/:versionId/retire')
  @RequireStaffPermission('GOVERNANCE_RULE_REVIEW')
  @HttpCode(HttpStatus.OK)
  retire(
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id', IdParamPipe) id: string,
    @Param('versionId', IdParamPipe) versionId: string,
    @Body() dto: ReasonDto,
  ) {
    return this.rules.retire(staff, id, versionId, dto.reason);
  }

  @Get(':id/versions/:versionId/affected')
  @RequireStaffPermission('GOVERNANCE_RULE_READ')
  affected(@Param('id', IdParamPipe) id: string, @Param('versionId', IdParamPipe) versionId: string) {
    return this.rules.affected(id, versionId);
  }
}
