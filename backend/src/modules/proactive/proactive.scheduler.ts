import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';

import { ProactiveInsightsService } from './insights.service.js';
import { ProactiveLearningService } from './learning.service.js';
import { ProactiveEngine } from './engine.js';
import { POLICY } from './policy/config.js';
import { inWindow, localDay } from './policy/caps.js';
import { ProactiveStore } from './proactive-store.js';
import { WINDOWS } from './settings.js';

export const PROACTIVE_QUEUE = 'proactive';
const TICK_EVERY_MS = 3_600_000;
const SWEEP_EVERY_MS = 300_000;
const PAGE = 200;
const MAX_PAGES = 50;
/** More waiting than this and the tick does not add to the pile (backpressure, D25). */
const MAX_WAITING = 5_000;

interface WomanJob { userId: string; runId: string; at: string }

/**
 * Scheduling for the proactive engine (M14.4 stage D; D25, D26, PRO-057, PRO-058).
 * - **tick**, hourly with a fixed id: for each woman who switched the master switch on and whose own local hour is in her chosen window, one job
 *   whose id is her and her local date, so retries, a second process and the next hour make no second one. Bounded pages; backpressure when
 *   the queue is long; one run record, counts only.
 * - **woman**: one pass of the engine for one woman; a failure is one failed count and never stops another woman.
 * - **sweep**, every five minutes: asks again of every item still shown whether what it rests on holds, only for women who have one, so a
 *   finding that went stale or a record she edited takes its item back within minutes.
 * Off while the application is under test unless asked for, so tests control when anything runs.
 */
@Processor(PROACTIVE_QUEUE, { concurrency: 4 })
export class ProactiveProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(ProactiveProcessor.name);

  constructor(
    private readonly engine: ProactiveEngine,
    private readonly store: ProactiveStore,
    private readonly learning: ProactiveLearningService,
    private readonly insights: ProactiveInsightsService,
    @InjectQueue(PROACTIVE_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    if (process.env.NODE_ENV === 'test' && process.env.FEMME_PROACTIVE_SCHEDULER !== 'on') return;
    await this.queue.upsertJobScheduler('tick', { every: TICK_EVERY_MS }, { name: 'tick', opts: { removeOnComplete: 10, removeOnFail: 50 } });
    await this.queue.upsertJobScheduler('insights', { every: 86_400_000 }, { name: 'insights', opts: { removeOnComplete: 10, removeOnFail: 50 } });
    await this.queue.upsertJobScheduler('sweep', { every: SWEEP_EVERY_MS }, { name: 'sweep', opts: { removeOnComplete: 10, removeOnFail: 50 } });
  }

  async process(job: Job): Promise<unknown> {
    if (job.name === 'tick') return this.tick(new Date());
    if (job.name === 'sweep') return this.sweep(new Date());
    if (job.name === 'woman') return this.woman(job.data as WomanJob);
    // the daily aggregates for the personalisation evaluation's trend; a failure here changes nothing else
    if (job.name === 'insights') return this.insights.snapshot().catch(() => ({ rows: -1 }));
    return null;
  }

  /** Queues the women whose window it is now. Exposed for tests and for the first pass after a deploy. */
  async tick(now: Date): Promise<{ runId: string; queued: number; considered: number; skipped: number }> {
    const run = await this.store.startRun(POLICY.version);
    let after = '';
    let queued = 0;
    let considered = 0;
    let skipped = 0;
    let status: 'OK' | 'PARTIAL' | 'ABORTED' = 'OK';
    for (let page = 0; page < MAX_PAGES; page += 1) {
      if ((await this.queue.getWaitingCount()) > MAX_WAITING) { status = 'PARTIAL'; skipped += 1; break; }
      const women = await this.store.womenOptedIn(after, PAGE);
      if (women.length === 0) break;
      for (const woman of women) {
        after = woman.userId;
        considered += 1;
        const window = WINDOWS[woman.window ?? 'MORNING'] ?? WINDOWS.MORNING;
        if (!inWindow(now, woman.timeZone, POLICY, window)) { skipped += 1; continue; }
        await this.queue.add('woman', { userId: woman.userId, runId: run.id, at: now.toISOString() } satisfies WomanJob, {
          jobId: `proactive-woman-${woman.userId}-${localDay(now, woman.timeZone)}`, attempts: 2, backoff: { type: 'exponential', delay: 60_000 }, removeOnComplete: 2_000, removeOnFail: 500,
        });
        queued += 1;
      }
      if (women.length < PAGE) break;
    }
    await this.store.markRun(run.id, queued, status);
    this.logger.log({ msg: 'proactive tick', considered, queued, skipped });
    return { runId: run.id, queued, considered, skipped };
  }

  /** One woman's pass: counts go to the run, nothing else is logged about her. */
  async woman(data: WomanJob): Promise<void> {
    try {
      const counts = await this.engine.runForWoman(data.userId, new Date(data.at));
      // D28: what she reads and when may move her window, within the stability rule; never stops the pass
      if (!counts.skipped) await this.learning.learnFor(data.userId, new Date(data.at)).catch(() => undefined);
      await this.store.bumpRun(data.runId, { created: counts.created, held: counts.held, suppressed: counts.suppressed, withdrawn: counts.withdrawn, failed: counts.providerFailures, skipped: counts.skipped ? 1 : 0 });
    } catch (error) {
      await this.store.bumpRun(data.runId, { failed: 1 });
      this.logger.warn({ msg: 'proactive pass failed', error: error instanceof Error ? error.name : 'unknown' });
      throw error;
    }
  }

  /** Takes back what no longer stands, for every woman who has something shown. One failing never stops the others. */
  async sweep(now: Date): Promise<{ women: number; withdrawn: number; failed: number }> {
    const result = { women: 0, withdrawn: 0, failed: 0 };
    let after = '';
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const ids = await this.store.womenWithActiveItems(after, PAGE);
      if (ids.length === 0) break;
      for (const userId of ids) {
        after = userId;
        result.women += 1;
        try {
          result.withdrawn += await this.engine.revalidate(userId, now);
        } catch {
          result.failed += 1;
        }
      }
      if (ids.length < PAGE) break;
    }
    return result;
  }
}
