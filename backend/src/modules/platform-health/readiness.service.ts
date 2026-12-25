import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { DocumentProcessingHealth } from '../document-processing/document-processing.health.js';
import { PrivateStorageHealth } from '../private-storage/private-storage.health.js';
import { IntelligenceHealth } from './intelligence-health.js';

export type DependencyName =
  | 'database'
  | 'redis'
  | 'queue'
  | 'storage'
  | 'intelligence';
export type DependencyState = 'up' | 'down';
export type ReadinessStatus = 'ok' | 'degraded' | 'unavailable';

export interface ReadinessReport {
  status: ReadinessStatus;
  checks: Record<DependencyName, DependencyState>;
}

/**
 * Required dependencies gate readiness: without them the API cannot serve
 * health records safely. The intelligence service is reported but does not
 * gate readiness: document extraction degrades to queued retries, and the
 * rest of the platform must stay available without it (INT-040/INT-041).
 */
export const REQUIRED_DEPENDENCIES: readonly DependencyName[] = [
  'database',
  'redis',
  'queue',
  'storage',
];

const DEFAULT_TIMEOUT_MS = 2_000;

export function resolveHealthTimeoutMs(
  raw: string | undefined = process.env.HEALTH_CHECK_TIMEOUT_MS,
): number {
  const value = raw === undefined ? DEFAULT_TIMEOUT_MS : Number(raw);

  return Number.isInteger(value) && value >= 100 && value <= 10_000
    ? value
    : DEFAULT_TIMEOUT_MS;
}

@Injectable()
export class ReadinessService {
  private readonly logger = new Logger(ReadinessService.name);
  private readonly lastState = new Map<DependencyName, DependencyState>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly documentProcessingHealth: DocumentProcessingHealth,
    private readonly intelligenceHealth: IntelligenceHealth,
    private readonly storageHealth: PrivateStorageHealth,
  ) {}

  async check(): Promise<ReadinessReport> {
    const timeoutMs = resolveHealthTimeoutMs();

    const probes: Record<DependencyName, (signal: AbortSignal) => Promise<unknown>> = {
      database: () => this.prisma.$queryRaw`SELECT 1`,
      redis: () => this.documentProcessingHealth.checkRedis(),
      queue: () => this.documentProcessingHealth.checkWorker(),
      storage: () => this.storageHealth.check(),
      intelligence: (signal) => this.intelligenceHealth.check(signal),
    };

    const names = Object.keys(probes) as DependencyName[];

    const states = await Promise.all(
      names.map((name) => this.runProbe(name, probes[name], timeoutMs)),
    );

    const checks = Object.fromEntries(
      names.map((name, index) => [name, states[index]]),
    ) as Record<DependencyName, DependencyState>;

    const requiredDown = REQUIRED_DEPENDENCIES.some(
      (name) => checks[name] === 'down',
    );
    const anyDown = names.some((name) => checks[name] === 'down');

    return {
      status: requiredDown ? 'unavailable' : anyDown ? 'degraded' : 'ok',
      checks,
    };
  }

  private async runProbe(
    name: DependencyName,
    probe: (signal: AbortSignal) => Promise<unknown>,
    timeoutMs: number,
  ): Promise<DependencyState> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error('HEALTH_CHECK_TIMEOUT'));
      }, timeoutMs);
    });

    let state: DependencyState;
    let failure: unknown;

    try {
      await Promise.race([probe(controller.signal), timeout]);
      state = 'up';
    } catch (error) {
      state = 'down';
      failure = error;
    } finally {
      clearTimeout(timer);
    }

    // Log transitions only, so frequent probes do not flood the logs.
    const previous = this.lastState.get(name);

    if (previous !== state) {
      this.lastState.set(name, state);

      if (state === 'down') {
        this.logger.warn({
          msg: 'dependency unavailable',
          dependency: name,
          required: REQUIRED_DEPENDENCIES.includes(name),
          err: failure,
        });
      } else if (previous === 'down') {
        this.logger.log({ msg: 'dependency recovered', dependency: name });
      }
    }

    return state;
  }
}
