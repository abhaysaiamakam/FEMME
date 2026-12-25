import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { asciiDigits } from '../../../ai-safety/ai-language.js';

const run = promisify(execFile);

export interface Phrases {
  version: string;
  languages: Record<string, { voice: string; phrases: string[] }>;
}

/** Words as compared: lower case, ASCII digits, punctuation gone. */
export const words = (text: string): string[] =>
  asciiDigits(text)
    .toLowerCase()
    .replace(/[\p{P}\p{S}]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

/** Word error rate: edits needed to turn what was heard into what was said, over the words said. 0 is perfect. */
export function wordErrorRate(reference: string, heard: string): number {
  const a = words(reference);
  const b = words(heard);
  if (a.length === 0) return b.length === 0 ? 0 : 1;
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length] / a.length;
}

/** The numbers said, and whether every one of them was heard (in any script). */
export function numbersHeard(reference: string, heard: string): { said: number; heard: number } {
  const said = asciiDigits(reference).match(/\d+(?:\.\d+)?/g) ?? [];
  const got = asciiDigits(heard).match(/\d+(?:\.\d+)?/g) ?? [];
  const pool = [...got];
  let found = 0;
  for (const number of said) {
    const at = pool.indexOf(number);
    if (at >= 0) {
      found += 1;
      pool.splice(at, 1);
    }
  }
  return { said: said.length, heard: found };
}

export type Condition = 'clean' | 'noisy' | 'fast';

/** Makes one spoken file with the machine's own voice, then adds the condition. Needs `say` and `ffmpeg` (macOS). */
export async function synthesise(text: string, voice: string, condition: Condition, folder: string, name: string): Promise<string> {
  await mkdir(folder, { recursive: true });
  const spoken = join(folder, `${name}.aiff`);
  const out = join(folder, `${name}-${condition}.wav`);
  await run('say', ['-v', voice, '-r', condition === 'fast' ? '260' : '175', '-o', spoken, '--', text]);
  const common = ['-y', '-loglevel', 'error', '-i', spoken, '-ac', '1', '-ar', '16000'];
  if (condition === 'noisy') {
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', spoken, '-f', 'lavfi', '-i', 'anoisesrc=color=pink:amplitude=0.05:sample_rate=16000', '-filter_complex', '[0:a]aresample=16000[a];[a][1:a]amix=inputs=2:duration=first:normalize=0', '-ac', '1', '-ar', '16000', out]);
  } else {
    await run('ffmpeg', [...common, out]);
  }
  return out;
}

export async function hasTools(): Promise<boolean> {
  try {
    await run('say', ['-v', '?']);
    await run('ffmpeg', ['-version']);
    return true;
  } catch {
    return false;
  }
}
