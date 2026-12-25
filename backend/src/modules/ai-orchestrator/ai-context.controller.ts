import { Body, Controller, Header, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { AiOrchestrator } from './ai-orchestrator.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

export class ContextPreviewDto {
  @IsString() @MinLength(1) @MaxLength(2000) question!: string;
  @IsOptional() @IsString() @MaxLength(60) conversationId?: string;
}

/**
 * What FEMME AI would be given for a question, shown to her (M13.2 plan D9): the kinds used and left out and why, the facts with their
 * sources, what was and was not there, and the limits. **No model is called and the question is not stored** (the trace holds no question).
 * Owner only, never cached.
 */
@Controller('ai')
@UseGuards(JwtAuthGuard)
export class AiContextController {
  constructor(private readonly orchestrator: AiOrchestrator) {}

  @Post('context-preview')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async preview(@Req() req: AuthenticatedRequest, @Body() dto: ContextPreviewDto) {
    const context = await this.orchestrator.prepare(req.user.userId, req.user.userId, { question: dto.question, ...(dto.conversationId ? { conversationId: dto.conversationId } : {}) });
    return {
      requestId: context.requestId,
      notice: 'This is what FEMME AI would be given for this question. Nothing was sent to any model.',
      intent: context.needs.intent,
      subjects: context.needs.subjects,
      categories: context.categories,
      coverage: context.coverage,
      facts: context.facts.map((fact) => ({
        token: fact.token,
        category: fact.category,
        origin: fact.origin,
        text: fact.text,
        when: fact.when,
        ref: fact.ref,
        ...(fact.alsoRefs ? { alsoRefs: fact.alsoRefs } : {}),
        ...(fact.rules ? { rules: fact.rules } : {}),
        ...(fact.linkedTo ? { linkedTo: fact.linkedTo } : {}),
      })),
      recentTurns: context.turns === null ? null : context.turns.length,
      limits: context.limits,
      safety: context.safety,
      droppedFacts: context.dropped,
      window: context.window,
    };
  }
}
