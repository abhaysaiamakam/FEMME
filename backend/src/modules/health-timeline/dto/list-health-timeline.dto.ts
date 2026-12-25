import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  Max,
  MaxLength,
  Min,
  IsString,
  IsIn,
  Matches,
  MinLength,
} from 'class-validator';

import { TIMELINE_DOMAINS, TimelineEventType, type TimelineDomain } from '../timeline.types.js';

/** `a,b` or repeated parameters, trimmed. */
const asList = ({ value }: { value: unknown }) => {
  if (value === undefined) return undefined;
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  if (typeof value === 'string') return value.split(',').map((item) => item.trim()).filter(Boolean);
  return value;
};

export class ListHealthTimelineDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 30;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  cursor?: string;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined) return undefined;

    if (Array.isArray(value)) {
      return value
        .map((item) => String(item).trim())
        .filter(Boolean);
    }

    if (typeof value === 'string') {
      return value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
    }

    return value;
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(32)
  @ArrayUnique()
  @IsEnum(TimelineEventType, { each: true })
  types?: TimelineEventType[];

  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined) return undefined;
    if (value === true || value === 'true' || value === '1') return true;
    if (value === false || value === 'false' || value === '0') return false;
    return value;
  })
  @IsBoolean()
  includePredictions = false;

  /** Items of one of her conditions: the condition itself and everything linked to it. */
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  conditionId?: string;

  /** A symptom by vocabulary code. There is deliberately no free-text filter: addresses are often logged. */
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_]{1,63}$/)
  symptomCode?: string;

  /** "The same symptom as this record": the same term, or the same text when it has none. */
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  symptomId?: string;

  @IsOptional()
  @Transform(asList)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(16)
  @ArrayUnique()
  @IsIn(Object.keys(TIMELINE_DOMAINS), { each: true })
  domains?: TimelineDomain[];
}
