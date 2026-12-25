import { Controller, Get, Header, Param, Query, UseGuards } from '@nestjs/common';
import { ApiNotFoundResponse } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Matches, Max, Min } from 'class-validator';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { ContentServingGuard } from './content-serving.guard.js';
import { ContentServingService } from './content-serving.service.js';
import { HEALTH_DOMAIN_KEYS } from './governed-lists.js';

const LANGUAGE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;
const KEY = /^[a-z][a-z0-9-]{0,95}$/;

export class ContentLanguageDto {
  /** Required: no language is assumed or substituted (D11). */
  @Matches(LANGUAGE) language!: string;
}

export class ContentListDto extends ContentLanguageDto {
  @IsOptional() @IsIn(HEALTH_DOMAIN_KEYS) healthDomain?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
  @IsOptional() @Matches(KEY) cursor?: string;
}

/** Published content for signed-in readers (M3.2 stage C). Off unless switched on. */
@Controller('content')
@UseGuards(JwtAuthGuard, ContentServingGuard)
@ApiNotFoundResponse({ description: 'Patient content is switched off, or there is nothing to serve.' })
export class ContentServingController {
  constructor(private readonly serving: ContentServingService) {}

  @Get()
  // a withdrawn item must not live on in a cache
  @Header('Cache-Control', 'private, no-store')
  list(@Query() query: ContentListDto) {
    return this.serving.list(query);
  }

  @Get(':key')
  @Header('Cache-Control', 'private, no-store')
  get(@Param('key') key: string, @Query() query: ContentLanguageDto) {
    return this.serving.get(KEY.test(key) ? key : '', query.language);
  }
}
