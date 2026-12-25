import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';

import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { ChooseLaboratoryTestDto } from './dto/choose-test.dto.js';
import { LabHistoryDto, LinkConditionDto } from './dto/lab-history.dto.js';
import { LabHistoryService } from './lab-history.service.js';
import { UpdateLaboratoryResultDto } from './dto/update-laboratory-result.dto.js';
import { LaboratoryResultsService } from './laboratory-results.service.js';

interface AuthenticatedRequest extends Request {
  user: {
    userId: string;
    email: string;
    sessionId: string;
  };
}

/** Results are created by document review, never posted directly. */
@Controller('health/laboratory-results')
@UseGuards(JwtAuthGuard)
export class LaboratoryResultsController {
  constructor(
    private readonly laboratoryResults: LaboratoryResultsService,
    private readonly history: LabHistoryService,
  ) {}

  @Get()
  listMyResults(@Req() req: AuthenticatedRequest) {
    return this.laboratoryResults.listMyResults(req.user.userId);
  }

  /** M5.5: her history, filtered and paged; results set aside as duplicates are left out. Before ":id". */
  @Get('history')
  listHistory(@Req() req: AuthenticatedRequest, @Query() query: LabHistoryDto) {
    return this.history.history(req.user.userId, query);
  }

  /** M5.5: the latest result of each test, grouped by panel. */
  @Get('panels')
  panels(@Req() req: AuthenticatedRequest) {
    return this.history.panels(req.user.userId);
  }

  /** M5.5: one test over time, each result with its own printed range. */
  @Get('series/:testCode')
  series(@Req() req: AuthenticatedRequest, @Param('testCode') testCode: string) {
    return this.history.series(req.user.userId, testCode);
  }

  @Get(':id')
  getResult(@Req() req: AuthenticatedRequest, @Param('id') resultId: string) {
    return this.laboratoryResults.getResult(req.user.userId, resultId);
  }

  @Patch(':id')
  correctResult(
    @Req() req: AuthenticatedRequest,
    @Param('id') resultId: string,
    @Body() dto: UpdateLaboratoryResultDto,
  ) {
    return this.laboratoryResults.correctResult(req.user.userId, resultId, dto);
  }

  /** M5.5: she links this result to one of her own conditions, or unlinks it with null. */
  @Put(':id/condition')
  linkCondition(@Req() req: AuthenticatedRequest, @Param('id') resultId: string, @Body() dto: LinkConditionDto) {
    return this.laboratoryResults.linkCondition(req.user.userId, resultId, dto.conditionId, dto);
  }

  /** Her choice of test for this result (M5.5): a vocabulary code, or null for none. The printed name is kept. */
  @Put(':id/test')
  chooseTest(@Req() req: AuthenticatedRequest, @Param('id') resultId: string, @Body() dto: ChooseLaboratoryTestDto) {
    return this.laboratoryResults.chooseTest(req.user.userId, resultId, dto.code, dto);
  }

  @Delete(':id')
  deleteResult(@Req() req: AuthenticatedRequest, @Param('id') resultId: string) {
    return this.laboratoryResults.deleteResult(req.user.userId, resultId);
  }
}
