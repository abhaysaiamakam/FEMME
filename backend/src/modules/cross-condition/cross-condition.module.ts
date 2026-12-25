import { Module } from '@nestjs/common';

import { AccessControlModule } from '../access-control/access-control.module.js';
import { FindingsModule } from '../findings/findings.module.js';
import { GovernanceModule } from '../governance/governance.module.js';
import { CrossConditionDataLayer } from './cross-condition-data-layer.service.js';
import { CrossConditionServiceClient } from './relationship/analysis-service-client.js';
import { CrossConditionFeatureEngine } from './relationship/feature-engine.service.js';
import { RelationshipFindingService } from './relationship/relationship-finding.service.js';
import { RelationshipCatalog } from './relationship/relationship-catalog.service.js';

/** Cross-condition data layer (M11.1, ADR-082) and relationship engine (M11.2, ADR-083). Internal: no controller, no table, no AI dependency. */
@Module({
  imports: [AccessControlModule, FindingsModule, GovernanceModule],
  providers: [CrossConditionDataLayer, RelationshipCatalog, CrossConditionFeatureEngine, RelationshipFindingService, { provide: CrossConditionServiceClient, useFactory: () => new CrossConditionServiceClient() }],
  exports: [CrossConditionDataLayer, RelationshipCatalog, CrossConditionFeatureEngine, RelationshipFindingService],
})
export class CrossConditionModule {}
