import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger, Optional, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { Queue } from 'bullmq';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AnalysisRegistry } from './analysis-registry.js';
import { ANALYSIS_RECALCULATION_QUEUE, FINDING_STALE_EVENT, REVISIONED_INPUT_TABLES, UNREVISIONED_INPUT_TABLES } from './findings.constants.js';

export type CounterName =
  | 'finding_written'
  | 'finding_insufficient_data'
  | 'calculation_failed'
  | 'input_changed_retry'
  | 'recalculation_failed'
  | 'recalculation_skipped_not_authorized'
  | 'analysis_not_registered';

/** Aggregates only: counts and ages. Never a user, a record or a finding identifier (OPS-025, OPS-026). */
export interface IntelligenceStatus {
  generatedAt: string;
  findings: { current: number; stale: number; superseded: number };
  oldestStaleAgeSeconds: number | null;
  staleOverOneDay: number;
  outbox: { pending: number; processing: number; deadLettered: number; findingStaleDeadLettered: number; oldestPendingAgeSeconds: number | null };
  recalculationQueue: { waiting: number; active: number; failed: number } | null;
  analyses: { registered: number; findingsOnOutdatedVersion: number };
  missingSupportingRecords: number;
  failedExtractionsLast24h: number;
  /** Sources that do not exist yet are reported as such, never as zero. */
  notYetMeasured: Array<'repeated_ai_errors' | 'model_performance_change'>;
  /** Counts since this process started (per instance). */
  counters: Record<CounterName, number>;
}

const COUNTERS: CounterName[] = [
  'finding_written', 'finding_insufficient_data', 'calculation_failed', 'input_changed_retry',
  'recalculation_failed', 'recalculation_skipped_not_authorized', 'analysis_not_registered',
];

const GAUGE_INTERVAL_MS = (() => {
  const raw = Number(process.env.FINDINGS_METRICS_INTERVAL_MS ?? 60_000);
  return Number.isSafeInteger(raw) && raw >= 0 ? raw : 60_000;
})();

/**
 * Intelligence monitoring (OPS-025, OPS-026, plan D12). Counters and gauges are emitted as structured,
 * content-free log events (`msg: "metric"`) that a collector can alert on; alert rules and dashboards are
 * OPS-027 (M6.5). The same numbers are available to staff as aggregates through the status route.
 */
@Injectable()
export class IntelligenceMetrics implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('IntelligenceMetrics');
  private readonly totals = Object.fromEntries(COUNTERS.map((name) => [name, 0])) as Record<CounterName, number>;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: AnalysisRegistry,
    @Optional() @InjectQueue(ANALYSIS_RECALCULATION_QUEUE) private readonly queue?: Queue,
  ) {}

  onModuleInit(): void {
    if (GAUGE_INTERVAL_MS === 0) return;
    this.timer = setInterval(() => void this.emitGauges().catch(() => undefined), GAUGE_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  count(name: CounterName): void {
    this.totals[name] += 1;
    this.logger.log({ msg: 'metric', type: 'counter', name, value: 1 });
  }

  async emitGauges(): Promise<IntelligenceStatus> {
    const status = await this.snapshot();
    const gauges: Record<string, number> = {
      findings_current: status.findings.current,
      findings_stale: status.findings.stale,
      oldest_stale_age_seconds: status.oldestStaleAgeSeconds ?? 0,
      stale_over_one_day: status.staleOverOneDay,
      outbox_pending: status.outbox.pending,
      outbox_dead_lettered: status.outbox.deadLettered,
      findings_on_outdated_analysis_version: status.analyses.findingsOnOutdatedVersion,
      findings_missing_supporting_records: status.missingSupportingRecords,
      failed_extractions_last_24h: status.failedExtractionsLast24h,
    };
    for (const [name, value] of Object.entries(gauges)) this.logger.log({ msg: 'metric', type: 'gauge', name, value });
    return status;
  }

  async snapshot(): Promise<IntelligenceStatus> {
    const [byStatus, staleTimes, outboxRows, deadStale, versions, missing, failedExtractions, queueCounts] = await Promise.all([
      this.prisma.finding.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.finding.aggregate({ where: { status: 'STALE' }, _min: { staleSince: true } }),
      this.prisma.outboxEvent.groupBy({ by: ['status'], _count: { _all: true }, _min: { createdAt: true } }),
      this.prisma.outboxEvent.count({ where: { type: FINDING_STALE_EVENT, status: 'DEAD' } }),
      this.outdatedVersionCount(),
      this.missingRecordCount(),
      this.prisma.documentExtraction.count({ where: { status: 'FAILED', updatedAt: { gte: new Date(Date.now() - 86_400_000) } } }),
      this.queue?.getJobCounts('waiting', 'active', 'failed').catch(() => null) ?? Promise.resolve(null),
    ]);
    const now = Date.now();
    const count = (status: string) => byStatus.find((row) => row.status === status)?._count._all ?? 0;
    const outbox = (status: string) => outboxRows.find((row) => row.status === status);
    const oldestStale = staleTimes._min.staleSince;
    const staleOverOneDay = await this.prisma.finding.count({ where: { status: 'STALE', staleSince: { lt: new Date(now - 86_400_000) } } });
    const oldestPending = outbox('PENDING')?._min.createdAt;

    return {
      generatedAt: new Date(now).toISOString(),
      findings: { current: count('CURRENT'), stale: count('STALE'), superseded: count('SUPERSEDED') },
      oldestStaleAgeSeconds: oldestStale ? Math.max(0, Math.floor((now - oldestStale.getTime()) / 1000)) : null,
      staleOverOneDay,
      outbox: {
        pending: outbox('PENDING')?._count._all ?? 0,
        processing: outbox('PROCESSING')?._count._all ?? 0,
        deadLettered: outbox('DEAD')?._count._all ?? 0,
        findingStaleDeadLettered: deadStale,
        oldestPendingAgeSeconds: oldestPending ? Math.max(0, Math.floor((now - oldestPending.getTime()) / 1000)) : null,
      },
      recalculationQueue: queueCounts ? { waiting: queueCounts.waiting ?? 0, active: queueCounts.active ?? 0, failed: queueCounts.failed ?? 0 } : null,
      analyses: { registered: this.registry.size, findingsOnOutdatedVersion: versions },
      missingSupportingRecords: missing,
      failedExtractionsLast24h: failedExtractions,
      notYetMeasured: ['repeated_ai_errors', 'model_performance_change'],
      counters: { ...this.totals },
    };
  }

  /** Live findings computed with an analysis version older than the registry's newest (or an analysis no longer registered). */
  private async outdatedVersionCount(): Promise<number> {
    const live = await this.prisma.finding.groupBy({ by: ['analysisKey', 'analysisVersion'], where: { status: { in: ['CURRENT', 'STALE'] } }, _count: { _all: true } });
    return live.reduce((total, row) => {
      const latest = this.registry.latest(row.analysisKey);
      return !latest || latest.version !== row.analysisVersion ? total + row._count._all : total;
    }, 0);
  }

  /** Live findings with an input record that no longer exists (OPS-025 "missing supporting records"). */
  private async missingRecordCount(): Promise<number> {
    const tables = [...REVISIONED_INPUT_TABLES, ...UNREVISIONED_INPUT_TABLES];
    const parts = tables.map(
      (table) => `SELECT fi."findingId" FROM "FindingInput" fi JOIN "Finding" f ON f."id" = fi."findingId"
        WHERE f."status" IN ('CURRENT','STALE') AND fi."recordTable" = '${table}' AND NOT fi."wholeTable"
          AND NOT EXISTS (SELECT 1 FROM "${table}" t WHERE t."id" = fi."recordId")`,
    );
    const rows = await this.prisma.$queryRawUnsafe<Array<{ n: bigint }>>(`SELECT count(DISTINCT "findingId") AS n FROM (${parts.join(' UNION ALL ')}) missing`);
    return Number(rows[0]?.n ?? 0);
  }
}
