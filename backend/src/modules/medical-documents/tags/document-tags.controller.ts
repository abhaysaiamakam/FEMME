import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';

import { JwtAuthGuard } from '../../authentication/guards/jwt-auth.guard.js';
import { DocumentTagsService } from './document-tags.service.js';
import { AddDocumentTagDto, RenameDocumentTagDto } from './dto/add-document-tag.dto.js';

interface AuthenticatedRequest {
  user: { userId: string };
}

/** Owner only (M5.2, C2): the account is always the signed-in one, and nothing here is shared. */
@Controller('health')
@UseGuards(JwtAuthGuard)
export class DocumentTagsController {
  constructor(private readonly tags: DocumentTagsService) {}

  @Get('document-tags')
  mine(@Req() req: AuthenticatedRequest) {
    return this.tags.mine(req.user.userId);
  }

  @Patch('document-tags/:tagId')
  rename(@Req() req: AuthenticatedRequest, @Param('tagId') tagId: string, @Body() dto: RenameDocumentTagDto) {
    return this.tags.rename(req.user.userId, tagId, dto.label);
  }

  @Get('documents/:id/tags')
  onDocument(@Req() req: AuthenticatedRequest, @Param('id') documentId: string) {
    return this.tags.onDocument(req.user.userId, documentId);
  }

  @Post('documents/:id/tags')
  @HttpCode(HttpStatus.OK)
  add(@Req() req: AuthenticatedRequest, @Param('id') documentId: string, @Body() dto: AddDocumentTagDto) {
    return this.tags.add(req.user.userId, documentId, dto);
  }

  @Delete('documents/:id/tags/:tagId')
  remove(@Req() req: AuthenticatedRequest, @Param('id') documentId: string, @Param('tagId') tagId: string) {
    return this.tags.remove(req.user.userId, documentId, tagId);
  }
}
