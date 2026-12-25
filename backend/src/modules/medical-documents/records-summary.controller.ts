import { Controller, Get, Req, UseGuards } from '@nestjs/common';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { LabHistoryService } from '../laboratory-results/lab-history.service.js';
import { MedicalDocumentsService } from './medical-documents.service.js';

interface AuthenticatedRequest {
  user: { userId: string };
}

/** Her records at a glance on her profile (M5.5 stage C; IDN-010, IDN-011). Owner only. */
@Controller('health/profile')
@UseGuards(JwtAuthGuard)
export class RecordsSummaryController {
  constructor(
    private readonly documents: MedicalDocumentsService,
    private readonly laboratory: LabHistoryService,
  ) {}

  @Get('me/records-summary')
  async summary(@Req() req: AuthenticatedRequest) {
    const [records, { panels }] = await Promise.all([this.documents.recordsSummary(req.user.userId), this.laboratory.panels(req.user.userId)]);
    return { ...records, laboratoryResults: { ...records.laboratoryResults, panels } };
  }
}
