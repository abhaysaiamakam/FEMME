import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDefined, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';

import { MAX_EVENTS_PER_REQUEST } from '../experience/preference-registry.js';

export class AdaptationFeedbackDto {
  @IsIn(['HELPFUL', 'NOT_HELPFUL']) verdict!: 'HELPFUL' | 'NOT_HELPFUL';
}

export class SetPreferenceDto {
  @IsDefined() value!: unknown;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000) expectedVersion?: number;
}

export class EngagementEventDto {
  @IsIn(['FEATURE_OPENED', 'QUICK_ACTION_USED', 'INPUT_METHOD_USED', 'REMINDER_ACTED', 'DASHBOARD_REARRANGED']) kind!: string;
  @IsString() @MaxLength(48) key!: string;
}

export class RecordEngagementDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(MAX_EVENTS_PER_REQUEST) @ValidateNested({ each: true }) @Type(() => EngagementEventDto) events!: EngagementEventDto[];
}

export class ResetDto {
  @IsIn(['INFERRED', 'MINE', 'ALL']) level!: 'INFERRED' | 'MINE' | 'ALL';
}
