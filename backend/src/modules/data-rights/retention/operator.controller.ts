import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

import { RequireStaffPermission, StaffAuthenticated, type StaffPrincipal } from '../../staff/staff-auth.guard.js';
import { CurrentStaff, IdParamPipe } from '../../staff/staff-request.js';
import { DataRightsOperatorService } from './operator.service.js';

class HoldReasonDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason!: string;
}

export class PlaceHoldDto extends HoldReasonDto {
  @IsString()
  @MaxLength(64)
  @Matches(/^[A-Za-z0-9_-]+$/)
  userId!: string;
}

export class ReleaseHoldDto extends HoldReasonDto {}

@Controller('staff/data-rights')
@StaffAuthenticated()
export class DataRightsOperatorController {
  constructor(private readonly operator: DataRightsOperatorService) {}

  @Get('exports')
  @RequireStaffPermission('DATA_RIGHTS_MONITOR')
  exports(@CurrentStaff() staff: StaffPrincipal) {
    return this.operator.exports(staff.staffId);
  }

  @Get('deletions')
  @RequireStaffPermission('DATA_RIGHTS_MONITOR')
  deletions(@CurrentStaff() staff: StaffPrincipal) {
    return this.operator.deletions(staff.staffId);
  }

  @Get('retention')
  @RequireStaffPermission('DATA_RIGHTS_MONITOR')
  retention(@CurrentStaff() staff: StaffPrincipal) {
    return this.operator.retention(staff.staffId);
  }

  @Get('holds')
  @RequireStaffPermission('DATA_RIGHTS_HOLD')
  holds(@CurrentStaff() staff: StaffPrincipal) {
    return this.operator.holds(staff.staffId);
  }

  @Post('holds')
  @RequireStaffPermission('DATA_RIGHTS_HOLD')
  place(@CurrentStaff() staff: StaffPrincipal, @Body() dto: PlaceHoldDto) {
    return this.operator.place(staff.staffId, dto.userId, dto.reason);
  }

  @Delete('holds/:id')
  @RequireStaffPermission('DATA_RIGHTS_HOLD')
  @HttpCode(HttpStatus.OK)
  release(@CurrentStaff() staff: StaffPrincipal, @Param('id', IdParamPipe) id: string, @Body() dto: ReleaseHoldDto) {
    return this.operator.release(staff.staffId, id, dto.reason);
  }
}
