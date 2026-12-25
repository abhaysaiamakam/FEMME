import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { IdempotencyService, IdempotentCreate, idempotentRequest } from '../idempotency/idempotency.service.js';
import {
  AttemptLogSettingDto, CreateAttemptDayDto, CreatePregnancyTestDto, CreateTryingPeriodDto, LinkFertilityDocumentDto, ListFertilityRecordsDto,
  UpdatePregnancyTestDto, UpdateTryingPeriodDto,
} from './dto/fertility-records.dto.js';
import { FertilityRecordsService } from './fertility-records.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** Her private conception records and linked documents (M7.5). No route names another account. */
@Controller('health/fertility')
@UseGuards(JwtAuthGuard)
export class FertilityRecordsController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly records: FertilityRecordsService,
  ) {}

  @Get('trying-periods')
  @Header('Cache-Control', 'private, no-store')
  listTrying(@Req() req: AuthenticatedRequest) {
    return this.records.listTrying(req.user.userId);
  }

  @Post('trying-periods')
  @IdempotentCreate()
  createTrying(@Req() req: AuthenticatedRequest, @Body() dto: CreateTryingPeriodDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/fertility/trying-periods', 'TryingPeriod', {}, dto),
      (claim) => this.records.createTrying(req.user.userId, dto, claim),
      (id) => this.records.getTrying(req.user.userId, id),
    );
  }

  @Patch('trying-periods/:id')
  updateTrying(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: UpdateTryingPeriodDto) {
    return this.records.updateTrying(req.user.userId, id, dto);
  }

  @Delete('trying-periods/:id')
  deleteTrying(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.records.deleteTrying(req.user.userId, id);
  }

  @Get('pregnancy-tests')
  @Header('Cache-Control', 'private, no-store')
  listTests(@Req() req: AuthenticatedRequest, @Query() query: ListFertilityRecordsDto) {
    return this.records.listTests(req.user.userId, query);
  }

  @Post('pregnancy-tests')
  @IdempotentCreate()
  createTest(@Req() req: AuthenticatedRequest, @Body() dto: CreatePregnancyTestDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/fertility/pregnancy-tests', 'PregnancyTest', {}, dto),
      (claim) => this.records.createTest(req.user.userId, dto, claim),
      (id) => this.records.getTest(req.user.userId, id),
    );
  }

  @Patch('pregnancy-tests/:id')
  updateTest(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: UpdatePregnancyTestDto) {
    return this.records.updateTest(req.user.userId, id, dto);
  }

  @Delete('pregnancy-tests/:id')
  deleteTest(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.records.deleteTest(req.user.userId, id);
  }

  @Get('attempts')
  @Header('Cache-Control', 'private, no-store')
  listAttempts(@Req() req: AuthenticatedRequest, @Query() query: ListFertilityRecordsDto) {
    return this.records.listAttempts(req.user.userId, query);
  }

  @Put('attempts/setting')
  setAttemptLog(@Req() req: AuthenticatedRequest, @Body() dto: AttemptLogSettingDto) {
    return this.records.setAttemptLog(req.user.userId, dto.enabled);
  }

  @Post('attempts')
  @IdempotentCreate()
  createAttempt(@Req() req: AuthenticatedRequest, @Body() dto: CreateAttemptDayDto) {
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/fertility/attempts', 'AttemptDay', {}, dto),
      (claim) => this.records.createAttempt(req.user.userId, dto, claim),
      (id) => this.records.getAttempt(req.user.userId, id),
    );
  }

  @Delete('attempts')
  deleteAllAttempts(@Req() req: AuthenticatedRequest) {
    return this.records.deleteAllAttempts(req.user.userId);
  }

  @Delete('attempts/:id')
  deleteAttempt(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.records.deleteAttempt(req.user.userId, id);
  }

  @Get('documents')
  @Header('Cache-Control', 'private, no-store')
  listDocuments(@Req() req: AuthenticatedRequest) {
    return this.records.listDocuments(req.user.userId);
  }

  @Put('documents/:documentId')
  linkDocument(@Req() req: AuthenticatedRequest, @Param('documentId') documentId: string, @Body() dto: LinkFertilityDocumentDto) {
    return this.records.linkDocument(req.user.userId, documentId, dto.aboutPartner);
  }

  @Delete('documents/:documentId')
  unlinkDocument(@Req() req: AuthenticatedRequest, @Param('documentId') documentId: string) {
    return this.records.unlinkDocument(req.user.userId, documentId);
  }
}
