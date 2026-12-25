import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

import { AiCategory, AiMemoryKind, AiRetention } from '../../generated/prisma/client.js';

export class UpdateAiSettingsDto {
  @IsOptional() @IsEnum(AiRetention) retention?: AiRetention;
  @IsOptional() @IsBoolean() memoryEnabled?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(16) @IsEnum(AiCategory, { each: true }) categories?: AiCategory[];
}

export class CreateAiMemoryDto {
  @IsEnum(AiMemoryKind) kind!: AiMemoryKind;
  @IsString() @MaxLength(1000) text!: string;
}

export class UpdateAiMemoryDto {
  @IsOptional() @IsEnum(AiMemoryKind) kind?: AiMemoryKind;
  @IsOptional() @IsString() @MaxLength(1000) text?: string;
}

export class ListAiConversationsQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
  @IsOptional() @IsString() @MaxLength(200) cursor?: string;
}
