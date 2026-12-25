import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { Matches } from 'class-validator';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { RequireStaffPermission, StaffAuthenticated } from '../staff/staff-auth.guard.js';

/** Below this many reviews a count is not shown, so that no small number can point to one person (D12). */
export const MINIMUM_SHOWN = 5;
const MAX_WINDOW_DAYS = 92;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class CorrectionWindowDto {
  @Matches(DAY)
  from!: string;

  @Matches(DAY)
  to!: string;
}

type Counts = { confirmed: number; corrected: number; rejected: number };
const shown = (counts: Counts) => {
  const total = counts.confirmed + counts.corrected + counts.rejected;
  return total < MINIMUM_SHOWN
    ? { suppressed: true as const }
    : { suppressed: false as const, ...counts, total, correctedOrRejectedShare: Number(((counts.corrected + counts.rejected) / total).toFixed(4)) };
};

/**
 * How often values read from documents were confirmed, corrected or rejected (M5.5 stage C; DOC-062, D12), per day and
 * pipeline version, for staff who monitor the intelligence service. Counts only: no person, document or value, and any
 * count under five reviews suppressed. It measures extraction quality for M5.6.
 */
@Controller('staff/intelligence')
@StaffAuthenticated()
export class ExtractionCorrectionsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('extraction-corrections')
  @RequireStaffPermission('INTELLIGENCE_MONITOR')
  async corrections(@Query() query: CorrectionWindowDto) {
    const from = new Date(`${query.from}T00:00:00.000Z`);
    const to = new Date(`${query.to}T00:00:00.000Z`);
    const days = (to.getTime() - from.getTime()) / 86_400_000;
    if (Number.isNaN(days) || days < 0 || days >= MAX_WINDOW_DAYS) throw new BadRequestException(`from and to must be real days, to not before from, at most ${MAX_WINDOW_DAYS} days apart`);
    const rows = await this.prisma.extractionCorrectionCount.findMany({ where: { day: { gte: from, lte: to } }, orderBy: [{ day: 'asc' }, { processingVersion: 'asc' }] });
    const byVersion = new Map<string, Counts>();
    for (const row of rows) {
      const sum = byVersion.get(row.processingVersion) ?? { confirmed: 0, corrected: 0, rejected: 0 };
      byVersion.set(row.processingVersion, { confirmed: sum.confirmed + row.confirmed, corrected: sum.corrected + row.corrected, rejected: sum.rejected + row.rejected });
    }
    return {
      from: query.from,
      to: query.to,
      minimumShown: MINIMUM_SHOWN,
      days: rows.map((row) => ({ day: row.day.toISOString().slice(0, 10), processingVersion: row.processingVersion, ...shown(row) })),
      versions: [...byVersion].map(([processingVersion, counts]) => ({ processingVersion, ...shown(counts) })),
    };
  }
}
