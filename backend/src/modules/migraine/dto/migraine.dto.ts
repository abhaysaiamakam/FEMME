import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsEnum, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min,
  ValidateIf, ValidateNested, IsDefined, IsObject,
} from 'class-validator';

import { MigraineMedicineResponse } from '../../../generated/prisma/client.js';
import { RevisionRequestDto } from '../../health-records/record-revision.js';
import { CreateSymptomEntryDto } from '../../symptom-entries/dto/create-symptom-entry.dto.js';
import { HEAD_AREAS, MIGRAINE_TRIGGERS, WEATHER_WORDS } from '../migraine-lists.js';

const codes = (list: { terms: ReadonlyArray<{ code: string }> }) => list.terms.map((term) => term.code);
/** A field may be left out (not changed) but a list may not be null: send [] to empty it. */
const given = (_object: unknown, value: unknown) => value !== undefined;
const trimmed = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || null : value);

/** What came with an episode. Every part is optional; yes, no or (null) not said. */
export class EpisodeDetailsDto {
  @IsOptional()
  @IsBoolean()
  nausea?: boolean | null;

  @IsOptional()
  @IsBoolean()
  lightSensitivity?: boolean | null;

  @IsOptional()
  @IsBoolean()
  soundSensitivity?: boolean | null;

  @ValidateIf(given)
  @IsArray()
  @ArrayMaxSize(12)
  @ArrayUnique()
  @IsIn(codes(HEAD_AREAS), { each: true })
  headAreas?: string[];

  /** What she thinks may have played a part. Never a cause. */
  @ValidateIf(given)
  @IsArray()
  @ArrayMaxSize(12)
  @ArrayUnique()
  @IsIn(codes(MIGRAINE_TRIGGERS), { each: true })
  triggers?: string[];

  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(500)
  triggerNote?: string | null;

  @ValidateIf(given)
  @IsArray()
  @ArrayMaxSize(12)
  @ArrayUnique()
  @IsIn(codes(WEATHER_WORDS), { each: true })
  weather?: string[];

  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(500)
  weatherNote?: string | null;
}

/** A headache she is logging as a migraine episode: the headache's own fields, and `details`. */
export class LogEpisodeDto extends CreateSymptomEntryDto {
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => EpisodeDetailsDto)
  details?: EpisodeDetailsDto;
}

export class MarkEpisodeDto {
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => EpisodeDetailsDto)
  details?: EpisodeDetailsDto;
}

export class UpdateEpisodeDto extends RevisionRequestDto {
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => EpisodeDetailsDto)
  details!: EpisodeDetailsDto;
}

export class LinkMedicineDto {
  @IsString()
  @MaxLength(64)
  doseLogId!: string;

  @IsOptional()
  @IsEnum(MigraineMedicineResponse)
  response?: MigraineMedicineResponse | null;
}

export class UpdateMedicineDto extends RevisionRequestDto {
  @ValidateIf((_object, value) => value !== null)
  @IsEnum(MigraineMedicineResponse)
  response!: MigraineMedicineResponse | null;
}

export class ListEpisodesDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  /** The id of the last episode of the previous page. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  after?: string;
}
