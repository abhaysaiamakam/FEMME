import { Body, Controller, Delete, Get, Param, Put, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { TurnOnReminderDto } from './logging-reminders.dto.js';
import { LoggingRemindersService } from './logging-reminders.service.js';

type AuthenticatedRequest = Request & { user: { userId: string } };

/** Reminders she turns on herself to log on the days a finding still needs (M11.5). Hers alone. */
@Controller('health/logging-reminders')
@UseGuards(JwtAuthGuard)
export class LoggingRemindersController {
  constructor(private readonly reminders: LoggingRemindersService) {}

  @Put()
  turnOn(@Req() req: AuthenticatedRequest, @Body() dto: TurnOnReminderDto) {
    return this.reminders.turnOn(req.user.userId, dto.findingId, dto.timeOfDay);
  }

  @Get()
  list(@Req() req: AuthenticatedRequest) {
    return this.reminders.list(req.user.userId);
  }

  @Delete(':id')
  turnOff(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.reminders.turnOff(req.user.userId, id);
  }
}
