import { Body, Controller, Delete, Param, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsString, MaxLength } from 'class-validator';
import type { Request } from 'express';

import { JwtAuthGuard } from '../../authentication/guards/jwt-auth.guard.js';
import { RequireMfaStepUp } from '../../authentication/mfa/mfa-step-up.guard.js';
import { ConfirmIdentityDto } from '../export/dto/create-export.dto.js';
import { IdentityConfirmationService } from '../export/identity-confirmation.service.js';
import { FindingDeletionService } from './finding-deletion.service.js';

type AuthenticatedRequest = Request & { user: { userId: string } };

export class DeleteFindingDto extends ConfirmIdentityDto {
  /** The confirmation word, typed by her. */
  @IsString()
  @MaxLength(64)
  confirm!: string;
}

/** Deleting one summary with all its versions (M11.4). Asks who she is as a data export does (Amendment 2, B4). */
@Controller('health/findings')
@UseGuards(JwtAuthGuard)
export class FindingDeletionController {
  constructor(
    private readonly deletions: FindingDeletionService,
    private readonly identity: IdentityConfirmationService,
  ) {}

  @Delete(':id')
  @RequireMfaStepUp()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async remove(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: DeleteFindingDto) {
    await this.identity.confirm(req.user.userId, dto.password, 'finding_deletion', 'FINDING');
    return this.deletions.remove(req.user.userId, id, dto.confirm);
  }
}
