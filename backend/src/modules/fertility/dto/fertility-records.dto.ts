import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';

import { PregnancyTestResult, TryingEnding } from '../../../generated/prisma/client.js';
import { RevisionRequestDto } from '../../health-records/record-revision.js';

const given = (_object: unknown, value: unknown) => value !== undefined;
const set = (_object: unknown, value: unknown) => value !== undefined && value !== null;

export class CreateTryingPeriodDto {
  /** YYYY-MM-DD */
  @IsString() @MaxLength(10) startedOn!: string;
  @ValidateIf(set) @IsString() @MaxLength(10) endedOn?: string | null;
  @ValidateIf(set) @IsIn(Object.values(TryingEnding)) ending?: TryingEnding | null;
}

export class UpdateTryingPeriodDto extends RevisionRequestDto {
  @ValidateIf(given) @IsString() @MaxLength(10) startedOn?: string;
  /** null takes the end away again. */
  @ValidateIf(set) @IsString() @MaxLength(10) endedOn?: string | null;
  @ValidateIf(set) @IsIn(Object.values(TryingEnding)) ending?: TryingEnding | null;
}

export class CreatePregnancyTestDto {
  @IsString() @MaxLength(10) day!: string;
  @IsIn(Object.values(PregnancyTestResult)) result!: PregnancyTestResult;
}

export class UpdatePregnancyTestDto extends RevisionRequestDto {
  @ValidateIf(given) @IsString() @MaxLength(10) day?: string;
  @ValidateIf(given) @IsIn(Object.values(PregnancyTestResult)) result?: PregnancyTestResult;
}

/** A date and nothing else (D6). */
export class CreateAttemptDayDto {
  @IsString() @MaxLength(10) day!: string;
}

export class AttemptLogSettingDto {
  @IsBoolean() enabled!: boolean;
}

export class LinkFertilityDocumentDto {
  @IsBoolean() aboutPartner!: boolean;
}

export class ListFertilityRecordsDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  /** The day of the last entry of the previous page. */
  @IsOptional() @IsString() @MaxLength(10) before?: string;
}
