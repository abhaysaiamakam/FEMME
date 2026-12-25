import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { FindingsReadService, type FindingView } from './findings-read.service.js';

export interface FindingsExport {
  /** Every finding of the owner, including stale and superseded ones, with the records it read (DAT-008). */
  findings: FindingView[];
}

/**
 * Data-rights hooks for derived findings (DAT-008 export, DAT-023 deletion). Backend-internal, no route:
 * the export and deletion engines of M2.7 call these. Deleting her account removes findings by cascade; this
 * hook removes only her derived findings (for example on consent withdrawal once DD-055 is decided) and is the
 * only code allowed to set the database's erasure setting.
 */
@Injectable()
export class FindingsDataRightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reads: FindingsReadService,
  ) {}

  /** All of her findings and the references to the records behind them, for her data export. */
  async exportFor(userId: string): Promise<FindingsExport> {
    const findings = await this.reads.list(userId, { includeSuperseded: true, take: 100 });
    // Pages of 100 until exhausted; findings are few per user, but the export must be complete.
    let page = findings;
    while (page.length === 100) {
      const oldest = page[page.length - 1];
      page = await this.reads.listBefore(userId, oldest.computedAt, oldest.id, 100);
      findings.push(...page);
    }
    return { findings };
  }

  /**
   * Removes every version of one summary of hers, with their inputs, pins, evidence and predictions (M11.4 Amendment 1).
   * The caller holds the slot's lock, so that no version is being written beside it.
   */
  async eraseSummary(userId: string, slot: { analysisKey: string; findingType: string; subjectKey: string }, tx: Prisma.TransactionClient): Promise<number> {
    await tx.$executeRaw`SELECT set_config('femme.finding_erasure', 'on', true)`;
    const removed = await tx.finding.deleteMany({ where: { userId, analysisKey: slot.analysisKey, findingType: slot.findingType, subjectKey: slot.subjectKey } });
    return removed.count;
  }

  /** Removes every finding of the owner, with its inputs and pins; returns how many findings were removed. */
  async eraseFor(userId: string, tx?: Prisma.TransactionClient, consentPurpose?: string): Promise<number> {
    const run = async (client: Prisma.TransactionClient) => {
      await client.$executeRaw`SELECT set_config('femme.finding_erasure', 'on', true)`;
      const removed = await client.finding.deleteMany({ where: { userId, ...(consentPurpose ? { consentPurpose } : {}) } });
      return removed.count;
    };
    return tx ? run(tx) : this.prisma.$transaction(run);
  }
}
