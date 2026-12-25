import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';

import { RequireStaffPermission, StaffAuthenticated, type StaffPrincipal } from '../staff/staff-auth.guard.js';
import { CurrentStaff, IdParamPipe } from '../staff/staff-request.js';
import { ReasonDto } from '../staff/staff.dto.js';
import { ContentPublicationService } from './content-publication.service.js';
import { ContentReviewService } from './content-review.service.js';
import { ContentService } from './content.service.js';
import { paged } from './governance-paging.js';
import { GovernanceReportsService } from './governance-reports.service.js';
import { EvidenceSourcesService } from './evidence-sources.service.js';
import {
  ApproveContentDto,
  CiteRulesDto,
  CommentContentDto,
  ContentQueryDto,
  CreateContentDto,
  CreateEvidenceSourceDto,
  EditDraftDto,
  EvidenceSourceQueryDto,
  NewVersionDto,
  PageQueryDto,
  RecordGovernanceReviewDto,
  RequestContentChangesDto,
  UpdateEvidenceSourceDto,
} from './governance.dto.js';
import { HEALTH_DOMAINS, SPECIALTIES, GOVERNED_LISTS_VERSION } from './governed-lists.js';

/** M3.1 evidence source registry (GOV-021). Staff only; no patient route. */
@Controller('staff/governance/evidence-sources')
@StaffAuthenticated()
export class EvidenceSourcesController {
  constructor(private readonly sources: EvidenceSourcesService) {}

  @Get()
  @RequireStaffPermission('GOVERNANCE_CONTENT_READ')
  async list(@Query() query: EvidenceSourceQueryDto, @Res({ passthrough: true }) response: Response) {
    return paged(response, await this.sources.list(query), query.limit ?? 200);
  }

  @Get(':id')
  @RequireStaffPermission('GOVERNANCE_CONTENT_READ')
  get(@Param('id', IdParamPipe) id: string) {
    return this.sources.get(id);
  }

  @Post()
  @RequireStaffPermission('GOVERNANCE_EVIDENCE_MANAGE')
  create(@CurrentStaff() staff: StaffPrincipal, @Body() dto: CreateEvidenceSourceDto) {
    return this.sources.create(staff.staffId, dto);
  }

  @Patch(':id')
  @RequireStaffPermission('GOVERNANCE_EVIDENCE_MANAGE')
  update(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string, @Body() dto: UpdateEvidenceSourceDto) {
    return this.sources.update(staff.staffId, id, dto);
  }

  @Post(':id/retire')
  @RequireStaffPermission('GOVERNANCE_EVIDENCE_MANAGE')
  @HttpCode(HttpStatus.OK)
  retire(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string, @Body() dto: ReasonDto) {
    return this.sources.retire(staff.staffId, id, dto.reason);
  }
}

/** Governed content (M3.1 drafts; M3.2 review and publication). Nothing here serves content to a patient (stage C). */
@Controller('staff/governance/content')
@StaffAuthenticated()
export class ContentController {
  constructor(
    private readonly content: ContentService,
    private readonly review: ContentReviewService,
    private readonly publication: ContentPublicationService,
  ) {}

  /** Published versions with their flags. Before `:id`, so that it is not read as an id. */
  @Get('published')
  @RequireStaffPermission('GOVERNANCE_CONTENT_READ')
  async published(@Query() query: PageQueryDto, @Res({ passthrough: true }) response: Response) {
    const limit = query.limit ?? 200;
    return paged(response, await this.publication.published(new Date(), limit + 1, query.cursor), limit);
  }

  @Put(':id/versions/:versionId/rules')
  @RequireStaffPermission('GOVERNANCE_CONTENT_DRAFT')
  citeRules(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string, @Param('versionId', IdParamPipe) versionId: string, @Body() dto: CiteRulesDto) {
    return this.publication.citeRules(staff, id, versionId, dto.rules, dto.reason);
  }

  @Post(':id/versions/:versionId/publish')
  @RequireStaffPermission('GOVERNANCE_CONTENT_PUBLISH')
  @HttpCode(HttpStatus.OK)
  publish(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string, @Param('versionId', IdParamPipe) versionId: string, @Body() dto: ReasonDto) {
    return this.publication.publish(staff, id, versionId, dto.reason);
  }

  @Post(':id/versions/:versionId/retire')
  @RequireStaffPermission('GOVERNANCE_CONTENT_PUBLISH')
  @HttpCode(HttpStatus.OK)
  retire(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string, @Param('versionId', IdParamPipe) versionId: string, @Body() dto: ReasonDto) {
    return this.publication.retire(staff, id, versionId, dto.reason);
  }

  @Get(':id/versions/:versionId/reviews')
  @RequireStaffPermission('GOVERNANCE_CONTENT_READ')
  reviews(@Param('id', IdParamPipe) id: string, @Param('versionId', IdParamPipe) versionId: string) {
    return this.review.reviews(id, versionId);
  }

  @Post(':id/versions/:versionId/submit')
  @RequireStaffPermission('GOVERNANCE_CONTENT_DRAFT')
  @HttpCode(HttpStatus.OK)
  submit(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string, @Param('versionId', IdParamPipe) versionId: string, @Body() dto: ReasonDto) {
    return this.review.submit(staff, id, versionId, dto.reason);
  }

  @Post(':id/versions/:versionId/approve')
  @RequireStaffPermission('GOVERNANCE_CONTENT_REVIEW')
  @HttpCode(HttpStatus.OK)
  approve(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string, @Param('versionId', IdParamPipe) versionId: string, @Body() dto: ApproveContentDto) {
    return this.review.approve(staff, id, versionId, dto);
  }

  @Post(':id/versions/:versionId/request-changes')
  @RequireStaffPermission('GOVERNANCE_CONTENT_REVIEW')
  @HttpCode(HttpStatus.OK)
  requestChanges(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string, @Param('versionId', IdParamPipe) versionId: string, @Body() dto: RequestContentChangesDto) {
    return this.review.requestChanges(staff, id, versionId, dto);
  }

  @Post(':id/versions/:versionId/comments')
  @RequireStaffPermission('GOVERNANCE_CONTENT_REVIEW')
  comment(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string, @Param('versionId', IdParamPipe) versionId: string, @Body() dto: CommentContentDto) {
    return this.review.comment(staff, id, versionId, dto);
  }

  /** The governed domain and specialty keys (D4). No user data. */
  @Get('lists')
  @RequireStaffPermission('GOVERNANCE_CONTENT_READ')
  lists() {
    return {
      version: GOVERNED_LISTS_VERSION,
      healthDomains: Object.entries(HEALTH_DOMAINS).map(([key, value]) => ({ key, title: value.title })),
      specialties: Object.entries(SPECIALTIES).map(([key, value]) => ({ key, title: value.title })),
    };
  }

  @Get()
  @RequireStaffPermission('GOVERNANCE_CONTENT_READ')
  async list(@Query() query: ContentQueryDto, @Res({ passthrough: true }) response: Response) {
    return paged(response, await this.content.list(query), query.limit ?? 200);
  }

  @Get(':id')
  @RequireStaffPermission('GOVERNANCE_CONTENT_READ')
  get(@Param('id', IdParamPipe) id: string) {
    return this.content.get(id);
  }

  @Post()
  @RequireStaffPermission('GOVERNANCE_CONTENT_DRAFT')
  create(@CurrentStaff() staff: StaffPrincipal, @Body() dto: CreateContentDto) {
    return this.content.create(staff.staffId, dto);
  }

  @Post(':id/versions')
  @RequireStaffPermission('GOVERNANCE_CONTENT_DRAFT')
  newVersion(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string, @Body() dto: NewVersionDto) {
    return this.content.newVersion(staff.staffId, id, dto);
  }

  @Put(':id/versions/:versionId')
  @RequireStaffPermission('GOVERNANCE_CONTENT_DRAFT')
  editDraft(
    @CurrentStaff() staff: StaffPrincipal,
    @Param('id', IdParamPipe) id: string,
    @Param('versionId', IdParamPipe) versionId: string,
    @Body() dto: EditDraftDto,
  ) {
    return this.content.editDraft(staff.staffId, id, versionId, dto);
  }
}

/** What needs attention, and the periodic governance review (M3.2 stage D; GOV-041, GOV-042). Staff only. */
@Controller('staff/governance')
@StaffAuthenticated()
export class GovernanceReportsController {
  constructor(private readonly reports: GovernanceReportsService) {}

  @Get('reports/reviews')
  @RequireStaffPermission('GOVERNANCE_CONTENT_READ')
  report() {
    return this.reports.report();
  }

  @Get('periodic-reviews')
  @RequireStaffPermission('GOVERNANCE_CONTENT_READ')
  reviews() {
    return this.reports.reviews();
  }

  @Post('periodic-reviews')
  @RequireStaffPermission('GOVERNANCE_REVIEW_RECORD')
  record(@CurrentStaff() staff: StaffPrincipal, @Body() dto: RecordGovernanceReviewDto) {
    return this.reports.record(staff.staffId, dto);
  }
}
