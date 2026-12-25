import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { RuleRegistryService } from '../governance/rules/rule-registry.service.js';
import { evaluateSafety, type SafetyAssessment } from './safety-evaluator.js';
import { checkedRecords, combine, type CheckedRecord, type SafetyKind } from './safety-records.js';

const FAILED: SafetyAssessment = { state: 'NOT_ASSESSED', level: null, matches: [], notAssessed: ['CHECK_FAILED'] };

/**
 * Checks one write against the approved safety rules (M3.4 stage B). It runs after the record is saved and never fails
 * the write (D5). It answers her own entry and needs no processing consent (D7). It stores only matches (D6), and logs
 * nothing about her or the record.
 */
@Injectable()
export class SafetyService {
  private readonly logger = new Logger(SafetyService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: RuleRegistryService,
  ) {}

  async check(kind: SafetyKind, body: unknown): Promise<SafetyAssessment> {
    let records: CheckedRecord[];
    let results: SafetyAssessment[];
    try {
      records = checkedRecords(kind, body);
      const rules = await this.rules.approvedSafetyRules();
      const pregnancyRecorded = await this.pregnancyRecorded(records[0].ownerId);
      const daysSinceBirth = await this.daysSinceBirth(records[0].ownerId);
      results = records.map((item) => evaluateSafety(item.record, rules, { pregnancyRecorded, daysSinceBirth }));
    } catch (error) {
      this.logger.warn({ msg: 'safety check failed', kind, error: error instanceof Error ? error.name : 'unknown' });
      return FAILED;
    }
    await this.remember(records, results);
    return combine(results);
  }

  /** Whole days since the newest recorded birth (live or still), 'NONE' when there is none, null when it could not be read. */
  private async daysSinceBirth(ownerId: string): Promise<number | 'NONE' | null> {
    try {
      const birth = await this.prisma.pregnancy.findFirst({ where: { userId: ownerId, status: 'ENDED', outcome: { in: ['LIVE_BIRTH', 'STILLBIRTH'] }, endedOn: { not: null } }, orderBy: { endedOn: 'desc' }, select: { endedOn: true } });
      if (!birth?.endedOn) return 'NONE';
      return Math.max(0, Math.floor((Date.now() - birth.endedOn.getTime()) / 86_400_000));
    } catch {
      return null;
    }
  }

  private async pregnancyRecorded(ownerId: string): Promise<boolean | null> {
    try {
      return (await this.prisma.pregnancy.count({ where: { userId: ownerId, status: 'ONGOING' } })) > 0;
    } catch {
      return null;
    }
  }

  /** A match she could not be told of is worse than one not kept, so a failure here does not take the answer away. */
  private async remember(records: CheckedRecord[], results: SafetyAssessment[]): Promise<void> {
    const data = records.flatMap((item, index) =>
      results[index].matches.map((match) => ({
        userId: item.ownerId,
        recordKind: item.recordKind,
        recordId: item.recordId,
        ruleKey: match.ruleKey,
        ruleVersion: match.version,
        level: match.level,
      })),
    );
    if (!data.length) return;
    try {
      await this.prisma.safetyNotice.createMany({ data, skipDuplicates: true });
    } catch (error) {
      this.logger.warn({ msg: 'safety notice not stored', error: error instanceof Error ? error.name : 'unknown' });
    }
  }
}
