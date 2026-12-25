import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';

import { PrismaService } from '../../../database/prisma/prisma.service.js';
import { RULE_DEPENDENCIES } from './rule-dependencies.js';
import { assertConsumerRef, assertConsumerType, assertRuleKey, assertRuleVersion } from './rule-reference.js';

/**
 * The version-usage index (GOV-034). Append-only in the database. A consumer
 * pins a rule by `key@version`; the "affected consumers" report reads this index.
 */
@Injectable()
export class RuleUsageService implements OnApplicationBootstrap {
  private readonly logger = new Logger(RuleUsageService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Records that a consumer relies on `key@version`. Idempotent: the same triple is recorded once. Malformed input is refused; an unknown or unapproved version returns false. */
  async record(consumerType: 'MODULE_DECLARATION' | 'CONTENT_VERSION' | 'FINDING', consumerRef: string, key: string, version: number): Promise<boolean> {
    // A malformed pin is refused with a clean error before any query (acceptance review F1 and F3).
    assertConsumerType(consumerType);
    assertConsumerRef(consumerRef);
    assertRuleKey(key);
    assertRuleVersion(version);
    const target = await this.prisma.ruleVersion.findFirst({
      where: { number: version, status: { in: ['APPROVED', 'RETIRED'] }, ruleDefinition: { key } },
      select: { id: true },
    });
    if (!target) return false;
    const created = await this.prisma.ruleUsage.createMany({
      data: [{ ruleVersionId: target.id, consumerType, consumerRef }],
      skipDuplicates: true,
    });
    return created.count === 1;
  }

  /** Records the rules the backend's own modules declare (none today). */
  async onApplicationBootstrap(): Promise<void> {
    for (const dependency of RULE_DEPENDENCIES) {
      const recorded = await this.record('MODULE_DECLARATION', dependency.module, dependency.key, dependency.version);
      if (!recorded) this.logger.warn(`Module ${dependency.module} declares ${dependency.key}@${dependency.version}, which is not an approved version`);
    }
  }
}
