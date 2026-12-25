import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Req, Res, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import type { Request, Response } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { MedicalDocumentUploadInterceptor } from '../private-storage/document-upload.config.js';
import { StagedUploadCleanupInterceptor } from '../private-storage/staged-upload-cleanup.interceptor.js';
import { CreatePregnancyPhotoDto, UpdatePregnancyPhotoDto } from './pregnancy-photos.dto.js';
import { PregnancyPhotosService } from './pregnancy-photos.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** Photographs she keeps in a pregnancy (M12.2). Owner only: the file comes back only to her, by this route, never at a public address. */
@Controller('health/pregnancy/:pregnancyId/photos')
@UseGuards(JwtAuthGuard)
export class PregnancyPhotosController {
  constructor(private readonly photos: PregnancyPhotosService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string) {
    return this.photos.list(req.user.userId, pregnancyId);
  }

  @Post()
  @UseInterceptors(MedicalDocumentUploadInterceptor, StagedUploadCleanupInterceptor)
  create(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string, @Body() dto: CreatePregnancyPhotoDto, @UploadedFile() file: Express.Multer.File) {
    return this.photos.create(req.user.userId, pregnancyId, dto, file);
  }

  @Get(':id/file')
  async file(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string, @Param('id') id: string, @Res({ passthrough: true }) response: Response) {
    const result = await this.photos.file(req.user.userId, pregnancyId, id);
    response.set({
      'Content-Type': result.mimeType,
      'Content-Length': result.fileSize,
      'Content-Disposition': `inline; filename="${result.filename}"`,
      'Cache-Control': 'private, no-store, max-age=0',
      Pragma: 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    });
    return new StreamableFile(result.stream);
  }

  @Patch(':id')
  update(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string, @Param('id') id: string, @Body() dto: UpdatePregnancyPhotoDto) {
    return this.photos.update(req.user.userId, pregnancyId, id, dto);
  }

  @Delete(':id')
  remove(@Req() req: AuthenticatedRequest, @Param('pregnancyId') pregnancyId: string, @Param('id') id: string) {
    return this.photos.remove(req.user.userId, pregnancyId, id);
  }
}
