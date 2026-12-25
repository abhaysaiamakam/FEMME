import {
  Controller,
  Get,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';

import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { ListHealthTimelineDto } from './dto/list-health-timeline.dto.js';
import { HealthTimelineService } from './health-timeline.service.js';

interface AuthenticatedRequest extends Request {
  user: {
    userId: string;
    email: string;
    sessionId: string;
  };
}

@Controller('health/timeline')
@UseGuards(JwtAuthGuard)
export class HealthTimelineController {
  constructor(
    private readonly healthTimelineService: HealthTimelineService,
  ) {}

  /** Items with an UNKNOWN date (plan §4.4); declared before any parameterised route. */
  @Get('undated')
  listUndated(
    @Req() req: AuthenticatedRequest,
    @Query() filters: ListHealthTimelineDto,
  ) {
    return this.healthTimelineService.listUndated(req.user.userId, filters);
  }

  @Get()
  listTimeline(
    @Req() req: AuthenticatedRequest,
    @Query() filters: ListHealthTimelineDto,
  ) {
    return this.healthTimelineService.listTimeline(
      req.user.userId,
      filters,
    );
  }
}
