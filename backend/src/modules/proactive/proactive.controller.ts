import { Body, Controller, Get, Header, HttpCode, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { pointer } from './copy/render.js';
import { isLanguage, LANGUAGES } from './copy/templates.js';
import { DismissDto, ExpectedVersionDto, SettingsDto } from './proactive.dto.js';
import { ProactiveService } from './proactive.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/**
 * What FEMME points out by itself, and her control of it (M14.4 stage E; PRO-041, PRO-045, PRO-056, PRO-061). Hers only: another woman's item is
 * "not found". Nothing here creates an item on its own: the engine and her own "look now" do. No response holds a health value: the words are
 * fixed, filled with numbers, dates and a topic word, and everything else is a reference she can open.
 */
@Controller('proactive')
@UseGuards(JwtAuthGuard)
export class ProactiveController {
  constructor(private readonly service: ProactiveService) {}

  @Get('items') @Header('Cache-Control', 'private, no-store')
  list(@Req() req: AuthenticatedRequest, @Query('all') all?: string, @Query('limit') limit?: string, @Query('language') language?: string) {
    return this.service.list(req.user.userId, { active: all !== 'true', limit: limit ? Number.parseInt(limit, 10) || 50 : 50, language: language && isLanguage(language) ? language : undefined });
  }

  @Post('items/:id/open') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  open(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: ExpectedVersionDto) { return this.service.open(req.user.userId, id, dto.expectedVersion); }

  @Post('items/:id/act') @HttpCode(200)
  act(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: ExpectedVersionDto) { return this.service.act(req.user.userId, id, 'ACT', dto); }

  @Post('items/:id/dismiss') @HttpCode(200)
  dismiss(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: DismissDto) { return this.service.act(req.user.userId, id, 'DISMISS', dto); }

  @Post('items/:id/snooze') @HttpCode(200)
  snooze(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: ExpectedVersionDto) { return this.service.act(req.user.userId, id, 'SNOOZE', dto); }

  @Get('items/:id/talk') @Header('Cache-Control', 'private, no-store')
  talk(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.service.talk(req.user.userId, id); }

  @Post('items/:id/prepare-summary') @HttpCode(200)
  prepareSummary(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.service.prepareSummary(req.user.userId, id); }

  @Get('today') @Header('Cache-Control', 'private, no-store')
  today(@Req() req: AuthenticatedRequest) { return this.service.today(req.user.userId); }

  @Post('look') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  look(@Req() req: AuthenticatedRequest) { return this.service.look(req.user.userId); }

  @Get('why') @Header('Cache-Control', 'private, no-store')
  why(@Req() req: AuthenticatedRequest) { return this.service.why(req.user.userId); }

  @Get('settings') @Header('Cache-Control', 'private, no-store')
  settings(@Req() req: AuthenticatedRequest) { return this.service.settings(req.user.userId); }

  @Put('settings')
  apply(@Req() req: AuthenticatedRequest, @Body() dto: SettingsDto) { return this.service.apply(req.user.userId, dto); }

  /** The generic words of the pointer notification in each language, for the in-app inbox (the same whatever the item is). */
  @Get('pointer-text')
  pointerText() { return Object.fromEntries(LANGUAGES.map((language) => [language, { one: pointer(language, false), digest: pointer(language, true) }])); }
}
