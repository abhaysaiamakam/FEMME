import { Injectable } from '@nestjs/common';

import { RuleRegistryService } from '../../governance/rules/rule-registry.service.js';
import type { DomainReport } from '../dataset.types.js';
import { assess, inEffect, type Eligibility } from './eligibility.js';

/**
 * The relationships the cross-condition engine may consider (M11.2 Stage A, CXI-022): read from the rule registry, where
 * two people approve a version, and from nowhere else. None is defined in code and the registry ships empty.
 */
@Injectable()
export class RelationshipCatalog {
  constructor(private readonly rules: RuleRegistryService) {}

  /** Each relationship in effect on the date, with whether it can run against these domains and, when not, why. */
  async eligible(domains: readonly DomainReport[], evaluationDate: string): Promise<Eligibility[]> {
    return inEffect(await this.rules.approvedRelationships(), evaluationDate).map((rule) => assess(rule, domains, evaluationDate));
  }
}
