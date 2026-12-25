import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, Put, Req, StreamableFile, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { ApproveReportDto, CreateReportDto, UpdateReportDto } from './reports.dto.js';
import { ReportsService } from './reports.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/**
 * Doctor-ready reports (M9.3): hers alone, nothing shared by anything here. A draft is shaped and previewed; approving names the exact content; the
 * approved copy is kept as approved. Sharing with a clinician arrives with the sharing milestones and will serve exactly the approved copy.
 */
@Controller('reports')
@UseGuards(JwtAuthGuard)
export class ReportsController {
  constructor(private readonly service: ReportsService) {}

  @Get('catalogue') catalogue() { return this.service.catalogue(); }

  @Get() @Header('Cache-Control', 'private, no-store')
  list(@Req() req: AuthenticatedRequest) { return this.service.list(req.user.userId); }

  @Post() @HttpCode(201) @Header('Cache-Control', 'private, no-store')
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateReportDto) { return this.service.create(req.user.userId, dto); }

  @Get('artefacts/:artefactId/download') @Header('Cache-Control', 'private, no-store')
  async download(@Req() req: AuthenticatedRequest, @Param('artefactId') artefactId: string) {
    const out = await this.service.download(req.user.userId, artefactId);
    return new StreamableFile(out.buffer, { type: 'application/pdf', disposition: `attachment; filename="${out.filename}"`, length: out.buffer.length });
  }

  @Delete('artefacts/:artefactId') @HttpCode(204)
  async remove(@Req() req: AuthenticatedRequest, @Param('artefactId') artefactId: string) { await this.service.removeReport(req.user.userId, artefactId); }

  @Get(':id') @Header('Cache-Control', 'private, no-store')
  get(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.service.get(req.user.userId, id); }

  @Put(':id') @Header('Cache-Control', 'private, no-store')
  update(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: UpdateReportDto) { return this.service.update(req.user.userId, id, dto); }

  @Get(':id/preview.pdf') @Header('Cache-Control', 'private, no-store')
  async preview(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return new StreamableFile(await this.service.previewPdf(req.user.userId, id), { type: 'application/pdf' }); }

  @Post(':id/approve') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  approve(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: ApproveReportDto) { return this.service.approve(req.user.userId, id, dto); }

  @Delete(':id') @HttpCode(204)
  async discard(@Req() req: AuthenticatedRequest, @Param('id') id: string) { await this.service.discard(req.user.userId, id); }
}
