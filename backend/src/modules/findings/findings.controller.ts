import { Controller, Get, Header, Param, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { FindingsApiService } from './findings-api.service.js';
import { EvidenceQueryDto, ListFindingsQueryDto } from './findings.dto.js';
import { ID_PATTERN } from './findings.constants.js';
import { NotFoundException } from '@nestjs/common';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

const findingId = (value: string): string => {
  if (!ID_PATTERN.test(value)) throw new NotFoundException('Finding not found');
  return value;
};

/**
 * Her own derived findings (M7.1, INT-020). Read-only: no route creates, edits or deletes a finding; only
 * the registry-driven writer creates them and only recalculation supersedes them.
 */
@Controller('health/findings')
@UseGuards(JwtAuthGuard)
export class FindingsController {
  constructor(private readonly findings: FindingsApiService) {}

  @Get()
  list(@Req() req: AuthenticatedRequest, @Query() query: ListFindingsQueryDto) {
    return this.findings.list(req.user.userId, query);
  }

  @Get(':id')
  get(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.findings.get(req.user.userId, findingId(id));
  }

  @Get(':id/evidence')
  @Header('Cache-Control', 'private, no-store')
  evidence(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Query() query: EvidenceQueryDto) {
    return this.findings.evidenceOf(req.user.userId, findingId(id), query.after);
  }

  @Get(':id/history')
  history(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.findings.history(req.user.userId, findingId(id));
  }
}
