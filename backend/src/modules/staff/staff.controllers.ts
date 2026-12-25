import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Ip,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsISO8601, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

import { AuditAction, StaffAccessGrantStatus } from '../../generated/prisma/client.js';
import { RateLimitPolicy } from '../../security/rate-limit.policies.js';
import { ConsentPolicyAdministrationService } from '../consent/consent-policy-administration.service.js';
import type { PolicyAdminContext } from '../consent/consent-policy-governance.js';
import { AccessReviewService } from './access-review.service.js';
import { AccountSupportService } from './account-support.service.js';
import { AuditSearchService } from './audit-search.service.js';
import { StaffAccessGrantService } from './staff-access-grant.service.js';
import { StaffAdminService } from './staff-admin.service.js';
import { RequireStaffPermission, StaffAuthGuard, StaffAuthenticated, type StaffPrincipal } from './staff-auth.guard.js';
import { StaffAuthService } from './staff-auth.service.js';
import { CurrentStaff, IdParamPipe } from './staff-request.js';
import {
  AcceptInvitationDto,
  AccessGrantRequestDto,
  AccessGrantReviewDto,
  AccessReviewDto,
  ConfirmEnrolmentDto,
  InviteStaffDto,
  ReasonDto,
  RoleChangeDto,
  StaffLoginDto,
  SupportLookupDto,
} from './staff.dto.js';

// ------------------------------------------------------------------
// Staff authentication (ADR-036)
// ------------------------------------------------------------------

@Controller('staff/auth')
export class StaffAuthController {
  constructor(private readonly auth: StaffAuthService) {}

  @Post('invitations/accept')
  @RateLimitPolicy('staffInvitation')
  @HttpCode(HttpStatus.OK)
  accept(@Body() dto: AcceptInvitationDto) {
    return this.auth.acceptInvitation(dto.token, dto.password);
  }

  @Post('invitations/confirm')
  @RateLimitPolicy('staffInvitation')
  @HttpCode(HttpStatus.OK)
  confirm(@Body() dto: ConfirmEnrolmentDto) {
    return this.auth.confirmEnrolment(dto.enrolmentToken, dto.code);
  }

  /** Password and TOTP in one step: no staff session exists without MFA. */
  @Post('login')
  @RateLimitPolicy('staffLogin')
  @HttpCode(HttpStatus.OK)
  login(
    @Body() dto: StaffLoginDto,
    @Headers('user-agent') userAgent: string | undefined,
    @Ip() ipAddress: string,
  ) {
    return this.auth.login(dto.email, dto.password, dto.code, { userAgent, ipAddress });
  }

  /** Any authenticated staff session; no permission needed to end it. */
  @Post('logout')
  @UseGuards(StaffAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@CurrentStaff() staff: StaffPrincipal): Promise<void> {
    await this.auth.logout(staff.staffId, staff.sessionId);
  }

  @Get('me')
  @UseGuards(StaffAuthGuard)
  me(@CurrentStaff() staff: StaffPrincipal) {
    return {
      staffId: staff.staffId,
      email: staff.email,
      roles: staff.roles,
      permissions: [...staff.permissions].sort(),
    };
  }
}

// ------------------------------------------------------------------
// Staff administration (ADR-037)
// ------------------------------------------------------------------

@Controller('staff/admin/staff')
@StaffAuthenticated()
export class StaffAdminController {
  constructor(private readonly admin: StaffAdminService) {}

  @Get()
  @RequireStaffPermission('STAFF_MANAGE')
  list() {
    return this.admin.list();
  }

  @Post()
  @RequireStaffPermission('STAFF_MANAGE')
  invite(@CurrentStaff() staff: StaffPrincipal, @Body() dto: InviteStaffDto) {
    return this.admin.invite(staff.staffId, dto);
  }

  @Post(':id/roles')
  @RequireStaffPermission('STAFF_MANAGE')
  grantRole(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string, @Body() dto: RoleChangeDto) {
    return this.admin.grantRole(staff.staffId, id, dto.role, dto.reason);
  }

  @Post(':id/roles/revoke')
  @RequireStaffPermission('STAFF_MANAGE')
  @HttpCode(HttpStatus.OK)
  revokeRole(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string, @Body() dto: RoleChangeDto) {
    return this.admin.revokeRole(staff.staffId, id, dto.role, dto.reason);
  }

  @Post(':id/disable')
  @RequireStaffPermission('STAFF_MANAGE')
  @HttpCode(HttpStatus.OK)
  disable(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string, @Body() dto: ReasonDto) {
    return this.admin.disable(staff.staffId, id, dto.reason);
  }

  @Post(':id/reinvite')
  @RequireStaffPermission('STAFF_MANAGE')
  @HttpCode(HttpStatus.OK)
  reinvite(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string, @Body() dto: ReasonDto) {
    return this.admin.reinvite(staff.staffId, id, dto.reason);
  }
}

// ------------------------------------------------------------------
// Support account administration (GOV-002) — no health data
// ------------------------------------------------------------------

@Controller('staff/support/accounts')
@StaffAuthenticated()
export class AccountSupportController {
  constructor(private readonly support: AccountSupportService) {}

  @Get()
  @RequireStaffPermission('ACCOUNT_SUPPORT_READ')
  lookup(@CurrentStaff() staff: StaffPrincipal, @Query() query: SupportLookupDto) {
    return this.support.lookup(staff.staffId, query.email);
  }

  @Post(':id/suspend')
  @RequireStaffPermission('ACCOUNT_SUPPORT_ACT')
  @HttpCode(HttpStatus.OK)
  suspend(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string, @Body() dto: ReasonDto) {
    return this.support.suspend(staff.staffId, id, dto.reason);
  }

  @Post(':id/reactivate')
  @RequireStaffPermission('ACCOUNT_SUPPORT_ACT')
  @HttpCode(HttpStatus.OK)
  reactivate(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string, @Body() dto: ReasonDto) {
    return this.support.reactivate(staff.staffId, id, dto.reason);
  }

  @Post(':id/lockdown')
  @RequireStaffPermission('ACCOUNT_SUPPORT_ACT')
  @HttpCode(HttpStatus.OK)
  lockdown(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string, @Body() dto: ReasonDto) {
    return this.support.lockdown(staff.staffId, id, dto.reason);
  }

  @Post(':id/revoke-sessions')
  @RequireStaffPermission('ACCOUNT_SUPPORT_ACT')
  @HttpCode(HttpStatus.OK)
  revokeSessions(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string, @Body() dto: ReasonDto) {
    return this.support.revokeSessions(staff.staffId, id, dto.reason);
  }
}

// ------------------------------------------------------------------
// Audit review (GOV-014, ADR-039)
// ------------------------------------------------------------------

export class AuditSearchQueryDto {
  @IsISO8601()
  from!: string;

  @IsISO8601()
  to!: string;

  @IsOptional() @IsString() @MaxLength(64) actorId?: string;
  @IsOptional() @IsString() @MaxLength(64) staffActorId?: string;
  @IsOptional() @IsString() @MaxLength(100) resourceType?: string;
  @IsOptional() @IsString() @MaxLength(128) resourceId?: string;
  @IsOptional() @IsEnum(AuditAction) action?: AuditAction;
  @IsOptional() @IsString() @MaxLength(256) cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

@Controller('staff/audit-events')
@StaffAuthenticated()
export class AuditSearchController {
  constructor(private readonly audit: AuditSearchService) {}

  @Get()
  @RequireStaffPermission('AUDIT_SEARCH')
  search(@CurrentStaff() staff: StaffPrincipal, @Query() query: AuditSearchQueryDto) {
    return this.audit.search(staff, {
      from: new Date(query.from),
      to: new Date(query.to),
      actorId: query.actorId,
      staffActorId: query.staffActorId,
      resourceType: query.resourceType,
      resourceId: query.resourceId,
      action: query.action,
      cursor: query.cursor,
      limit: query.limit,
    });
  }
}

// ------------------------------------------------------------------
// Break-glass grants (GOV-019, ADR-038) — no record-read routes
// ------------------------------------------------------------------

export class GrantListQueryDto {
  @IsOptional()
  @IsEnum(StaffAccessGrantStatus)
  status?: StaffAccessGrantStatus;
}

@Controller('staff/access-grants')
@StaffAuthenticated()
export class StaffAccessGrantController {
  constructor(private readonly grants: StaffAccessGrantService) {}

  @Get()
  @RequireStaffPermission('BREAK_GLASS_REQUEST', 'BREAK_GLASS_EMERGENCY', 'BREAK_GLASS_APPROVE', 'BREAK_GLASS_REVIEW', 'BREAK_GLASS_REVOKE')
  list(@CurrentStaff() staff: StaffPrincipal, @Query() query: GrantListQueryDto) {
    return this.grants.list(staff, query);
  }

  @Post()
  @RequireStaffPermission('BREAK_GLASS_REQUEST')
  request(@CurrentStaff() staff: StaffPrincipal, @Body() dto: AccessGrantRequestDto) {
    return this.grants.request(staff, dto);
  }

  @Post('emergency')
  @RequireStaffPermission('BREAK_GLASS_EMERGENCY')
  emergency(@CurrentStaff() staff: StaffPrincipal, @Body() dto: AccessGrantRequestDto) {
    return this.grants.startEmergency(staff, dto);
  }

  @Get('reviews/queue')
  @RequireStaffPermission('BREAK_GLASS_REVIEW')
  reviewQueue() {
    return this.grants.reviewQueue();
  }

  @Post(':id/approve')
  @RequireStaffPermission('BREAK_GLASS_APPROVE')
  @HttpCode(HttpStatus.OK)
  approve(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string) {
    return this.grants.approve(staff, id);
  }

  @Post(':id/reject')
  @RequireStaffPermission('BREAK_GLASS_APPROVE')
  @HttpCode(HttpStatus.OK)
  reject(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string, @Body() dto: ReasonDto) {
    return this.grants.reject(staff, id, dto.reason);
  }

  /** Requesters end their own grants; security staff end any. */
  @Post(':id/revoke')
  @RequireStaffPermission('BREAK_GLASS_REQUEST', 'BREAK_GLASS_EMERGENCY', 'BREAK_GLASS_REVOKE')
  @HttpCode(HttpStatus.OK)
  revoke(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string, @Body() dto: ReasonDto) {
    return this.grants.revoke(staff, id, dto.reason);
  }

  @Post(':id/review')
  @RequireStaffPermission('BREAK_GLASS_REVIEW')
  @HttpCode(HttpStatus.OK)
  review(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string, @Body() dto: AccessGrantReviewDto) {
    return this.grants.review(staff, id, dto.outcome, dto.notes);
  }
}

// ------------------------------------------------------------------
// Periodic access review evidence (SEC-042 mechanism)
// ------------------------------------------------------------------

export class AccessReviewPeriodDto {
  @IsISO8601()
  periodStart!: string;

  @IsISO8601()
  periodEnd!: string;
}

@Controller('staff/access-reviews')
@StaffAuthenticated()
export class AccessReviewController {
  constructor(private readonly reviews: AccessReviewService) {}

  @Get('status')
  @RequireStaffPermission('ACCESS_REVIEW_RECORD')
  status() {
    return this.reviews.status();
  }

  @Get('snapshot')
  @RequireStaffPermission('ACCESS_REVIEW_RECORD')
  snapshot(@Query() query: AccessReviewPeriodDto) {
    return this.reviews.snapshot(new Date(query.periodStart), new Date(query.periodEnd));
  }

  @Post()
  @RequireStaffPermission('ACCESS_REVIEW_RECORD')
  record(@CurrentStaff() staff: StaffPrincipal, @Body() dto: AccessReviewDto) {
    return this.reviews.record(staff, {
      periodStart: new Date(dto.periodStart),
      periodEnd: new Date(dto.periodEnd),
      findings: dto.findings,
      notes: dto.notes,
    });
  }
}

// ------------------------------------------------------------------
// Consent-policy administration (ADR-040)
// ------------------------------------------------------------------

export class ImportReviewedPolicyDto extends ReasonDto {
  @IsString() @MinLength(3) @MaxLength(100) purposeKey!: string;
  @IsString() @MinLength(1) @MaxLength(30) version!: string;
  @IsString() @MinLength(1) @MaxLength(150) title!: string;
  @IsString() @MinLength(1) @MaxLength(500) summary!: string;
  @IsString() @MinLength(1) @MaxLength(100_000) policyText!: string;
  @IsString() @MinLength(3) @MaxLength(100) approvedBy!: string;
  @IsString() @MinLength(3) @MaxLength(200) reviewReference!: string;
}

@Controller('staff/consent-policies')
@StaffAuthenticated()
export class StaffConsentPolicyController {
  constructor(
    private readonly administration: ConsentPolicyAdministrationService,
    private readonly config: ConfigService,
  ) {}

  @Get()
  @RequireStaffPermission('CONSENT_POLICY_ADMIN')
  list() {
    return this.administration.listPolicies();
  }

  @Post('import-reviewed')
  @RequireStaffPermission('CONSENT_POLICY_ADMIN')
  importReviewed(@CurrentStaff() staff: StaffPrincipal, @Body() dto: ImportReviewedPolicyDto) {
    return this.administration.importReviewed(dto, this.context(staff, dto.reason));
  }

  @Post(':id/activate')
  @RequireStaffPermission('CONSENT_POLICY_ADMIN')
  @HttpCode(HttpStatus.OK)
  activate(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string, @Body() dto: ReasonDto) {
    return this.administration.activate(id, this.context(staff, dto.reason));
  }

  @Post(':id/retire')
  @RequireStaffPermission('CONSENT_POLICY_ADMIN')
  @HttpCode(HttpStatus.OK)
  retire(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string, @Body() dto: ReasonDto) {
    return this.administration.retire(id, this.context(staff, dto.reason));
  }

  private context(staff: StaffPrincipal, reason: string): PolicyAdminContext {
    return {
      channel: 'staff-api',
      staffId: staff.staffId,
      operator: `staff:${staff.staffId}`,
      osUser: 'n/a',
      host: 'n/a',
      reason,
      environment: this.config.get<string>('NODE_ENV') ?? 'unset',
    };
  }
}
