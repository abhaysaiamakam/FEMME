import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Req, UseGuards } from '@nestjs/common';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { CheckInResponsesService } from './check-in-responses.service.js';
import { AnswerOccurrenceDto, LaterDto, OccurrenceHistoryDto } from './dto/occurrence.dto.js';

interface AuthenticatedRequest {
  user: { userId: string };
}

/** Owner only (M8.3, PRO-010): what reached her, and her responses to it. */
@Controller('check-in-occurrences')
@UseGuards(JwtAuthGuard)
export class CheckInOccurrencesController {
  constructor(private readonly responses: CheckInResponsesService) {}

  @Get()
  history(@Req() req: AuthenticatedRequest, @Query() query: OccurrenceHistoryDto) {
    return this.responses.history(req.user.userId, query);
  }

  @Get(':id')
  get(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.responses.get(req.user.userId, id);
  }

  @Post(':id/answer')
  @HttpCode(HttpStatus.OK)
  answer(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: AnswerOccurrenceDto) {
    return this.responses.answer(req.user.userId, id, dto);
  }

  @Post(':id/skip')
  @HttpCode(HttpStatus.OK)
  skip(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.responses.skip(req.user.userId, id);
  }

  @Post(':id/later')
  @HttpCode(HttpStatus.OK)
  later(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: LaterDto) {
    return this.responses.later(req.user.userId, id, dto.hours);
  }

  @Post(':id/stop')
  @HttpCode(HttpStatus.OK)
  stop(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.responses.stop(req.user.userId, id);
  }
}
