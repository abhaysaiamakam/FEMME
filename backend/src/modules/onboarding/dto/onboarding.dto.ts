import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEnum, IsIn, IsInt, IsString, Matches, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

import { ConditionStatus } from '../../../generated/prisma/client.js';

/** One journey and how she chose it (D1). */
export class JourneyChoiceDto {
  @IsString()
  @Matches(/^[a-z][a-z0-9-]{0,47}$/)
  key!: string;

  @IsIn(['INTERESTED', 'ENABLED'])
  state!: 'INTERESTED' | 'ENABLED';
}

/** The full list of her journeys; replaces the previous list. */
export class UpdateJourneysDto {
  @IsArray()
  @ArrayMaxSize(16)
  @ValidateNested({ each: true })
  @Type(() => JourneyChoiceDto)
  journeys!: JourneyChoiceDto[];

  /** The `version` she last read (0 before onboarding starts). */
  @IsInt()
  @Min(0)
  expectedVersion!: number;
}

/** Her choice for one module (IDN-094, experience-only). */
export class ModuleChoiceDto {
  @IsBoolean()
  enabled!: boolean;
}

/**
 * The records-only journey's condition step (D7, D12): a condition with the
 * status she chooses. Same limits as `CreateMedicalConditionDto`; status is
 * required here, so no status is ever assumed.
 */
export class ConditionStepDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name!: string;

  @IsEnum(ConditionStatus)
  status!: ConditionStatus;
}
