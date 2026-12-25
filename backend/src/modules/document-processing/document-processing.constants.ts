
export const DOCUMENT_PROCESSING_QUEUE =
  'femme-document-processing';

export const DOCUMENT_PROCESSING_JOB =
  'process-document-extraction';

export const OUTBOX_DISPATCH_INTERVAL_MS = 1_500;
export const OUTBOX_BATCH_SIZE = 20;
export const OUTBOX_LEASE_MS = 90_000;
export const OUTBOX_MAX_DISPATCH_ATTEMPTS = 12;

export interface DocumentProcessingJobData {
  extractionId: string;
  /** Request ID of the originating HTTP request (log correlation only). */
  correlationId?: string;
}

function parseInteger(
  name: string,
  value: string | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const parsed = value === undefined
    ? fallback
    : Number(value);

  if (
    !Number.isSafeInteger(parsed) ||
    parsed < minimum ||
    parsed > maximum
  ) {
    throw new Error(`${name} has an invalid value`);
  }

  return parsed;
}

export function getRedisConnectionOptions() {
  const host = process.env.REDIS_HOST?.trim() || '127.0.0.1';
  const password = process.env.REDIS_PASSWORD;

  if (!password) {
    throw new Error('REDIS_PASSWORD is not configured');
  }

  return {
    host,
    port: parseInteger(
      'REDIS_PORT',
      process.env.REDIS_PORT,
      6380,
      1,
      65535,
    ),
    db: parseInteger(
      'REDIS_DB',
      process.env.REDIS_DB,
      0,
      0,
      15,
    ),
    password,
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
  };
}
