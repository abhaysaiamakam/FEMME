import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

describe('who reads daily bleeding (M7.4: no analysis until a later decision)', () => {
  it('is only its own module, idempotent retries, her calendar and her timeline', () => {
    const src = join(import.meta.dirname, '../../..');
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return name === 'generated' || name === '__tests__' ? [] : files(path);
        return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
      });
    const access = /\.bleedingDay\.|['"]BleedingDay['"]/;
    const readers = files(src)
      .filter((file) => access.test(readFileSync(file, 'utf8')))
      .map((file) => file.slice(src.length + 1))
      .filter((file) => !file.startsWith('modules/bleeding-days/'))
      .sort();
    expect(readers).toEqual([
      // M13.5: the one file that names the tables a confirmed draft becomes; it reads nothing (the confirm path is in ai-drafts.service)
      'modules/ai-logging/ai-draft-writers.ts',
      // M13.9: the condition-journey summary of her daily bleeding for FEMME AI names the table in the references it gives; it reads nothing itself (the rows come from this module's own service, read as the owner, only when her reproductive kind is in use)
      'modules/ai-orchestrator/ai-journey.ts',
      'modules/cycle-calendar/cycle-calendar.service.ts',
      'modules/health-timeline/health-timeline.query.ts',
      'modules/idempotency/idempotency.service.ts',
    ]);
  });
});
