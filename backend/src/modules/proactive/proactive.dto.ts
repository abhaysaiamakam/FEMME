import { IsArray, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

import { DISMISS_REASONS } from './proactive-store.js';

export class ExpectedVersionDto {
  @IsOptional() @IsInt() @Min(1) @Max(1_000_000) expectedVersion?: number;
}

export class DismissDto extends ExpectedVersionDto {
  @IsOptional() @IsString() @IsIn(DISMISS_REASONS as unknown as string[]) reason?: string;
}

export class SettingsDto {
  @IsOptional() @IsIn(['OFF', 'QUIET', 'BALANCED', 'FULL']) preset?: 'OFF' | 'QUIET' | 'BALANCED' | 'FULL';
  @IsOptional() @IsIn(['ON', 'OFF']) master?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) @MaxLength(40, { each: true }) kinds?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) @MaxLength(40, { each: true }) notify?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) @MaxLength(40, { each: true }) sensitiveNotify?: string[];
  @IsOptional() @IsIn(['EACH', 'DAILY', 'WEEKLY']) digest?: string;
  @IsOptional() @IsIn(['ON', 'OFF']) discreet?: string;
  @IsOptional() @IsIn(['MORNING', 'AFTERNOON', 'EVENING']) window?: string;
}
