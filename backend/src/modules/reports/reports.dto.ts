import { IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

import { PURPOSES, SECTION_KEYS } from './report-model.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class CreateReportDto {
  @IsIn(PURPOSES as unknown as string[]) purpose!: (typeof PURPOSES)[number];
  @IsOptional() @IsArray() @IsIn(SECTION_KEYS as unknown as string[], { each: true }) sections?: Array<(typeof SECTION_KEYS)[number]>;
  @IsOptional() @Matches(DAY) from?: string;
  @IsOptional() @Matches(DAY) to?: string;
  @IsOptional() @IsString() @MaxLength(8) language?: string;
  @IsOptional() @IsBoolean() includeIdentity?: boolean;
  @IsOptional() @IsBoolean() includeLoss?: boolean;
  @IsOptional() @IsString() @MaxLength(2000) reason?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) @MaxLength(300, { each: true }) questions?: string[];
  @IsOptional() @Matches(DAY) appointmentDate?: string;
}

export class UpdateReportDto {
  @IsInt() @Min(1) @Max(1_000_000) expectedVersion!: number;
  @IsOptional() @IsArray() @IsIn(SECTION_KEYS as unknown as string[], { each: true }) sections?: Array<(typeof SECTION_KEYS)[number]>;
  @IsOptional() from?: string | null;
  @IsOptional() to?: string | null;
  @IsOptional() @IsString() @MaxLength(8) language?: string;
  @IsOptional() @IsBoolean() includeIdentity?: boolean;
  @IsOptional() @IsBoolean() includeLoss?: boolean;
  @IsOptional() reason?: string | null;
  @IsOptional() @IsArray() @IsString({ each: true }) @MaxLength(300, { each: true }) questions?: string[];
  @IsOptional() appointmentDate?: string | null;
  @IsOptional() @IsArray() @IsString({ each: true }) @MaxLength(160, { each: true }) remove?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) @MaxLength(160, { each: true }) restore?: string[];
}

export class ApproveReportDto {
  @IsString() @Matches(/^[0-9a-f]{64}$/) modelHash!: string;
  @IsOptional() @IsInt() @Min(1) @Max(1_000_000) expectedVersion?: number;
}
