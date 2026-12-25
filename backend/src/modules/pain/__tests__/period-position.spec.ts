import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { parseConditionPack } from '../../condition-modules/condition-pack.js';
import { PAIN_ANALYSES } from '../pain-monthly.analysis.js';
import { periodPosition } from '../period-position.js';

describe('during a period (M10.6, D4)', () => {
  const periods = [{ start: '2026-01-01', end: '2026-01-05' }, { start: '2026-02-01', end: null }, { start: '2026-03-01', end: '2026-03-02' }];

  it('says during on every day of a period with an end, and on the first day of one without', () => {
    for (const day of ['2026-01-01', '2026-01-05', '2026-02-01', '2026-03-02']) expect(periodPosition(day, periods), day).toBe('DURING');
  });

  it('says outside only after a period with an end and before a later one', () => {
    expect(periodPosition('2026-01-06', periods)).toBe('OUTSIDE');
    expect(periodPosition('2026-01-31', periods)).toBe('OUTSIDE');
  });

  it('otherwise says unknown', () => {
    for (const day of [null, '2025-12-31', '2026-02-02', '2026-02-28', '2026-03-03', '2026-06-01']) expect(periodPosition(day, periods), String(day)).toBe('UNKNOWN');
    expect(periodPosition('2026-01-10', [])).toBe('UNKNOWN');
  });

  it('takes the period just before the day, whatever order they come in', () => {
    expect(periodPosition('2026-02-10', [periods[2], periods[0], periods[1]])).toBe('UNKNOWN');
    expect(periodPosition('2026-01-10', [periods[2], periods[1], periods[0]])).toBe('OUTSIDE');
  });

  it('reads both draft packs as drafts', () => {
    for (const [number, key] of [['6', 'endometriosis'], ['7', 'adenomyosis']]) {
      const file = join(import.meta.dirname, `../../../../../docs/clinical-governance/M10.${number}-${key}-pack.draft.json`);
      expect(parseConditionPack(JSON.parse(readFileSync(file, 'utf8')))).toMatchObject({ ok: true, pack: { moduleKey: key, status: 'DRAFT', signOff: null } });
    }
  });
});

describe('what the pain summaries read (D3)', () => {
  it('asks for the daily impact and never for the answers only she can read, nor for daily bleeding', async () => {
    for (const build of Object.values(PAIN_ANALYSES)) {
      const read: Array<[string, readonly string[] | undefined]> = [];
      await build().collect(
        { readRecord: async () => null, readTable: async (table, options) => (read.push([table, options?.columns]), { table, fingerprint: 'x', rows: [] }) },
        { findingType: 'x', subjectKey: '' },
      );
      expect(Object.fromEntries(read).PainDetail).toEqual(['id', 'symptomEntryId', 'dailyImpact']);
      expect(read.map(([table]) => table).sort()).toEqual(['CycleRecord', 'PainDetail', 'SymptomEntry']);
      expect(read.every(([, columns]) => columns && columns.length > 0)).toBe(true);
    }
  });
});
