import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Req, UseGuards } from '@nestjs/common';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { CheckInSchedulesService } from './check-in-schedules.service.js';
import { CheckInPreferencesDto, CreateCheckInDto, UpdateCheckInDto } from './dto/check-in.dto.js';

interface AuthenticatedRequest {
  user: { userId: string };
}

/** Owner only (M8.3, D5): the one way a check-in schedule is made, changed or ended. */
@Controller('check-in-schedules')
@UseGuards(JwtAuthGuard)
export class CheckInSchedulesController {
  constructor(private readonly schedules: CheckInSchedulesService) {}

  @Get()
  list(@Req() req: AuthenticatedRequest) {
    return this.schedules.list(req.user.userId);
  }

  // before the :id routes so that "preferences" is not read as an id
  @Get('preferences')
  preferences(@Req() req: AuthenticatedRequest) {
    return this.schedules.preferences(req.user.userId);
  }

  @Put('preferences')
  setPreferences(@Req() req: AuthenticatedRequest, @Body() dto: CheckInPreferencesDto) {
    return this.schedules.setPreferences(req.user.userId, dto);
  }

  /** Turns every one of her check-ins off at once. */
  @Post('pause-all')
  @HttpCode(HttpStatus.OK)
  pauseAll(@Req() req: AuthenticatedRequest) {
    return this.schedules.pauseAll(req.user.userId);
  }

  @Post()
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateCheckInDto) {
    return this.schedules.create(req.user.userId, dto);
  }

  @Get(':id')
  get(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.schedules.get(req.user.userId, id);
  }

  @Patch(':id')
  update(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: UpdateCheckInDto) {
    return this.schedules.update(req.user.userId, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.schedules.remove(req.user.userId, id);
  }
}
