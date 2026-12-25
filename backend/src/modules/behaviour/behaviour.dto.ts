import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, Min, ValidateNested } from 'class-validator';

import { APP_CATEGORIES, PLATFORMS, SIGNAL_KEYS, type AppCategory, type Platform, type SignalKey } from './behaviour-signals.js';

export const MAX_DAYS_PER_REQUEST = 500;

export class SetSignalsDto {
  @IsIn(PLATFORMS) platform!: Platform;
  @IsArray() @ArrayUnique() @IsIn(SIGNAL_KEYS, { each: true }) enabled!: SignalKey[];
  @IsOptional() @IsBoolean() addStepsAutomatically?: boolean;
}

export class SignalDayDto {
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) day!: string;
  @IsIn(SIGNAL_KEYS) signal!: SignalKey;
  @IsOptional() @IsIn(APP_CATEGORIES) category?: AppCategory;
  @IsInt() @Min(0) @Max(100000) value!: number;
}

export class AddStepsDto {
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) day!: string;
  /** Her own number, if the phone's count is not right. */
  @IsOptional() @IsInt() @Min(1) @Max(100000) steps?: number;
  /** "Always add": later days are added without asking, until she turns it off. */
  @IsOptional() @IsBoolean() always?: boolean;
}

export class AddSignalDaysDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(MAX_DAYS_PER_REQUEST) @ValidateNested({ each: true }) @Type(() => SignalDayDto)
  days!: SignalDayDto[];
}
