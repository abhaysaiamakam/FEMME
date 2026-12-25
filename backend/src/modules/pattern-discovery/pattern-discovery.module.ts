import { Module } from '@nestjs/common';

import { AccessControlModule } from '../access-control/access-control.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { CrossConditionModule } from '../cross-condition/cross-condition.module.js';
import { CrossConditionServiceClient } from '../cross-condition/relationship/analysis-service-client.js';
import { FindingsModule } from '../findings/findings.module.js';
import { GovernanceModule } from '../governance/governance.module.js';
import { NoHormonalMedicinesController } from './no-hormonal-medicines.controller.js';
import { NoHormonalMedicinesService } from './no-hormonal-medicines.service.js';
import { PatternDiscoveryService } from './pattern-discovery.service.js';
import { PatternSearchController } from './pattern-search.controller.js';
import { PatternSearchService } from './pattern-search.service.js';
import { PeriodsStoppedController } from './periods-stopped.controller.js';
import { PeriodsStoppedService } from './periods-stopped.service.js';

/** M11.6: the search over her own records, her opt-in and finding, and her periods-stopped statement. */
@Module({
  imports: [AccessControlModule, AuditModule, CrossConditionModule, FindingsModule, GovernanceModule],
  controllers: [NoHormonalMedicinesController, PatternSearchController, PeriodsStoppedController],
  providers: [NoHormonalMedicinesService, PatternDiscoveryService, PatternSearchService, PeriodsStoppedService, { provide: CrossConditionServiceClient, useFactory: () => new CrossConditionServiceClient() }],
  exports: [PatternDiscoveryService, NoHormonalMedicinesService, PeriodsStoppedService],
})
export class PatternDiscoveryModule {}
