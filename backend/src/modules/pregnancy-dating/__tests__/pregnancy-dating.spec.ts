import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { PREGNANCY_DATING_RULES, RULE_SOURCES, rulesMarker } from '../pregnancy-dating-rules.js';
import { datingProblem, daysBetween, governingEntry, type DatingBasis } from '../pregnancy-dating-validation.js';

const TODAY = '2026-12-18';
const minus = (days: number) => new Date(Date.parse(`${TODAY}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
const plus = (days: number) => minus(-days);

describe('the draft dating rules (M12.2, D3, AC2)', () => {
  it('are marked draft and not clinically reviewed, in the file and in what every response carries', () => {
    expect(PREGNANCY_DATING_RULES.status).toBe('DRAFT');
    expect(PREGNANCY_DATING_RULES.reviewed).toBe(false);
    expect(rulesMarker()).toMatchObject({ status: 'DRAFT', reviewed: false });
    expect(rulesMarker().notice).toMatch(/not clinically reviewed/i);
    expect(rulesMarker().notice).toMatch(/clinician's dating comes first/i);
  });

  it('give every value a known source, and claim no source page was read until one has been', () => {
    for (const [name, rule] of Object.entries(PREGNANCY_DATING_RULES.values)) {
      expect(Object.hasOwn(RULE_SOURCES, rule.source), name).toBe(true);
    }
    for (const source of Object.values(RULE_SOURCES)) expect(source.pageRead, source.title).toBe(false);
    // an engineering limit is declared as one, never given a clinical source
    for (const key of ['implausibleFromDay', 'dueDateDaysBeforeToday', 'maxEntriesPerPregnancy'] as const) expect(PREGNANCY_DATING_RULES.values[key].source).toBe('ENGINEERING');
  });

  it('hold the values the sources give', () => {
    const v = PREGNANCY_DATING_RULES.values;
    expect([v.gestationDaysFromLastPeriod.value, v.gestationDaysFromFertilisation.value]).toEqual([280, 266]);
    expect([v.secondTrimesterFromDay.value, v.thirdTrimesterFromDay.value, v.beyondUsualFromDay.value]).toEqual([91, 196, 294]);
    // trimesters begin on week 13 and week 28; the usual length ends at 42 weeks 0 days
    expect([91 / 7, 196 / 7, 294 / 7]).toEqual([13, 28, 42]);
    expect(v.discrepancyBands.value.map((band) => band.moreThanDays)).toEqual([5, 7, 7, 10, 14, 21]);
  });

  it('carry no clinical number anywhere else in the module', () => {
    const dir = join(import.meta.dirname, '..');
    for (const name of readdirSync(dir).filter((file) => file.endsWith('.ts') && file !== 'pregnancy-dating-rules.ts' && !statSync(join(dir, file)).isDirectory())) {
      const text = readFileSync(join(dir, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      expect(text, name).not.toMatch(/\b(280|266|294|308|91|196)\b/);
    }
  });
});

describe('what is refused, and why (M12.2 AC5)', () => {
  const entry = (basis: DatingBasis, basisDate: string, ageDays: number | null = null) => ({ basis, basisDate, ageDays });

  it('accepts a last period, a scan, a transfer and a due date that make sense today', () => {
    expect(datingProblem(entry('LAST_PERIOD', minus(70)), TODAY)).toBeNull();
    expect(datingProblem(entry('ULTRASOUND', minus(10), 62), TODAY)).toBeNull();
    expect(datingProblem(entry('IVF_TRANSFER', minus(30), 5), TODAY)).toBeNull();
    expect(datingProblem(entry('CLINICIAN_DUE_DATE', plus(120)), TODAY)).toBeNull();
  });

  it('refuses a date in the future and an age on a basis that takes none, or none on one that needs it', () => {
    expect(datingProblem(entry('LAST_PERIOD', plus(1)), TODAY)).toBe('DATE_IN_FUTURE');
    expect(datingProblem(entry('ULTRASOUND', plus(1), 60), TODAY)).toBe('DATE_IN_FUTURE');
    expect(datingProblem(entry('LAST_PERIOD', minus(10), 5), TODAY)).toBe('AGE_NOT_ALLOWED');
    expect(datingProblem(entry('CLINICIAN_DUE_DATE', plus(10), 5), TODAY)).toBe('AGE_NOT_ALLOWED');
    expect(datingProblem(entry('ULTRASOUND', minus(10)), TODAY)).toBe('AGE_REQUIRED');
    expect(datingProblem(entry('IVF_TRANSFER', minus(10)), TODAY)).toBe('AGE_REQUIRED');
  });

  it('refuses an embryo age that is not accepted, and a scan age that cannot be', () => {
    expect(datingProblem(entry('IVF_TRANSFER', minus(10), 2), TODAY)).toBe('EMBRYO_AGE_NOT_ACCEPTED');
    expect(datingProblem(entry('IVF_TRANSFER', minus(10), 8), TODAY)).toBe('EMBRYO_AGE_NOT_ACCEPTED');
    expect(datingProblem(entry('ULTRASOUND', minus(1), 309), TODAY)).toBe('AGE_OUT_OF_RANGE');
  });

  it('refuses dating that would make an ongoing pregnancy longer than the limit, exactly at it', () => {
    // 307 days is allowed; 308 is not (44 weeks)
    expect(datingProblem(entry('LAST_PERIOD', minus(307)), TODAY)).toBeNull();
    expect(datingProblem(entry('LAST_PERIOD', minus(308)), TODAY)).toBe('DATE_TOO_FAR_BACK');
    expect(datingProblem(entry('ULTRASOUND', minus(200), 108), TODAY)).toBe('DATE_TOO_FAR_BACK');
    expect(datingProblem(entry('ULTRASOUND', minus(200), 107), TODAY)).toBeNull();
    // a transfer: day 0 of the pregnancy is 14 days before fertilisation, so a day-5 transfer 289 days ago is day 308
    expect(datingProblem(entry('IVF_TRANSFER', minus(289), 5), TODAY)).toBe('DATE_TOO_FAR_BACK');
    expect(datingProblem(entry('IVF_TRANSFER', minus(288), 5), TODAY)).toBeNull();
  });

  it('bounds a clinician due date: not long past for an ongoing pregnancy, not further ahead than a pregnancy lasts', () => {
    expect(datingProblem(entry('CLINICIAN_DUE_DATE', minus(28)), TODAY)).toBeNull();
    expect(datingProblem(entry('CLINICIAN_DUE_DATE', minus(29)), TODAY)).toBe('DUE_DATE_TOO_EARLY');
    // as far ahead as a pregnancy lasts (day 0 is today), not further
    expect(datingProblem(entry('CLINICIAN_DUE_DATE', plus(280)), TODAY)).toBeNull();
    expect(datingProblem(entry('CLINICIAN_DUE_DATE', plus(281)), TODAY)).toBe('DUE_DATE_TOO_LATE');
  });

  it('counts days across leap years and month ends', () => {
    expect(daysBetween('2024-02-28', '2024-03-01')).toBe(2);
    expect(daysBetween('2025-02-28', '2025-03-01')).toBe(1);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
  });
});

describe('which entry governs (M12.2, D4, AC3)', () => {
  const e = (id: string, basis: DatingBasis, createdAt: string) => ({ id, basis, createdAt });

  it('is none without entries, and her latest entry when no clinician date exists', () => {
    expect(governingEntry([])).toBeNull();
    const entries = [e('a', 'LAST_PERIOD', '2026-01-01T00:00:00Z'), e('b', 'ULTRASOUND', '2026-02-01T00:00:00Z'), e('c', 'LAST_PERIOD', '2026-01-15T00:00:00Z')];
    expect(governingEntry(entries)!.id).toBe('b');
  });

  it('is a clinician due date whenever one exists, however old, and the latest of them', () => {
    const entries = [e('a', 'CLINICIAN_DUE_DATE', '2026-01-01T00:00:00Z'), e('b', 'ULTRASOUND', '2026-03-01T00:00:00Z'), e('c', 'CLINICIAN_DUE_DATE', '2026-02-01T00:00:00Z'), e('d', 'LAST_PERIOD', '2026-04-01T00:00:00Z')];
    expect(governingEntry(entries)!.id).toBe('c');
  });

  it('breaks a tie the same way every time', () => {
    const t = '2026-02-01T00:00:00Z';
    expect(governingEntry([e('a', 'LAST_PERIOD', t), e('b', 'LAST_PERIOD', t)])!.id).toBe(governingEntry([e('b', 'LAST_PERIOD', t), e('a', 'LAST_PERIOD', t)])!.id);
  });
});

describe('who may write a dating entry (M12.2, AC1)', () => {
  const SRC = join(import.meta.dirname, '..', '..', '..');
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (['generated', '__tests__', 'node_modules'].includes(name)) return [];
    return statSync(path).isDirectory() ? walk(path) : name.endsWith('.ts') ? [path] : [];
  });

  it('is written only by her request through the dating service: no job, listener or other module', () => {
    const writes = /pregnancyDating\s*\.\s*(create|createMany|update|updateMany|upsert|delete|deleteMany)\b|INSERT\s+INTO\s+"PregnancyDating"|UPDATE\s+"PregnancyDating"|DELETE\s+FROM\s+"PregnancyDating"/;
    const writers = walk(SRC).filter((path) => writes.test(readFileSync(path, 'utf8'))).map((path) => path.slice(SRC.length));
    expect(writers).toEqual(['/modules/pregnancy-dating/pregnancy-dating.service.ts']);
  });

  it('writes her milestones only through the milestone service, and no code outside it', () => {
    const writes = /pregnancyMilestone\s*\.\s*(create|createMany|update|updateMany|upsert|delete|deleteMany)\b|INSERT\s+INTO\s+"PregnancyMilestone"|UPDATE\s+"PregnancyMilestone"|DELETE\s+FROM\s+"PregnancyMilestone"/;
    const writers = walk(SRC).filter((path) => writes.test(readFileSync(path, 'utf8'))).map((path) => path.slice(SRC.length));
    expect(writers).toEqual(['/modules/pregnancy-dating/pregnancy-milestones.service.ts']);
  });

  it('writes the body log only through its own service, and the journal view only reads dates', () => {
    const writes = /pregnancyBodyChange\s*\.\s*(create|createMany|update|updateMany|upsert|delete|deleteMany)\b|INSERT\s+INTO\s+"PregnancyBodyChange"|UPDATE\s+"PregnancyBodyChange"|DELETE\s+FROM\s+"PregnancyBodyChange"/;
    const writers = walk(SRC).filter((path) => writes.test(readFileSync(path, 'utf8'))).map((path) => path.slice(SRC.length));
    expect(writers).toEqual(['/modules/pregnancy-dating/pregnancy-body-changes.service.ts']);
    // the journal view reads no table of her journal itself: it asks the journal for dates, and writes nothing
    const journal = readFileSync(join(SRC, 'modules', 'pregnancy-dating', 'pregnancy-journal.service.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(journal).not.toMatch(/journalEntry|content\s*:|\.create\(|\.update\(|\.delete|\.upsert\(/);
    // and the journal's own method selects no words
    const own = readFileSync(join(SRC, 'modules', 'wellbeing', 'journal.service.ts'), 'utf8');
    const method = own.slice(own.indexOf('async datesBetween'), own.indexOf('async get(actorId'));
    expect(method).not.toMatch(/content/);
  });

  it('works the summary out with no write at all: the summary code touches no write method and no clock of its own', () => {
    const summary = readFileSync(join(SRC, 'modules', 'pregnancy-dating', 'pregnancy-dating-summary.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(summary).not.toMatch(/prisma|\.create\(|\.update\(|\.delete|Date\.now|new Date\(\)|process\.env/);
  });

  it('never reads her life stage, and is read by nothing that decides what she may do', () => {
    for (const name of ['pregnancy-dating.service.ts', 'pregnancy-dating-validation.ts', 'pregnancy-dating-rules.ts']) {
      expect(readFileSync(join(SRC, 'modules', 'pregnancy-dating', name), 'utf8'), name).not.toMatch(/lifeStage|LifeStage|life-stage/);
    }
    const readers = walk(SRC).filter((path) => /pregnancyDating\b|PregnancyDatingService|pregnancy-dating\.service/.test(readFileSync(path, 'utf8')) && !path.includes('/modules/pregnancy-dating/')).map((path) => path.slice(SRC.length)).sort();
    // M13.2: the AI context's pregnancy contributor reads the week and due date to tell FEMME AI; it decides nothing about what she may do
    // M13.10: a confirmed conversational dating (two confirms) is written through this service; it reads nothing and decides nothing
    // the Today view shows her week and due date; it decides nothing about what she may do
    // the summary she takes to a doctor prints her week and due date; it decides nothing about what she may do
    expect(readers).toEqual(['/modules/ai-logging/ai-drafts.service.ts', '/modules/ai-orchestrator/ai-contributors.ts', '/modules/health-records/health-record-registry.ts', '/modules/idempotency/idempotency.service.ts', '/modules/reports/report-assembly.service.ts', '/modules/today/today.service.ts']);
  });
});
