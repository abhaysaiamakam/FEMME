import { Controller, Get } from '@nestjs/common';

import { RequireStaffPermission, StaffAuthenticated } from '../staff/staff-auth.guard.js';
import { HelpResourcesService } from './help-resources.service.js';

/** Staff view of help resources whose six-monthly check is due (M10.8, H7). */
@Controller('staff/governance/help-resources')
@StaffAuthenticated()
export class HelpResourcesStaffController {
  constructor(private readonly resources: HelpResourcesService) {}

  @Get('expiring')
  @RequireStaffPermission('GOVERNANCE_CONTENT_READ')
  expiring() {
    return this.resources.expiring();
  }
}
