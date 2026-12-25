import { BadRequestException, Controller, Get, Header, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { FertilityHistoryDto, FertilityPageDto, FertilityRangeDto } from './dto/fertility-query.dto.js';
import { FertilityService } from './fertility.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** Her fertility view (M7.5). The signed-in user's own records only: no route names another account. */
@Controller('health/fertility')
@UseGuards(JwtAuthGuard)
export class FertilityController {
  constructor(private readonly fertility: FertilityService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  view(@Req() req: AuthenticatedRequest, @Query() query: FertilityPageDto) {
    if (query.section) return this.fertility.section(req.user.userId, query.section, query);
    if (query.cursor !== undefined || query.limit !== undefined || query.undated !== undefined) {
      throw new BadRequestException('cursor, limit and undated need a section');
    }
    return this.fertility.overview(req.user.userId, query);
  }

  @Get('temperature')
  @Header('Cache-Control', 'private, no-store')
  temperature(@Req() req: AuthenticatedRequest, @Query() range: FertilityRangeDto) {
    return this.fertility.temperature(req.user.userId, range);
  }

  @Get('history')
  @Header('Cache-Control', 'private, no-store')
  history(@Req() req: AuthenticatedRequest, @Query() query: FertilityHistoryDto) {
    return this.fertility.history(req.user.userId, query.type, query);
  }

  @Get('calendar')
  @Header('Cache-Control', 'private, no-store')
  calendar(@Req() req: AuthenticatedRequest, @Query() range: FertilityRangeDto) {
    return this.fertility.calendar(req.user.userId, range);
  }
}
