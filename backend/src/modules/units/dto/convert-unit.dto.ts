import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

/** A pure conversion: no health data is read or written. */
export class ConvertUnitDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  value!: string;

  /** A UCUM code from the registry or one of its safe spellings. */
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  from!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(64)
  to!: string;

  /** Decimal places of the result; the target unit's own display precision when omitted. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10)
  places?: number;
}
