import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { AnswerReminderDto, ReminderHistoryDto, ReminderPreferencesDto, SetMedicationReminderDto, SnoozeReminderDto } from './dto/set-medication-reminder.dto.js';
import { MedicationRemindersService } from './medication-reminders.service.js';

interface AuthenticatedRequest {
  user: { userId: string };
}

/** Owner only (M8.2, D11). */
@Controller('health/medications/:medicationId/reminders')
@UseGuards(JwtAuthGuard)
export class MedicationRemindersController {
  constructor(private readonly reminders: MedicationRemindersService) {}

  @Get()
  view(@Req() req: AuthenticatedRequest, @Param('medicationId') medicationId: string) {
    return this.reminders.view(req.user.userId, medicationId);
  }

  @Get('history')
  history(@Req() req: AuthenticatedRequest, @Param('medicationId') medicationId: string, @Query() query: ReminderHistoryDto) {
    return this.reminders.history(req.user.userId, medicationId, query);
  }

  @Put()
  set(@Req() req: AuthenticatedRequest, @Param('medicationId') medicationId: string, @Body() dto: SetMedicationReminderDto) {
    return this.reminders.set(req.user.userId, medicationId, dto);
  }
}

/** Owner only: choices for all medication reminders, and snoozing one. */
@Controller('health/medication-reminders')
@UseGuards(JwtAuthGuard)
export class ReminderControlsController {
  constructor(private readonly reminders: MedicationRemindersService) {}

  @Get('preferences')
  preferences(@Req() req: AuthenticatedRequest) {
    return this.reminders.preferences(req.user.userId);
  }

  @Put('preferences')
  setPreferences(@Req() req: AuthenticatedRequest, @Body() dto: ReminderPreferencesDto) {
    return this.reminders.setPreferences(req.user.userId, dto);
  }

  @Post(':reminderId/answer')
  @HttpCode(HttpStatus.OK)
  answer(@Req() req: AuthenticatedRequest, @Param('reminderId') reminderId: string, @Body() dto: AnswerReminderDto) {
    return this.reminders.answer(req.user.userId, reminderId, dto);
  }

  @Post(':reminderId/snooze')
  @HttpCode(HttpStatus.OK)
  snooze(@Req() req: AuthenticatedRequest, @Param('reminderId') reminderId: string, @Body() dto: SnoozeReminderDto) {
    return this.reminders.snooze(req.user.userId, reminderId, dto.minutes);
  }
}
