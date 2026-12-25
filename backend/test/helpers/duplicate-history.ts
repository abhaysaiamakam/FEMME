import type { PrismaService } from '../../src/database/prisma/prisma.service.js';
import { WORKFLOW_PROVENANCE } from '../../src/modules/health-records/provenance.js';

/**
 * M2.4: one fixed synthetic history that **contains undecided duplicates** of the four types that can later be set
 * aside. Every id and time is fixed, so that what each reader returns for it can be compared byte for byte.
 */
export const HISTORY_PREFIX = 'dupbase-';
export const HISTORY_NOW = new Date('2026-05-01T12:00:00.000Z');

const at = (value: string) => new Date(value);
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const saved = (n: number) => ({ createdAt: new Date(Date.UTC(2026, 4, 1, 0, 0, n)), updatedAt: new Date(Date.UTC(2026, 4, 1, 0, 0, n)) });
const exact = (field: string, value: string) => ({ [`${field}At`]: at(value), [`${field}Precision`]: 'DATETIME', [`${field}TimeZoneSource`]: 'NOT_CAPTURED' });
const onDay = (field: string, value: string) => ({ [`${field}On`]: day(value), [`${field}Precision`]: 'DAY' });

export async function seedDuplicateHistory(prisma: PrismaService, userId: string): Promise<void> {
  const manual = WORKFLOW_PROVENANCE.patientStructuredEntry;
  // No part of FEMME writes imported records yet; a test inserts them directly.
  const imported = { source: 'DEVICE_IMPORTED', verification: 'UNVERIFIED', inputChannel: 'CONNECTED_DATA' } as const;
  let n = 0;
  const base = (name: string, provenance: object = manual) => ({ id: `${HISTORY_PREFIX}${name}`, userId, ...provenance, ...saved((n += 1)) });
  type Create = { create(args: { data: object }): Promise<unknown> };
  const db = prisma as unknown as Record<string, Create>;

  const periods: Array<[string, string, string | null, object?]> = [
    ['p1', '2025-11-01', '2025-11-05'], ['p2', '2025-11-29', '2025-12-03'], ['p3', '2025-12-27', '2025-12-31'],
    ['p4', '2026-01-24', '2026-01-28'], ['p4-import', '2026-01-25', '2026-01-29', imported],
    ['p5', '2026-02-21', '2026-02-25'], ['p5-again', '2026-02-21', '2026-02-25'],
    ['p6', '2026-03-21', null], ['p6-near', '2026-03-23', null],
    ['p7', '2026-04-18', '2026-04-22'],
  ];
  for (const [name, start, end, provenance] of periods) {
    await db.cycleRecord.create({ data: { ...base(name, provenance), periodStart: day(start), periodEnd: end ? day(end) : null } });
  }

  for (const name of ['s1', 's1-again']) {
    await db.symptomEntry.create({ data: { ...base(name), name: 'Synthetic cramps', severity: 'MILD', ...onDay('started', '2026-03-22') } });
  }
  await db.symptomEntry.create({ data: { ...base('s2'), name: 'Synthetic cramps', severity: 'SEVERE', ...onDay('started', '2026-03-22') } });

  const weight = (name: string, minute: string, provenance?: object) =>
    db.measurement.create({ data: { ...base(name, provenance), type: 'WEIGHT', value: '60', unit: 'kg', unitCode: 'kg', unitMapping: 'EXACT', ...exact('measured', `2026-03-10T08:${minute}:00.000Z`) } });
  await weight('w1', '00');
  await weight('w1-import', '05', imported);
  for (const pair of ['bp1', 'bp2']) {
    const shared = { unit: 'mmHg', unitCode: 'mm[Hg]', unitMapping: 'NORMALISED', pairingId: `${HISTORY_PREFIX}${pair}`, ...exact('measured', '2026-03-11T09:00:00.000Z') };
    await (prisma.measurement.createMany as unknown as (args: { data: object[] }) => Promise<unknown>).call(prisma.measurement, {
      data: [
        { ...base(`${pair}-s`), ...shared, type: 'BLOOD_PRESSURE_SYSTOLIC', value: '118' },
        { ...base(`${pair}-d`), ...shared, type: 'BLOOD_PRESSURE_DIASTOLIC', value: '76' },
      ],
    });
  }

  for (const name of ['l1', 'l1-again']) {
    await db.laboratoryResult.create({ data: { ...base(name), testName: 'Synthetic TSH', value: '2.1', unit: 'mIU/L', ...onDay('collected', '2026-02-02') } });
  }

  await db.reproductiveObservation.create({
    data: { ...base('o1'), cycleRecordId: `${HISTORY_PREFIX}p6`, type: 'SPOTTING', observedOn: day('2026-04-02'), valueCode: 'PRESENT' },
  });
}
