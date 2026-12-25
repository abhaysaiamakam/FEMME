import { Controller, Delete, Get, Header, HttpCode, HttpStatus, Post, Put, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { PatternSearchService } from './pattern-search.service.js';

type AuthenticatedRequest = Request & { user: { userId: string } };

/** The search of her own records, which is hers to turn on (M11.6). What it found is read as a finding. */
@Controller('health/pattern-discovery')
@UseGuards(JwtAuthGuard)
export class PatternSearchController {
  constructor(private readonly searches: PatternSearchService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  state(@Req() req: AuthenticatedRequest) {
    return this.searches.state(req.user.userId);
  }

  @Put()
  turnOn(@Req() req: AuthenticatedRequest) {
    return this.searches.turnOn(req.user.userId);
  }

  @Delete()
  turnOff(@Req() req: AuthenticatedRequest) {
    return this.searches.turnOff(req.user.userId);
  }

  @Post('search')
  @HttpCode(HttpStatus.OK)
  run(@Req() req: AuthenticatedRequest) {
    return this.searches.run(req.user.userId);
  }
}
