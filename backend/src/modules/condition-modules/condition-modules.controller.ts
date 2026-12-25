import { BadRequestException, Controller, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { ConditionRecordsService } from './condition-records.service.js';
import { ModulePageDto, ModuleRangeDto } from './dto/module-query.dto.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** Her condition module pages and reports (M10.2). The signed-in user's own records only: no route names another account. */
@Controller('health/modules')
@UseGuards(JwtAuthGuard)
export class ConditionModulesController {
  constructor(private readonly records: ConditionRecordsService) {}

  @Get(':key')
  page(@Req() req: AuthenticatedRequest, @Param('key') key: string, @Query() query: ModulePageDto) {
    if (query.section) return this.records.section(req.user.userId, key, query.section, query);
    if (query.cursor !== undefined || query.limit !== undefined || query.undated !== undefined) {
      throw new BadRequestException('cursor, limit and undated need a section');
    }
    return this.records.summary(req.user.userId, key, query);
  }

  @Get(':key/report')
  report(@Req() req: AuthenticatedRequest, @Param('key') key: string, @Query() range: ModuleRangeDto) {
    return this.records.report(req.user.userId, key, range);
  }
}
