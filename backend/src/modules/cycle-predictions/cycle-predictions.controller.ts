
import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';

import { Throttle } from '@nestjs/throttler';

import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { FirstEstimateService } from './first-estimate.service.js';
import { PhaseEstimateService } from './phase-estimate.service.js';
import { CyclePredictionsService } from './cycle-predictions.service.js';

interface AuthenticatedRequest extends Request {
  user: {
    userId: string;
    email: string;
    sessionId: string;
  };
}

@Controller('health/cycle-predictions')
@UseGuards(JwtAuthGuard)
export class CyclePredictionsController {
  constructor(
    private readonly firstEstimates: FirstEstimateService,
    private readonly phaseEstimates: PhaseEstimateService,
    private readonly cyclePredictionsService: CyclePredictionsService,
  ) {}

  @Get()
  listMyPredictions(@Req() req: AuthenticatedRequest) {
    return this.cyclePredictionsService.listMyPredictions(
      req.user.userId,
    );
  }

  /** A labelled first estimate from what she told us, for too little history. Declared before `:id`. */
  @Get('first-estimate')
  firstEstimate(@Req() req: AuthenticatedRequest) {
    return this.firstEstimates.get(req.user.userId);
  }

  /** The phase she might be in, from what she told us (demonstration only). Declared before `:id`. */
  @Get('phase-estimate')
  phaseEstimate(@Req() req: AuthenticatedRequest) {
    return this.phaseEstimates.get(req.user.userId);
  }

  /** Where her predictions stand, in codes (M7.2). Declared before `:id`. */
  @Get('status')
  getStatus(@Req() req: AuthenticatedRequest) {
    return this.cyclePredictionsService.getStatus(req.user.userId);
  }

  /** Asks for a calculation when none is current; 202 because the work happens in the background. */
  @Post('refresh')
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  refresh(@Req() req: AuthenticatedRequest) {
    return this.cyclePredictionsService.requestRefresh(req.user.userId);
  }

  @Get(':id')
  getPrediction(
    @Req() req: AuthenticatedRequest,
    @Param('id') predictionId: string,
  ) {
    return this.cyclePredictionsService.getPrediction(
      req.user.userId,
      predictionId,
    );
  }
}
