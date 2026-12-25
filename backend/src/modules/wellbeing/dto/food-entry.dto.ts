import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsDefined, IsEnum, IsOptional, IsString, MaxLength, MinLength, ValidateIf, ValidateNested } from 'class-validator';

import { MealType } from '../../../generated/prisma/client.js';
import { PartialDateInputDto } from '../../health-records/record-dates.js';
import { RevisionRequestDto } from '../../health-records/record-revision.js';
import { IsExactInstant } from './exact-instant.js';

/** A simple food log (D7): there is deliberately no field for calories, nutrients, weight of food or a target. */
export class CreateFoodEntryDto {
  @IsEnum(MealType)
  mealType!: MealType;

  /** What she ate, in her words. */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  description!: string;

  /** Food groups she chose, from the `food-category` vocabulary; never worked out from the description. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  categories?: string[] | null;

  // Required unless `occurredOn` is sent: a time is always stated.
  @ValidateIf((object, value) => value !== undefined || (object as { occurredOn?: unknown }).occurredOn === undefined)
  @IsExactInstant()
  occurredAt?: string;

  /** The partial-date form of `occurredAt` (ADR-046): send one of the two. A stated UNKNOWN is allowed. */
  @ValidateIf((_object, value) => value !== undefined)
  @IsDefined()
  @ValidateNested()
  @Type(() => PartialDateInputDto)
  occurredOn?: PartialDateInputDto;
}

export class UpdateFoodEntryDto extends RevisionRequestDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(MealType)
  mealType?: MealType;

  /** What she ate, in her words. */
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  description?: string;

  /** Food groups she chose, from the `food-category` vocabulary; never worked out from the description. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  categories?: string[] | null;

  @ValidateIf((_object, value) => value !== undefined)
  @IsExactInstant()
  occurredAt?: string;

  /** The partial-date form of `occurredAt`: send one of the two. A time can be changed, not removed. */
  @ValidateIf((_object, value) => value !== undefined)
  @IsDefined()
  @ValidateNested()
  @Type(() => PartialDateInputDto)
  occurredOn?: PartialDateInputDto;
}
