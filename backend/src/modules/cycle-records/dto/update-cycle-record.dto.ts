import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';

import { BleedingIntensity } from '../../../generated/prisma/client.js';
import { RevisionRequestDto } from '../../health-records/record-revision.js';

const CALENDAR_DATE_REGEX = /^(?!0000)\d{4}-\d{2}-\d{2}$/;

export class UpdateCycleRecordDto extends RevisionRequestDto {
  @ValidateIf((_object, value) => value !== undefined)
  @Matches(CALENDAR_DATE_REGEX)
  @IsDateString({ strict: true })
  periodStart?: string;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Matches(CALENDAR_DATE_REGEX)
  @IsDateString({ strict: true })
  periodEnd?: string | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsEnum(BleedingIntensity)
  bleedingIntensity?: BleedingIntensity | null;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(2000)
  cycleNotes?: string | null;
}
