import { BadRequestException, Body, Controller, Delete, Get, Header, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { CreateAiMemoryDto, ListAiConversationsQueryDto, UpdateAiMemoryDto, UpdateAiSettingsDto } from './ai-conversations.dto.js';
import { AiConversationsService } from './ai-conversations.service.js';
import { AiMemoryService } from './ai-memory.service.js';
import { AiSettingsService } from './ai-settings.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** Her AI choices and her conversations (M13.1). Owner only; never cached; nothing here starts a conversation or sends a message. */
@Controller('ai')
@UseGuards(JwtAuthGuard)
export class AiConversationsController {
  constructor(
    private readonly settings: AiSettingsService,
    private readonly conversations: AiConversationsService,
    private readonly memory: AiMemoryService,
  ) {}

  @Header('Cache-Control', 'private, no-store')
  @Get('settings')
  getSettings(@Req() req: AuthenticatedRequest) {
    return this.settings.get(req.user.userId);
  }

  @Header('Cache-Control', 'private, no-store')
  @Patch('settings')
  updateSettings(@Req() req: AuthenticatedRequest, @Body() dto: UpdateAiSettingsDto) {
    if (dto.retention === undefined && dto.memoryEnabled === undefined && dto.categories === undefined) throw new BadRequestException('At least one field must be supplied');
    return this.settings.update(req.user.userId, dto);
  }

  @Header('Cache-Control', 'private, no-store')
  @Get('conversations')
  list(@Req() req: AuthenticatedRequest, @Query() query: ListAiConversationsQueryDto) {
    return this.conversations.list(req.user.userId, query.limit ?? 20, query.cursor);
  }

  @Header('Cache-Control', 'private, no-store')
  @Get('conversations/:id')
  get(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.conversations.get(req.user.userId, id);
  }

  @Header('Cache-Control', 'private, no-store')
  @Delete('conversations/:id')
  remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.conversations.remove(req.user.userId, id);
  }

  @Header('Cache-Control', 'private, no-store')
  @Get('memory')
  listMemory(@Req() req: AuthenticatedRequest) {
    return this.memory.list(req.user.userId);
  }

  @Header('Cache-Control', 'private, no-store')
  @Post('memory')
  addMemory(@Req() req: AuthenticatedRequest, @Body() dto: CreateAiMemoryDto) {
    return this.memory.create(req.user.userId, dto.kind, dto.text);
  }

  @Header('Cache-Control', 'private, no-store')
  @Patch('memory/:id')
  changeMemory(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: UpdateAiMemoryDto) {
    return this.memory.update(req.user.userId, id, dto);
  }

  @Header('Cache-Control', 'private, no-store')
  @Delete('memory/:id')
  removeMemory(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.memory.remove(req.user.userId, id);
  }

  @Header('Cache-Control', 'private, no-store')
  @Delete('memory')
  clearMemory(@Req() req: AuthenticatedRequest) {
    return this.memory.removeAll(req.user.userId);
  }
}
