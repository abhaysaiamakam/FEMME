import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

import { MODULE_SECTIONS, type ModuleSection } from '../condition-definitions.js';

export class ModuleRangeDto {
  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}

export class ModulePageDto extends ModuleRangeDto {
  /** Without a section the answer is the summary. */
  @IsOptional()
  @IsIn(MODULE_SECTIONS)
  section?: ModuleSection;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  undated?: boolean;
}
