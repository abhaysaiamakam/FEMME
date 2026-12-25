import { Body, Controller, Delete, Get, Header, HttpCode, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { IsInt, IsObject, IsOptional, IsString, Matches, Min } from 'class-validator';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { AiDraftsService } from './ai-drafts.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

export class ConfirmDraftDto {
  /** The revision she saw. A draft changed since is refused. */
  @IsInt() @Min(1) expectedRevision!: number;
  /** The confirmation token the app issued for an action (M13.6); required for an action, ignored for a record. */
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9_-]{43}$/) confirmationToken?: string;
}

export class EditDraftDto {
  @IsInt() @Min(1) expectedRevision!: number;
  /** The fields to set; null clears one. Each is checked against its field. */
  @IsObject() fields!: Record<string, unknown>;
}

/**
 * The drafts FEMME AI prepared from what a woman said (M13.5 D6 to D8): see them, change them, discard them, confirm them. Her own
 * only; another woman's draft answers as missing. A draft is not a record: confirming it is the one thing that makes a record.
 */
@Controller('ai/drafts')
@UseGuards(JwtAuthGuard)
export class AiDraftsController {
  constructor(private readonly drafts: AiDraftsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async pending(@Req() req: AuthenticatedRequest) {
    return { drafts: await this.drafts.pending(req.user.userId) };
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  get(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.drafts.get(req.user.userId, id);
  }

  @Patch(':id')
  @Header('Cache-Control', 'private, no-store')
  edit(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: EditDraftDto) {
    return this.drafts.edit(req.user.userId, id, dto.expectedRevision, dto.fields);
  }

  @Post(':id/confirm')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  confirm(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: ConfirmDraftDto) {
    return this.drafts.confirm(req.user.userId, id, dto.expectedRevision, dto.confirmationToken);
  }

  /** Her request for the confirmation token of an action: the one way a token is made, reached only by her signed-in session. */
  @Post(':id/confirmation')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  confirmation(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: ConfirmDraftDto) {
    return this.drafts.issueToken(req.user.userId, id, dto.expectedRevision);
  }

  @Delete(':id')
  @Header('Cache-Control', 'private, no-store')
  discard(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.drafts.discard(req.user.userId, id);
  }
}
