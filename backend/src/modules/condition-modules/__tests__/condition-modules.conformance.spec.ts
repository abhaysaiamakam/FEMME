import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const SRC = join(import.meta.dirname, '../../..');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'generated' || name === '__tests__' ? [] : files(path);
    return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
  });
const read = (file: string) => readFileSync(file, 'utf8');
const using = (pattern: RegExp) => files(SRC).filter((file) => pattern.test(read(file))).map((file) => file.slice(SRC.length + 1)).sort();

describe('condition modules own no store and activate nothing (CND-GEN-002, CND-GEN-005)', () => {
  it('never writes: no create, change or delete anywhere in the framework', () => {
    const own = files(join(SRC, 'modules/condition-modules'));
    expect(own.length).toBeGreaterThan(4);
    for (const file of own) {
      expect(read(file), file).not.toMatch(/\.(create|createMany|createManyAndReturn|update|updateMany|upsert|delete|deleteMany)\(|\b(INSERT INTO|UPDATE "|DELETE FROM)\b|\$executeRaw/);
    }
  });

  it('a condition record is created by one service only, from her own requests', () => {
    expect(using(/medicalCondition\.(create|createMany|createManyAndReturn|upsert)\b|INSERT INTO "MedicalCondition"/)).toEqual(['modules/medical-conditions/medical-conditions.service.ts']);
    // the conversational logging service is the third caller (M13.10 wave 3): a diagnosis she states in chat is written only by her second confirm
    expect(using(/\.createCondition\(/)).toEqual([
      // H2: the demonstration loader (H2) writes made-up history through this service directly; the safety check is a route answer shown to a person, and a seeding run shows it to nobody
      'cli/demo-women.ts',
      'modules/ai-logging/ai-drafts.service.ts',
      'modules/medical-conditions/medical-conditions.controller.ts',
      'modules/onboarding/onboarding.controller.ts',
    ]);
  });
});
