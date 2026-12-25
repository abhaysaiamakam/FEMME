import { Injectable, Logger, Module, NotFoundException, type OnModuleInit } from '@nestjs/common';

import { AnalysisRegistry } from '../findings/analysis-registry.js';
import type { JsonValue } from '../findings/analysis-definition.js';
import { FindingsModule } from '../findings/findings.module.js';
import { GovernanceModule } from '../governance/governance.module.js';
import { RuleRegistryService } from '../governance/rules/rule-registry.service.js';
import { createCyclePatternsAnalysis } from './cycle-patterns.analysis.js';
import { createCyclePredictionAnalysis } from './cycle-prediction.analysis.js';
import { FERTILITY_RULE_KEY, FertilityRuleParametersError, parseFertilityParameters } from './fertility-parameters.js';
import { FERTILITY_ANALYSIS_KEY, createFertilityAnalysis } from './fertility-estimate.analysis.js';
import { IntelligenceClient } from './intelligence-client.js';

/** Registers the cycle-prediction analysis when the application starts (M7.2, the first real analysis). */
@Injectable()
export class CyclePredictionRegistrar implements OnModuleInit {
  constructor(
    private readonly registry: AnalysisRegistry,
    private readonly client: IntelligenceClient,
  ) {}

  onModuleInit(): void {
    this.registry.register(createCyclePredictionAnalysis(this.client));
  }
}

/** Registers the cycle-patterns analysis when the application starts (M7.3, REP-036). It needs her CYCLE_INSIGHTS consent to run. */
@Injectable()
export class CyclePatternsRegistrar implements OnModuleInit {
  constructor(
    private readonly registry: AnalysisRegistry,
    private readonly client: IntelligenceClient,
  ) {}

  onModuleInit(): void {
    this.registry.register(createCyclePatternsAnalysis(this.client));
  }
}

export type FertilityActivation = { state: 'ACTIVE'; version: number } | { state: 'INACTIVE'; reason: 'NO_APPROVED_RULE' | 'WRONG_RULE_KIND' | 'INVALID_PARAMETERS' };

/**
 * Registers the fertility analysis only when an APPROVED rule carries its parameters (REP-040, REP-041). With no such
 * rule, which is the case until clinical reviewers exist (DD-047), the analysis does not exist: no estimate is made,
 * none is offered, and the intelligence service is never asked. A rule of the wrong kind or with malformed parameters
 * keeps it inactive and is logged, never half-used. `refresh()` is idempotent and is also what a rule approval calls.
 */
@Injectable()
export class FertilityRegistrar implements OnModuleInit {
  private readonly logger = new Logger(FertilityRegistrar.name);

  constructor(
    private readonly registry: AnalysisRegistry,
    private readonly rules: RuleRegistryService,
    private readonly client: IntelligenceClient,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.refresh();
  }

  async refresh(): Promise<FertilityActivation> {
    let rule;
    try {
      rule = await this.rules.latestApproved(FERTILITY_RULE_KEY);
    } catch (error) {
      if (error instanceof NotFoundException) {
        this.logger.log({ msg: 'fertility estimates are inactive: no approved rule', rule: FERTILITY_RULE_KEY });
        return { state: 'INACTIVE', reason: 'NO_APPROVED_RULE' };
      }
      throw error;
    }
    if (rule.kind !== 'CALCULATION_METHOD') {
      this.logger.error({ msg: 'fertility estimates stay inactive: the approved rule is not a calculation method', rule: rule.key, version: rule.version });
      return { state: 'INACTIVE', reason: 'WRONG_RULE_KIND' };
    }
    try {
      parseFertilityParameters(rule.parameters as JsonValue);
    } catch (error) {
      if (error instanceof FertilityRuleParametersError) {
        this.logger.error({ msg: 'fertility estimates stay inactive: the approved rule has unusable parameters', rule: rule.key, version: rule.version, reason: error.message });
        return { state: 'INACTIVE', reason: 'INVALID_PARAMETERS' };
      }
      throw error;
    }
    if (!this.registry.get(FERTILITY_ANALYSIS_KEY, rule.version)) {
      this.registry.register(createFertilityAnalysis(this.client, { key: rule.key, version: rule.version }));
      this.logger.log({ msg: 'fertility estimates are active', rule: rule.key, version: rule.version });
    }
    return { state: 'ACTIVE', version: rule.version };
  }
}

@Module({
  imports: [FindingsModule, GovernanceModule],
  providers: [{ provide: IntelligenceClient, useFactory: () => new IntelligenceClient() }, CyclePredictionRegistrar, CyclePatternsRegistrar, FertilityRegistrar],
  exports: [IntelligenceClient, FertilityRegistrar],
})
export class ReproductiveAnalysisModule {}
