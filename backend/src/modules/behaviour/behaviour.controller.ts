import { Body, Controller, Delete, Get, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { AddSignalDaysDto, AddStepsDto, SetSignalsDto } from './behaviour.dto.js';
import { BehaviourService } from './behaviour.service.js';

interface AuthenticatedRequest extends Request {
  user: { userId: string; email: string; sessionId: string };
}

/** Her phone signals. Owner only; no route names another account. */
@Controller('health/behaviour')
@UseGuards(JwtAuthGuard)
export class BehaviourController {
  constructor(private readonly behaviour: BehaviourService) {}

  @Get('signals') settings(@Req() req: AuthenticatedRequest) { return this.behaviour.settings(req.user.userId); }
  @Put('signals') set(@Req() req: AuthenticatedRequest, @Body() dto: SetSignalsDto) { return this.behaviour.set(req.user.userId, dto); }
  @Post('days') add(@Req() req: AuthenticatedRequest, @Body() dto: AddSignalDaysDto) { return this.behaviour.add(req.user.userId, dto); }
  @Get('days') days(@Req() req: AuthenticatedRequest, @Query('signal') signal?: string) { return this.behaviour.days(req.user.userId, signal); }
  @Delete('days') clear(@Req() req: AuthenticatedRequest) { return this.behaviour.clear(req.user.userId); }
  @Get('steps') steps(@Req() req: AuthenticatedRequest) { return this.behaviour.stepsToAdd(req.user.userId); }
  @Post('steps/add') addSteps(@Req() req: AuthenticatedRequest, @Body() dto: AddStepsDto) { return this.behaviour.addSteps(req.user.userId, dto); }
  @Get('changes') changes(@Req() req: AuthenticatedRequest) { return this.behaviour.changes(req.user.userId); }
}
