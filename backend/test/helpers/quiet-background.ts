import type { INestApplication, Type } from '@nestjs/common';
import type { WorkerHost } from '@nestjs/bullmq';

import { AiRetentionProcessor } from '../../src/modules/ai-platform/ai-retention.processor.js';
import { CheckInPlannerProcessor } from '../../src/modules/check-ins/check-in-planner.processor.js';
import { DeletionProcessor } from '../../src/modules/data-rights/deletion/deletion.processor.js';
import { ExportProcessor } from '../../src/modules/data-rights/export/export.processor.js';
import { RetentionProcessor } from '../../src/modules/data-rights/retention/retention.processor.js';
import { DocumentExtractionProcessor } from '../../src/modules/document-processing/document-extraction.processor.js';
import { AnalysisRecalculationProcessor } from '../../src/modules/findings/analysis-recalculation.processor.js';
import { GovernanceReminderProcessor } from '../../src/modules/governance/governance-reminder.processor.js';
import { ReminderPlannerProcessor } from '../../src/modules/medication-reminders/reminder-planner.processor.js';
import { NotificationDispatchProcessor } from '../../src/modules/notifications/notification-dispatch.processor.js';

/** Workers that run on a timer and add rows for any account that is due. */
export const PLANNERS: Array<Type<WorkerHost>> = [CheckInPlannerProcessor, ReminderPlannerProcessor];

export const ALL_WORKERS: Array<Type<WorkerHost>> = [
  ...PLANNERS, DeletionProcessor, ExportProcessor, RetentionProcessor, AiRetentionProcessor, DocumentExtractionProcessor, AnalysisRecalculationProcessor, GovernanceReminderProcessor, NotificationDispatchProcessor,
];

/**
 * Runs `work` while this application's background workers take no job, so that a test which counts rows counts only what
 * it did itself. Waits for a job already running to finish. Other jobs wait in their queue and run afterwards.
 */
export async function whileQuiet<T>(app: INestApplication, processors: Array<Type<WorkerHost>>, work: () => Promise<T>): Promise<T> {
  const workers = processors.map((processor) => app.get(processor).worker);
  await Promise.all(workers.map((worker) => worker.pause()));
  try {
    return await work();
  } finally {
    for (const worker of workers) void worker.resume();
  }
}
