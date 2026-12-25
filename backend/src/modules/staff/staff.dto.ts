import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

import { StaffAccessReviewOutcome, StaffRole } from '../../generated/prisma/client.js';

export class StaffLoginDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;

  @IsString()
  @Matches(/^\d{6}$/)
  code!: string;
}

export class AcceptInvitationDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  token!: string;

  @IsString()
  @MinLength(16)
  @MaxLength(128)
  password!: string;
}

export class ConfirmEnrolmentDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  enrolmentToken!: string;

  @IsString()
  @Matches(/^\d{6}$/)
  code!: string;
}

export class ReasonDto {
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason!: string;
}

export class InviteStaffDto extends ReasonDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(100)
  displayName!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(6)
  @ArrayUnique()
  @IsEnum(StaffRole, { each: true })
  roles!: StaffRole[];
}

export class RoleChangeDto extends ReasonDto {
  @IsEnum(StaffRole)
  role!: StaffRole;
}

export class SupportLookupDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

export class AccessGrantRequestDto {
  @IsString()
  @MinLength(5)
  @MaxLength(64)
  subjectUserId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ArrayUnique()
  @IsString({ each: true })
  scopes!: string[];

  @IsString()
  @MinLength(30)
  @MaxLength(2000)
  justification!: string;

  @IsInt()
  @Min(1)
  @Max(60)
  durationMinutes!: number;
}

export class AccessGrantReviewDto {
  @IsEnum(StaffAccessReviewOutcome)
  outcome!: StaffAccessReviewOutcome;

  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  notes!: string;
}

export class AccessReviewFindingDto {
  @IsString()
  @MinLength(5)
  @MaxLength(64)
  staffId!: string;

  @IsIn(['KEEP', 'CHANGE', 'REMOVE'])
  decision!: 'KEEP' | 'CHANGE' | 'REMOVE';

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class AccessReviewDto {
  @IsISO8601()
  periodStart!: string;

  @IsISO8601()
  periodEnd!: string;

  @IsArray()
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => AccessReviewFindingDto)
  findings!: AccessReviewFindingDto[];

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  notes?: string;
}
