import type { Prisma } from '../../generated/prisma/client.js';
import { periodPosition } from './period-position.js';

interface PageItem {
  type: string;
  provenance: { sourceType: string; sourceId: string };
  date: { value: string | null; precision: string } | null;
}

const PAIN_CODES = ['PELVIC_PAIN', 'CRAMPS'];

/** The day of an item, when it has one: an instant is read in the zone it was recorded in. */
function dayOf(date: PageItem['date'], timeZone: string | null): string | null {
  if (!date?.value) return null;
  if (date.precision === 'DAY') return date.value.slice(0, 10);
  if (date.precision !== 'DATETIME') return null;
  return new Intl.DateTimeFormat('en-CA', { timeZone: timeZone ?? 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(date.value));
}

/**
 * Adds, to pelvic pain and cramps on her module page, report and export, what she recorded about them and whether they fell
 * during a period. Her rows only; the answers only she can read appear only here (D3).
 */
export async function withPainDetails<T extends PageItem>(tx: Prisma.TransactionClient, userId: string, items: T[]) {
  const ids = items.filter((item) => item.type === 'SYMPTOM').map((item) => item.provenance.sourceId);
  if (ids.length === 0) return items;
  const symptoms = await tx.symptomEntry.findMany({ where: { userId, id: { in: ids }, termCode: { in: PAIN_CODES } }, select: { id: true, startedTimeZone: true } });
  if (symptoms.length === 0) return items;
  const [details, cycles] = await Promise.all([
    tx.painDetail.findMany({ where: { userId, symptomEntryId: { in: ids } }, include: { medicines: { orderBy: { createdAt: 'asc' }, select: { doseLogId: true, response: true } } } }),
    tx.cycleRecord.findMany({ where: { userId, duplicateOfId: null }, select: { periodStart: true, periodEnd: true } }),
  ]);
  const periods = cycles.map((cycle) => ({ start: cycle.periodStart.toISOString().slice(0, 10), end: cycle.periodEnd?.toISOString().slice(0, 10) ?? null }));
  const zones = new Map(symptoms.map((symptom) => [symptom.id, symptom.startedTimeZone]));
  const bySymptom = new Map(details.map((detail) => [detail.symptomEntryId, detail]));
  return items.map((item) => {
    const id = item.provenance.sourceId;
    if (item.type !== 'SYMPTOM' || !zones.has(id)) return item;
    const detail = bySymptom.get(id);
    return {
      ...item,
      period: periodPosition(dayOf(item.date, zones.get(id)!), periods),
      ...(detail
        ? {
            painDetail: {
              id: detail.id, feels: detail.feels, dailyImpact: detail.dailyImpact,
              duringSex: detail.duringSex, openingBowels: detail.openingBowels, passingUrine: detail.passingUrine,
              medicines: detail.medicines,
            },
          }
        : {}),
    };
  });
}
