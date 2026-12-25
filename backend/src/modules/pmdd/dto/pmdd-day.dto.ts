import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';

import { DailyLevel } from '../../../generated/prisma/client.js';
import { RevisionRequestDto } from '../../health-records/record-revision.js';
import { NOT_SAID } from '../pmdd-day-view.js';

const LEVELS = [...Object.values(DailyLevel), NOT_SAID];
const given = (_object: unknown, value: unknown) => value !== undefined;

/** One day in plain words. There is no field for self-harm, no free text and no score (D2, D5). */
export class CreatePmddDayDto {
  /** YYYY-MM-DD */
  @IsString() @MaxLength(10) day!: string;
  @ValidateIf(given) @IsIn(LEVELS) irritability?: string;
  @ValidateIf(given) @IsIn(LEVELS) anxiety?: string;
  @ValidateIf(given) @IsIn(LEVELS) lowMood?: string;
  @ValidateIf(given) @IsIn(LEVELS) dayAffected?: string;
  @ValidateIf(given) @IsIn(LEVELS) lifeAffected?: string;
}

export class UpdatePmddDayDto extends RevisionRequestDto {
  @ValidateIf(given) @IsString() @MaxLength(10) day?: string;
  @ValidateIf(given) @IsIn(LEVELS) irritability?: string;
  @ValidateIf(given) @IsIn(LEVELS) anxiety?: string;
  @ValidateIf(given) @IsIn(LEVELS) lowMood?: string;
  @ValidateIf(given) @IsIn(LEVELS) dayAffected?: string;
  @ValidateIf(given) @IsIn(LEVELS) lifeAffected?: string;
}

export class ListPmddDaysDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  /** The day of the last entry of the previous page. */
  @IsOptional() @IsString() @MaxLength(10) before?: string;
}
