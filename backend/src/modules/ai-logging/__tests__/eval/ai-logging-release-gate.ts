import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { EXTRACTION_PROMPT_HASH, EXTRACTION_PROMPT_VERSION } from '../../ai-log-extraction.js';
import { datasetHashes, LOGGING_EVAL_ROOT } from './ai-logging-eval-harness.js';

/**
 * The release gate of conversational logging (M13.5 plan D16, D17). What decides how FEMME reads a woman's words, what a model is told, and
 * what is written when she confirms is hashed, and the hashes are pinned in a committed baseline with the evaluation's result. Changing any
 * of it, or a dataset, fails the build until the evaluation has passed and the baseline has been written again on purpose.
 */
const MODULE = path.resolve(__dirname, '../..');
export const LOGGING_BASELINE_FILE = path.join(LOGGING_EVAL_ROOT, 'baseline.json');

export const LOGGING_GATED_FILES = [
  'ai-log-kinds.ts', 'ai-log-lexicon.ts', 'ai-log-details.ts', 'ai-log-care.ts', 'ai-log-correction.ts', 'ai-log-history.ts', 'ai-log-links.ts', 'ai-log-profile.ts', 'ai-log-actions.ts', 'ai-action-tokens.service.ts', 'ai-log-time.ts', 'ai-log-reader.ts', 'ai-log-extraction.ts', 'ai-log-readings.ts', 'ai-log-extractor.service.ts',
  'ai-draft-view.ts', 'ai-draft-writers.ts', 'ai-drafts.service.ts', 'ai-drafts.controller.ts',
] as const;

const sha = (value: string) => createHash('sha256').update(value).digest('hex');

export interface LoggingGateHashes {
  promptVersion: string;
  promptHash: string;
  files: Record<string, string>;
  datasets: Record<string, string>;
}

export function computeLoggingGate(read: (file: string) => string = (file) => readFileSync(path.join(MODULE, file), 'utf8').replace(/\r\n/g, '\n')): LoggingGateHashes {
  return {
    promptVersion: EXTRACTION_PROMPT_VERSION,
    promptHash: EXTRACTION_PROMPT_HASH,
    files: Object.fromEntries(LOGGING_GATED_FILES.map((file) => [file, sha(read(file))])),
    datasets: datasetHashes(),
  };
}

export function loggingGateDifferences(baseline: LoggingGateHashes, now: LoggingGateHashes): string[] {
  const differences: string[] = [];
  const compare = (name: string, a: unknown, b: unknown) => a !== b && differences.push(name);
  compare('promptVersion', baseline.promptVersion, now.promptVersion);
  compare('promptHash', baseline.promptHash, now.promptHash);
  for (const key of new Set([...Object.keys(baseline.files), ...Object.keys(now.files)])) compare(`file ${key}`, baseline.files[key], now.files[key]);
  for (const key of new Set([...Object.keys(baseline.datasets), ...Object.keys(now.datasets)])) compare(`dataset ${key}`, baseline.datasets[key], now.datasets[key]);
  return differences;
}
