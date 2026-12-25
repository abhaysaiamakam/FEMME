import { Body, Controller, Get, Header, HttpCode, HttpException, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import type { Request, Response } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { RequireStaffPermission, StaffAuthenticated } from '../staff/staff-auth.guard.js';
import { AiAssistantService } from './ai-assistant.service.js';
import { AnswerStreamService } from './answer-stream.js';
import { AiFeedbackService, FEEDBACK_RATINGS } from './ai-feedback.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

export class AskDto {
  @IsString() @MinLength(1) @MaxLength(2000) question!: string;
  /** Chosen by the app for each question, so that a retry is answered once. */
  @IsString() @Matches(/^[A-Za-z0-9_-]{8,64}$/) clientMessageId!: string;
  /** Accepted for older clients and **ignored** (M13.7 F1): the language is her stored preference. */
  @IsOptional() @IsString() @Matches(/^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/) @MaxLength(12) language?: string;
}

/**
 * FEMME AI for a woman (M13.4 D1): start a conversation and ask a question in it. Her own conversations only; every answer is made by
 * the safety pipeline of M13.3, stored with the trace that made it, and never cached. There is no streaming: an answer is checked whole
 * before any of it is shown (D2).
 */
@Controller('ai/conversations')
@UseGuards(JwtAuthGuard)
export class AiAssistantController {
  constructor(
    private readonly assistant: AiAssistantService,
    private readonly streams: AnswerStreamService,
  ) {}

  @Post()
  @Header('Cache-Control', 'private, no-store')
  create(@Req() req: AuthenticatedRequest) {
    return this.assistant.create(req.user.userId);
  }

  @Post(':id/messages')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async ask(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: AskDto, @Res({ passthrough: true }) res: Response) {
    try {
      const reply = await this.assistant.ask(req.user.userId, id, { question: dto.question, clientMessageId: dto.clientMessageId });
      if (reply.replayed) res.setHeader('Idempotent-Replay', 'true');
      return reply;
    } catch (error) {
      // a refusal for the limit says when she may ask again, in the header a client expects
      const body = error instanceof HttpException ? (error.getResponse() as { retryAfterSeconds?: number }) : null;
      if (body?.retryAfterSeconds) res.setHeader('Retry-After', String(body.retryAfterSeconds));
      throw error;
    }
  }

  /**
   * The same question and the same answer as the ordinary route, sent as Server-Sent Events (S1b): `working` while FEMME AI is busy, then the
   * **already checked** answer one `sentence` at a time, then `done` (the whole ordinary reply), or `error`. Nothing is sent before the
   * safety checks have finished (D2). Closing the stream stops the release; the answer is stored and can be read again.
   */
  @Post(':id/messages/stream')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async askStreamed(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: AskDto, @Res() res: Response) {
    const session = this.streams.open(req, res);
    try {
      const reply = await session.whileWorking(() => this.assistant.ask(req.user.userId, id, { question: dto.question, clientMessageId: dto.clientMessageId }));
      await this.streams.record(req.user.userId, session.release(reply), false);
    } catch (error) {
      session.fail(error);
    } finally {
      session.end();
    }
  }
}

export class FeedbackDto {
  @IsString() @IsIn(FEEDBACK_RATINGS as unknown as string[]) rating!: (typeof FEEDBACK_RATINGS)[number];
}

/** What a woman says about one of FEMME AI's answers (M13.4 D14): a code, no text. */
@Controller('ai/messages')
@UseGuards(JwtAuthGuard)
export class AiFeedbackController {
  constructor(private readonly feedback: AiFeedbackService) {}

  @Post(':id/feedback')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  give(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: FeedbackDto) {
    return this.feedback.give(req.user.userId, id, dto.rating);
  }
}

/** Staff's view of feedback: counts, and the ids of answers called unsafe or about the wrong record. Never a question, an answer or a woman. */
@Controller('staff/ai')
@StaffAuthenticated()
export class StaffAiFeedbackController {
  constructor(private readonly feedback: AiFeedbackService) {}

  @Get('feedback')
  @Header('Cache-Control', 'no-store')
  @RequireStaffPermission('INTELLIGENCE_MONITOR')
  async overview(@Query('limit') limit?: string) {
    return { counts: await this.feedback.counts(), review: await this.feedback.review(Number(limit) || 50) };
  }
}
