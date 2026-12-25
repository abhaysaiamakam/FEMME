import { PageQueryDto } from '../governance.dto.js';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

import { RuleKind, RuleVersionStatus } from '../../../generated/prisma/client.js';
import { ReasonDto } from '../../staff/staff.dto.js';
import { HEALTH_DOMAIN_KEYS } from '../governed-lists.js';

const KEY = /^[a-z][a-z0-9-]{0,95}$/;
const INPUT = /^[a-z][a-z0-9_.-]{0,95}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The CXI-045 fields, every one required, plus the reason every change carries. */
export class RuleContentDto extends ReasonDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(12) @ArrayUnique() @IsIn(HEALTH_DOMAIN_KEYS, { each: true }) healthDomains!: string[];
  @IsString() @MinLength(1) @MaxLength(1000) analyticalPurpose!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ArrayUnique() @Matches(INPUT, { each: true }) requiredInputs!: string[];
  @IsString() @MinLength(1) @MaxLength(5000) method!: string;
  @IsString() @MinLength(1) @MaxLength(5000) rationale!: string;
  @IsString() @MinLength(1) @MaxLength(5000) limitations!: string;
  /** Kind-specific values; opaque and size-limited until M3.4 defines per-kind schemas (plan D3). */
  @IsOptional() @IsObject() parameters?: Record<string, unknown>;
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(50) @Matches(ID, { each: true }) evidenceSourceIds?: string[];
}

export class CreateRuleDto extends RuleContentDto {
  @Matches(KEY) key!: string;
  @IsEnum(RuleKind) kind!: RuleKind;
}

export class NewRuleVersionDto extends RuleContentDto {}
export class EditRuleDraftDto extends RuleContentDto {}

export class ApproveRuleVersionDto extends ReasonDto {
  /** When this version must next be reviewed (not before today). */
  @Matches(DATE) nextReviewDueOn!: string;
}

export class RuleQueryDto extends PageQueryDto {
  @IsOptional() @IsEnum(RuleKind) kind?: RuleKind;
  @IsOptional() @IsEnum(RuleVersionStatus) status?: RuleVersionStatus;
}
