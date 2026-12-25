import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { IsOptional, Matches } from 'class-validator';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { DEFAULT_REGION, HelpResourcesService } from './help-resources.service.js';

export class SafetyHelpDto {
  /** Required: no language is assumed or substituted. */
  @Matches(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/) language!: string;
  @IsOptional() @Matches(/^[a-z]{2}$/) region?: string;
}

/**
 * Where to get help (M3.4 D8, SAF-013; M10.8). Always answers, for anyone signed in, and reads nothing she wrote. A number
 * is offered only from approved content whose check is current; an expired or withdrawn one is named without contact
 * details.
 */
@Controller('health/safety')
@UseGuards(JwtAuthGuard)
export class SafetyController {
  constructor(private readonly resources: HelpResourcesService) {}

  @Get('help')
  @Header('Cache-Control', 'private, no-store')
  help(@Query() query: SafetyHelpDto) {
    return this.resources.answer(query.region ?? DEFAULT_REGION, query.language);
  }
}
