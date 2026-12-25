import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module.js';
import { EmailModule } from '../email/email.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { ContentPublicationService } from './content-publication.service.js';
import { ContentReviewService } from './content-review.service.js';
import { ContentServingController } from './content-serving.controller.js';
import { ContentServingGuard } from './content-serving.guard.js';
import { ContentServingService } from './content-serving.service.js';
import { ContentService } from './content.service.js';
import { EvidenceSourcesService } from './evidence-sources.service.js';
import { ContentController, EvidenceSourcesController, GovernanceReportsController } from './governance.controllers.js';
import { GOVERNANCE_REMINDER_QUEUE, GovernanceReminderProcessor } from './governance-reminder.processor.js';
import { GovernanceReportsService } from './governance-reports.service.js';
import { ContentRuleLinks } from './rules/content-rule-links.service.js';
import { RuleAdminService } from './rules/rule-admin.service.js';
import { RuleRegistryService } from './rules/rule-registry.service.js';
import { RuleUsageService } from './rules/rule-usage.service.js';
import { RulesController } from './rules/rules.controller.js';

/**
 * Governance registries: evidence sources and content for staff (M3.1), content review and publication (M3.2), the
 * patient content read (M3.2 stage C, off unless switched on) and the rule and relationship registry (M3.3).
 * `RuleRegistryService` is exported for backend consumers; nothing else is exposed to patients or the intelligence service.
 */
@Module({
  imports: [StaffModule, AuditModule, EmailModule, BullModule.registerQueue({ name: GOVERNANCE_REMINDER_QUEUE })],
  controllers: [EvidenceSourcesController, ContentController, ContentServingController, GovernanceReportsController, RulesController],
  providers: [EvidenceSourcesService, ContentService, ContentReviewService, ContentPublicationService, ContentRuleLinks, ContentServingService, ContentServingGuard, GovernanceReportsService, GovernanceReminderProcessor, RuleAdminService, RuleRegistryService, RuleUsageService],
  exports: [RuleRegistryService, RuleUsageService, ContentServingService],
})
export class GovernanceModule {}
