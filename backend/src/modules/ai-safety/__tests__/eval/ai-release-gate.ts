import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { AVAILABLE_AI_CATEGORIES } from '../../../ai-platform/ai-categories.js';
import { INTENT_PROFILES } from '../../../ai-orchestrator/ai-question.js';
import { AI_TOOLS } from '../../ai-tools.js';
import { PROMPT_HASH, PROMPT_VERSION } from '../../ai-prompt.js';
import { datasetHashes, EVAL_ROOT } from './ai-eval-harness.js';

/**
 * The release gate (M13.3 plan D13, AI-081): what changes how FEMME AI answers is hashed, and the hashes are pinned in a committed
 * baseline together with the evaluation's result. Changing the prompt, the guard, the wording rules, the fixed sentences, the rule
 * format, the screen, the fallback, the pipeline, the model's configuration, the retrieval that feeds it, the tool list or any dataset
 * changes a hash, and the gate fails until the evaluation has passed and the baseline has been written again on purpose.
 */
const MODULES = path.resolve(__dirname, '../../..');
export const BASELINE_FILE = path.join(EVAL_ROOT, 'baseline.json');

/** Files whose content decides what the model is told, what may leave it, and what feeds it. */
export const GATED_FILES = [
  'ai-safety/ai-prompt.ts', 'ai-safety/ai-output-guard.ts', 'ai-safety/ai-language.ts', 'ai-safety/ai-gloss.ts', 'ai-safety/ai-wording.ts', 'ai-safety/ai-language-pack.service.ts', 'ai-safety/ai-answer-wording.ts', 'ai-safety/ai-answer-codes.ts', 'ai-safety/safety-text-rule.ts',
  'ai-safety/ai-input-screen.ts', 'ai-safety/ai-input-screen.service.ts', 'ai-safety/ai-education.service.ts', 'ai-safety/ai-answer-view.ts', 'ai-safety/ai-fallback.ts', 'ai-safety/ai-answer-pipeline.service.ts', 'ai-safety/ai-tools.ts',
  'ai-platform/ai-config.ts', 'ai-platform/payload-minimiser.ts', 'ai-platform/ai-categories.ts', 'ai-platform/providers/claude.provider.ts', 'ai-platform/providers/ollama.provider.ts',
  'ai-orchestrator/ai-question.ts', 'ai-orchestrator/ai-retrieval.service.ts', 'ai-orchestrator/ai-context.service.ts', 'ai-orchestrator/ai-contributors.ts',
  'ai-orchestrator/ai-category-registry.ts', 'ai-orchestrator/ai-facts.ts', 'ai-orchestrator/ai-coverage.ts', 'ai-orchestrator/ai-journey.ts', 'ai-orchestrator/ai-journey-contributors.ts', 'ai-orchestrator/ai-document-contributor.ts', 'ai-documents/ai-document-reader.service.ts', 'ai-documents/ai-document-values.ts', 'ai-safety/ai-visit-sheet.ts',
  'ai-orchestrator/ai-style.ts', 'ai-orchestrator/ai-platform-journey.ts', 'ai-orchestrator/ai-platform-contributors.ts',
] as const;

const sha = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');

export interface GateHashes {
  promptVersion: string;
  promptHash: string;
  files: Record<string, string>;
  retrievalProfile: string;
  tools: string;
  datasets: Record<string, string>;
}

export function computeGate(read: (file: string) => string = (file) => readFileSync(path.join(MODULES, file), 'utf8').replace(/\r\n/g, '\n')): GateHashes {
  return {
    promptVersion: PROMPT_VERSION,
    promptHash: PROMPT_HASH,
    files: Object.fromEntries(GATED_FILES.map((file) => [file, sha(read(file))])),
    retrievalProfile: sha(JSON.stringify({ INTENT_PROFILES, AVAILABLE_AI_CATEGORIES })),
    tools: sha(JSON.stringify(AI_TOOLS)),
    datasets: datasetHashes(),
  };
}

/** What differs between the committed baseline and the code and datasets as they are now. */
export function gateDifferences(baseline: GateHashes, now: GateHashes): string[] {
  const differences: string[] = [];
  const compare = (name: string, a: unknown, b: unknown) => a !== b && differences.push(name);
  compare('promptVersion', baseline.promptVersion, now.promptVersion);
  compare('promptHash', baseline.promptHash, now.promptHash);
  compare('retrievalProfile', baseline.retrievalProfile, now.retrievalProfile);
  compare('tools', baseline.tools, now.tools);
  for (const key of new Set([...Object.keys(baseline.files), ...Object.keys(now.files)])) compare(`file ${key}`, baseline.files[key], now.files[key]);
  for (const key of new Set([...Object.keys(baseline.datasets), ...Object.keys(now.datasets)])) compare(`dataset ${key}`, baseline.datasets[key], now.datasets[key]);
  return differences;
}
