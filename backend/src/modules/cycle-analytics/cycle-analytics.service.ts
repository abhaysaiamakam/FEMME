import { Injectable, Logger, NotFoundException, ForbiddenException } from '@nestjs/common';

import { serializeCalendarDate } from '../../common/utils/calendar-date.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { withRevisionMarker } from '../health-records/record-markers.js';
import { RuleRegistryService } from '../governance/rules/rule-registry.service.js';
import type { JsonObject } from '../findings/analysis-definition.js';
import {
  CYCLE_ANALYTICS_PATH, VARIABILITY_RULE_KEY, buildAnalyticsRequest, parseVariabilityRule, type VariabilityRuleParameters,
} from '../reproductive-analysis/analytics-request.js';
import { validateAnalyticsResponse, IntelligenceResponseError, type ValidatedAnalytics } from '../reproductive-analysis/analytics-response.js';
import { IntelligenceClient } from '../reproductive-analysis/intelligence-client.js';
import { MAX_CYCLE_RECORDS } from '../reproductive-analysis/reproductive-request.js';

export type AnalyticsState = 'AVAILABLE' | 'WITHHELD' | 'UNAVAILABLE';
export interface AnalyticsEnvelope {
  state: AnalyticsState;
  /** Codes only: why nothing was computed (the service could not be reached, or its answer was refused). */
  reasons: string[];
  engineVersion: string | null;
  analysisDate: string;
}

interface Loaded {
  cycles: Array<ReturnType<CycleAnalyticsService['cycleResponse']>>;
  truncated: boolean;
  envelope: AnalyticsEnvelope;
  analytics: ValidatedAnalytics | null;
  rule: { key: string; version: number } | null;
}

const COLLECTION = 'CYCLE_ANALYTICS_COLLECTION';

/**
 * Her cycle history, variability and trends, computed on request by the intelligence service from her own records
 * (M7.3, REP-003, REP-004, REP-007, REP-008, REP-034, REP-035). It runs as the owner under PERSONAL_HEALTH_MANAGEMENT
 * like any read of her own records; nothing is stored, so the answer is always for her records as they are now.
 * If the service cannot be reached or its answer fails validation, her records still come back and the computed parts
 * are absent with a reason code: never invented, never a cached answer shown as current.
 */
@Injectable()
export class CycleAnalyticsService {
  private readonly logger = new Logger(CycleAnalyticsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly rules: RuleRegistryService,
    private readonly client: IntelligenceClient,
  ) {}

  /** Replaceable in tests; the evaluation date is the woman's calendar day in her own time zone (UTC when unknown). */
  protected now(): Date {
    return new Date();
  }

  private localDate(zone: string | null | undefined): string {
    const moment = this.now();
    if (zone) {
      try {
        return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(moment);
      } catch {
        // an unknown zone falls back to UTC
      }
    }
    return moment.toISOString().slice(0, 10);
  }

  private async variabilityRule(): Promise<{ parameters: VariabilityRuleParameters; key: string; version: number } | null> {
    try {
      const rule = await this.rules.latestApproved(VARIABILITY_RULE_KEY);
      const parameters = rule.kind === 'THRESHOLD' ? parseVariabilityRule(rule.parameters) : null;
      if (!parameters) {
        this.logger.error({ msg: 'the variability flag stays inactive: the approved rule is unusable', rule: rule.key, version: rule.version });
        return null;
      }
      return { parameters, key: rule.key, version: rule.version };
    } catch (error) {
      if (error instanceof NotFoundException) return null;
      throw error;
    }
  }

  private cycleResponse(record: {
    id: string; periodStart: Date; periodEnd: Date | null; bleedingIntensity: string | null; source: never; verification: never; inputChannel: never;
    revision: number; lastCorrectedAt: Date | null;
  }) {
    return withRevisionMarker({
      id: record.id,
      periodStart: serializeCalendarDate(record.periodStart)!,
      periodEnd: serializeCalendarDate(record.periodEnd),
      bleedingIntensity: record.bleedingIntensity,
      source: record.source,
      verification: record.verification,
      inputChannel: record.inputChannel,
      revision: record.revision,
      lastCorrectedAt: record.lastCorrectedAt,
    });
  }

  private async load(userId: string): Promise<Loaded> {
    const data = await this.prisma.$transaction(async (tx) => {
      const decision = await this.accessControl.authorize(tx, {
        actorId: userId,
        ownerId: userId,
        resourceType: COLLECTION,
        resourceId: userId,
        action: 'READ',
        requiredScope: 'REPRODUCTIVE_HEALTH',
        purpose: 'PERSONAL_HEALTH_MANAGEMENT',
      });
      if (!decision.authorized) throw new ForbiddenException('Unable to access cycle analytics');
      const [cycles, observations, pregnancies, preferences] = await Promise.all([
        tx.cycleRecord.findMany({
          // A period set aside as a duplicate is not a cycle (M2.4).
          where: { userId, duplicateOfId: null },
          orderBy: [{ periodStart: 'desc' }, { id: 'desc' }],
          take: MAX_CYCLE_RECORDS + 1,
          select: { id: true, periodStart: true, periodEnd: true, bleedingIntensity: true, source: true, verification: true, inputChannel: true, revision: true, lastCorrectedAt: true },
        }),
        tx.reproductiveObservation.findMany({
          where: { userId, cycleRecordId: { not: null } },
          orderBy: [{ observedOn: 'desc' }, { id: 'desc' }],
          take: 5001,
          select: { id: true, cycleRecordId: true, type: true, observedOn: true, valueCode: true, source: true, verification: true },
        }),
        tx.pregnancy.count({ where: { userId, status: 'ONGOING' } }),
        tx.userPreferences.findUnique({ where: { userId }, select: { timeZone: true } }),
      ]);
      return { cycles, observations, ongoing: pregnancies > 0, zone: preferences?.timeZone ?? null };
    });

    const analysisDate = this.localDate(data.zone);
    const newest = data.cycles.slice(0, MAX_CYCLE_RECORDS);
    const truncatedRecords = data.cycles.length > MAX_CYCLE_RECORDS;
    const rows = newest.map((record) => ({ id: record.id, periodStart: serializeCalendarDate(record.periodStart)!, periodEnd: serializeCalendarDate(record.periodEnd), source: record.source, verification: record.verification } as JsonObject));
    const observationRows = data.observations.map((row) => ({
      id: row.id, cycleRecordId: row.cycleRecordId, type: row.type, observedOn: serializeCalendarDate(row.observedOn)!, valueCode: row.valueCode, source: row.source, verification: row.verification,
    } as JsonObject));
    const rule = await this.variabilityRule();
    const request = buildAnalyticsRequest({ cycles: rows, observations: observationRows, ongoingPregnancy: data.ongoing }, analysisDate, { kind: 'ANALYTICS', rule: rule?.parameters ?? null });

    const base = { cycles: [...newest].reverse().map((record) => this.cycleResponse(record as never)), truncated: truncatedRecords || request.truncated, rule: rule ? { key: rule.key, version: rule.version } : null };
    try {
      const response = await this.client.postJson({ path: CYCLE_ANALYTICS_PATH, body: request.body });
      const analytics = validateAnalyticsResponse(response, {
        raw: request.body, analysisDate, cycleRecordIds: request.cycleRecordIds, observationIds: request.observationIds, rule: rule?.parameters ?? null,
      });
      const envelope: AnalyticsEnvelope = {
        state: analytics.status === 'GENERATED' ? 'AVAILABLE' : 'WITHHELD',
        reasons: analytics.status === 'GENERATED' ? [] : analytics.limitations,
        engineVersion: analytics.engineVersion,
        analysisDate,
      };
      return { ...base, envelope, analytics };
    } catch (error) {
      const reason = error instanceof IntelligenceResponseError ? 'RESPONSE_REFUSED' : 'SERVICE_UNAVAILABLE';
      this.logger.warn({ msg: 'cycle analytics unavailable', reason, error: error instanceof Error ? error.name : 'unknown' });
      return { ...base, envelope: { state: 'UNAVAILABLE', reasons: [reason], engineVersion: null, analysisDate }, analytics: null };
    }
  }

  /** REP-007: every recorded cycle in order, with computed lengths and exclusion reasons when the service answered. */
  async getHistory(userId: string) {
    const loaded = await this.load(userId);
    const byId = new Map((loaded.analytics?.history ?? []).map((row) => [row.recordId, row]));
    return {
      analytics: loaded.envelope,
      truncated: loaded.truncated,
      cycles: loaded.cycles.map((cycle) => {
        const row = byId.get(cycle.id);
        return {
          ...cycle,
          computed: row
            ? {
                periodLengthDays: row.periodLengthDays, state: row.state, exclusionReason: row.exclusionReason, intervalToNextDays: row.intervalToNextDays,
                intervalSetAside: row.intervalSetAside, recoveredFromOverlap: row.recoveredFromOverlap, linkedObservationCount: row.linkedObservationCount,
              }
            : null,
        };
      }),
    };
  }

  /** REP-003, REP-004, REP-035, REP-043: intervals, variability windows and the rule-sourced flag (inactive without a rule). */
  async getSummary(userId: string) {
    const loaded = await this.load(userId);
    const analytics = loaded.analytics;
    return {
      analytics: loaded.envelope,
      truncated: loaded.truncated,
      dataQuality: analytics?.dataQuality ?? null,
      variability: analytics?.variability ?? [],
      variabilityFlag: analytics
        ? { ...analytics.flag, rule: loaded.rule }
        : { status: 'FLAG_INACTIVE' as const, exceedsThreshold: null, windowCycles: null, maxRangeDays: null, observedRangeDays: null, rule: loaded.rule },
      limitations: analytics?.limitations ?? [],
    };
  }

  /** REP-008, REP-034: cycle-length and period-length trends with their method, sample and exact p-value. */
  async getTrends(userId: string) {
    const loaded = await this.load(userId);
    return {
      analytics: loaded.envelope,
      method: 'THEIL_SEN_MANN_KENDALL_EXACT',
      trends: loaded.analytics?.trends ?? [],
      limitations: loaded.analytics?.limitations ?? [],
    };
  }
}
