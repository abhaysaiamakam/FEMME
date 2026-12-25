import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, MaxLength, MinLength, ValidateIf, ValidateNested } from 'class-validator';

import { LifeStageSupportKind } from '../../generated/prisma/client.js';
import { RevisionRequestDto } from '../health-records/record-revision.js';
import { LIFE_STAGES, SUPPORT_KINDS } from './life-stage-catalogue.js';
import { SUGGESTION_CODES } from './life-stage-suggestions.js';

const set = (_object: unknown, value: unknown) => value !== undefined && value !== null;

/** A record she points to as support for a stage. Only its kind and ownership are checked. */
export class SupportingRecordDto {
  @IsIn(SUPPORT_KINDS) kind!: LifeStageSupportKind;
  @IsString() @MinLength(1) @MaxLength(64) id!: string;
}

/** Her confirmation of a stage. The only thing that changes it. */
export class ConfirmStageDto {
  @IsIn(LIFE_STAGES) stage!: string;
  /** YYYY-MM-DD: the day the stage began, if she wants to say. */
  @ValidateIf(set) @IsString() @MaxLength(10) day?: string | null;
  @ValidateIf(set) @ValidateNested() @Type(() => SupportingRecordDto) supportingRecord?: SupportingRecordDto | null;
}

/** A correction changes the day or the supporting record only. A different stage is a new confirmation. */
export class CorrectStageEntryDto extends RevisionRequestDto {
  /** null takes the day away. */
  @ValidateIf(set) @IsString() @MaxLength(10) day?: string | null;
  /** null takes the supporting record away. */
  @ValidateIf(set) @ValidateNested() @Type(() => SupportingRecordDto) supportingRecord?: SupportingRecordDto | null;
  /** Present only so that it can be refused with a clear message. */
  @IsOptional() stage?: unknown;
}

/** `hide` lasts for this one response: nothing is stored, and the suggestion returns on the next request. */
export class GetLifeStageDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.split(',').filter(Boolean) : value))
  @IsArray() @ArrayMaxSize(8) @IsIn(SUGGESTION_CODES, { each: true })
  hide?: string[];
}
