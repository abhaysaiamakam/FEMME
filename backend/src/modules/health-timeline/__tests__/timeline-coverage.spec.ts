import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { HEALTH_RECORD_TABLES } from '../../health-records/health-record-registry.js';
import { NOT_ON_THE_TIMELINE } from '../timeline-coverage.js';
import { TIMELINE_DOMAINS, TimelineEventType } from '../timeline.types.js';

const query = readFileSync(join(import.meta.dirname, '../health-timeline.query.ts'), 'utf8');

describe('timeline coverage (TML-001)', () => {
  it('has every health-record table on the timeline, or a stated reason why not', () => {
    for (const { table } of HEALTH_RECORD_TABLES) {
      const onTimeline = query.includes(`FROM "${table}" `);
      expect(onTimeline, table).toBe(NOT_ON_THE_TIMELINE[table] === undefined);
    }
  });

  it('keeps no reason for a table that does not exist', () => {
    const tables = HEALTH_RECORD_TABLES.map((entry) => entry.table);
    for (const table of Object.keys(NOT_ON_THE_TIMELINE)) expect(tables).toContain(table);
  });

  it('puts every event type in exactly one domain, and each has a branch in the query', () => {
    const grouped = Object.values(TIMELINE_DOMAINS).flat();
    expect([...grouped].sort()).toEqual(Object.values(TimelineEventType).sort());
    expect(new Set(grouped).size).toBe(grouped.length);
    for (const type of Object.values(TimelineEventType)) expect(query, type).toContain(`'${type}'`);
  });

  it('never reads how a pregnancy went', () => {
    const pregnancy = query.slice(query.indexOf("'MILESTONE'::text"), query.indexOf('/* Contraception (M2.5)'));
    expect(pregnancy).toContain('Pregnancy ended');
    expect(query).not.toMatch(/"(outcome|outcomeDetail|outcomeBasis|plurality|deliveryMode|gestationWeeksAtEnd)"/);
  });
});
