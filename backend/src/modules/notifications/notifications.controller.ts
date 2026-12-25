import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseEnumPipe, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';

import { NotificationCategory } from '../../generated/prisma/client.js';
import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { CategoryControlDto, NotificationListDto, UpdateNotificationSettingsDto } from './notifications.dto.js';
import { NotificationsService } from './notifications.service.js';

type AuthenticatedRequest = Request & { user: { userId: string } };

/** Her notifications and how she wants them (M8.1). Channel choices per category stay on the preferences routes. */
@Controller('notifications')
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(@Req() req: AuthenticatedRequest, @Query() query: NotificationListDto) {
    return this.notifications.list(req.user.userId, query);
  }

  @Get('unread-count')
  unread(@Req() req: AuthenticatedRequest) {
    return this.notifications.unreadCount(req.user.userId);
  }

  @Get('settings')
  settings(@Req() req: AuthenticatedRequest) {
    return this.notifications.settings(req.user.userId);
  }

  @Put('settings')
  updateSettings(@Req() req: AuthenticatedRequest, @Body() dto: UpdateNotificationSettingsDto) {
    return this.notifications.updateSettings(req.user.userId, dto);
  }

  @Put('categories/:category')
  controlCategory(@Req() req: AuthenticatedRequest, @Param('category', new ParseEnumPipe(NotificationCategory)) category: NotificationCategory, @Body() dto: CategoryControlDto) {
    return this.notifications.controlCategory(req.user.userId, category, dto);
  }

  @Post(':id/dismiss')
  @HttpCode(HttpStatus.OK)
  dismiss(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.notifications.dismiss(req.user.userId, id);
  }
}
