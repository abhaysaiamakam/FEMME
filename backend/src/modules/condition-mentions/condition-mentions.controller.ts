import { Body, Controller, Get, Header, HttpCode, HttpStatus, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { OffersModule } from '../onboarding/module-offer.js';
import { ConditionMentionsService } from './condition-mentions.service.js';
import { AnswerConditionMentionDto } from './dto/answer-condition-mention.dto.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** Her questions about conditions her documents name (M5.7). No route names another account. */
@Controller('health/condition-mentions')
@UseGuards(JwtAuthGuard)
export class ConditionMentionsController {
  constructor(private readonly mentions: ConditionMentionsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  waiting(@Req() req: AuthenticatedRequest) {
    return this.mentions.waiting(req.user.userId);
  }

  /** A yes adds the condition and, as for one she types, may carry `moduleOffer`; the module is never switched on here. */
  @Post(':id/answer')
  @HttpCode(HttpStatus.OK)
  @OffersModule({ everyModule: true })
  answer(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: AnswerConditionMentionDto) {
    return this.mentions.answer(req.user.userId, id, dto.answer);
  }
}
