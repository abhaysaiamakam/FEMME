import type { PrismaService } from '../../database/prisma/prisma.service.js';
import { exclusionFor } from '../cross-condition/trust-filter.js';
import type { DiscoverySpec, SearchMode } from './discovery-contract.js';

/**
 * Who is searched (M11.6 amendments 2 and 3), and which way. A woman who **states her periods have stopped** is searched
 * as a woman past menopause: long enough ago, no period recorded since, no pregnancy with an unknown start. A woman who
 * does not is searched as one who records her periods, if her definition allows it, she states that she does not use
 * hormonal medicines, she is using no hormonal method of contraception now and no pregnancy has an unknown start. **A woman
 * who states her periods have stopped is never searched the second way.** Nothing works this out from her age or her
 * records (M10.9 D2). The same rule decides whether a result is shown.
 */
const DAY_MS = 86_400_000;

export function statedLongEnough(spec: { minDaysSinceLastPeriod: number | null }, lastPeriodOn: string | null, evaluationDate: string): boolean {
  if (lastPeriodOn === null || spec.minDaysSinceLastPeriod === null) return false;
  const since = Math.floor((Date.parse(`${evaluationDate}T00:00:00.000Z`) - Date.parse(`${lastPeriodOn}T00:00:00.000Z`)) / DAY_MS);
  return since >= spec.minDaysSinceLastPeriod;
}

/** A pregnancy whose start is not known cannot be left out of the days searched (B5). */
export function undatedPregnancy(rows: ReadonlyArray<{ startedOn?: unknown }>): boolean {
  return rows.some((row) => (row.startedOn ?? null) === null);
}

/** Whether a day of use of a hormonal method reaches today: it has no end, or has not ended. */
export function usingNow(periods: ReadonlyArray<{ method: string; isCurrent: boolean; endedOn: Date | null }>, hormonal: readonly string[], today: string): boolean {
  return periods.some((period) => hormonal.includes(period.method) && (period.isCurrent || (period.endedOn !== null && period.endedOn.toISOString().slice(0, 10) >= today)));
}

/** Which way she is searched **now**, from her records as they are, or null when she is not: what a stored result is shown by. */
export async function searchModeNow(prisma: PrismaService, userId: string, spec: DiscoverySpec, today: string): Promise<SearchMode | null> {
  const pregnancies = async () => undatedPregnancy(await prisma.pregnancy.findMany({ where: { userId }, select: { startedOn: true } }));
  const stopped = await prisma.periodsStoppedStatement.findUnique({ where: { userId }, select: { lastPeriodOn: true } });
  if (stopped) {
    if (!spec.modes.includes('PAST_MENOPAUSE') || !statedLongEnough(spec, stopped.lastPeriodOn.toISOString().slice(0, 10), today)) return null;
    // a period set aside as a duplicate, rejected or not confirmed is no period of hers, as for the search itself
    const since = await prisma.cycleRecord.findMany({ where: { userId, duplicateOfId: null, periodStart: { gt: stopped.lastPeriodOn } }, select: { source: true, verification: true } });
    if (since.some((row) => !exclusionFor('CycleRecord', row as never, new Set()))) return null;
    return (await pregnancies()) ? null : 'PAST_MENOPAUSE';
  }
  // a definition has these settings if and only if it lists the mode (the parser sees to it)
  if (!spec.cycling) return null;
  if (!(await prisma.noHormonalMedicinesStatement.count({ where: { userId } }))) return null;
  const methods = await prisma.contraceptionPeriod.findMany({ where: { userId }, select: { method: true, isCurrent: true, endedOn: true, source: true, verification: true } });
  const counted = methods.filter((row) => !exclusionFor('ContraceptionPeriod', row as never, new Set()));
  if (usingNow(counted, spec.cycling.hormonalMethods, today)) return null;
  return (await pregnancies()) ? null : 'CYCLING';
}
