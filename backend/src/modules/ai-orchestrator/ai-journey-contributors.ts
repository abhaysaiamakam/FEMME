import { Injectable } from '@nestjs/common';

import { BleedingDaysService } from '../bleeding-days/bleeding-days.service.js';
import { FertilityRecordsService } from '../fertility/fertility-records.service.js';
import { LifeStageService } from '../life-stage/life-stage.service.js';
import { PmddDaysService } from '../pmdd/pmdd-days.service.js';
import type { AiContextContributor, ContributorInput, ContributorResult } from './ai-contributor.js';
import { attemptsFact, bleedingFacts, lifeStageFact, pmddFacts, type BleedingDayRow, type PmddDayRow } from './ai-journey.js';

/** Two pages of a hundred days cover the longest reading window (730 days is read for series, not for these: 180 days is). */
const PAGE = 100;
const MAX_PAGES = 2;

const shiftDay = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00.000Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Reads newest-first pages until the window is covered; each page comes from the record's own owner-only service. */
async function pages<T extends { day: string }>(read: (before?: string) => Promise<{ data: T[]; nextBefore: string | null }>, from: string): Promise<{ rows: T[]; from: string }> {
  const out: T[] = [];
  let before: string | undefined;
  let complete = true;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await read(before);
    out.push(...result.data);
    if (!result.nextBefore || result.data.some((row) => row.day < from)) break;
    before = result.nextBefore;
    if (page === MAX_PAGES - 1) complete = false;
  }
  // when the pages did not reach the start of the window, what is said covers only the days that were read, and says so
  const oldest = out.reduce((day, row) => (row.day < day ? row.day : day), '9999-12-31');
  return { rows: out, from: complete || out.length === 0 ? from : oldest > from ? oldest : from };
}

/** Her daily PMDD entries, as a summary of the reading window and the newest days (M13.9 D5). Called only when her conditions kind is in use. */
@Injectable()
export class PmddJourneyContributor implements AiContextContributor {
  readonly id = 'journey-pmdd';
  readonly origin = 'SERIES' as const;
  readonly categories = ['CONDITIONS'] as const;
  constructor(private readonly pmdd: PmddDaysService) {}

  async contribute(input: ContributorInput): Promise<ContributorResult> {
    if (!input.raw.used.includes('CONDITIONS')) return { facts: [] };
    const { rows, from } = await pages((before) => this.pmdd.list(input.userId, { limit: PAGE, ...(before ? { before } : {}) }) as unknown as Promise<{ data: PmddDayRow[]; nextBefore: string | null }>, input.raw.window.from);
    return { facts: pmddFacts(rows, { from, to: input.raw.window.to }) };
  }
}

/** Her daily bleeding, as a summary and the newest days. Called only when her reproductive kind is in use. */
@Injectable()
export class BleedingJourneyContributor implements AiContextContributor {
  readonly id = 'journey-bleeding';
  readonly origin = 'SERIES' as const;
  readonly categories = ['REPRODUCTIVE'] as const;
  constructor(private readonly bleeding: BleedingDaysService) {}

  async contribute(input: ContributorInput): Promise<ContributorResult> {
    if (!input.raw.used.includes('REPRODUCTIVE')) return { facts: [] };
    const { rows, from } = await pages((before) => this.bleeding.list(input.userId, input.userId, { limit: PAGE, ...(before ? { before } : {}) }) as unknown as Promise<{ data: BleedingDayRow[]; nextBefore: string | null }>, input.raw.window.from);
    return { facts: bleedingFacts(rows, { from, to: input.raw.window.to }) };
  }
}

/** The stage of life she confirmed. Called only when her profile kind is in use. */
@Injectable()
export class LifeStageJourneyContributor implements AiContextContributor {
  readonly id = 'journey-life-stage';
  readonly origin = 'RECORD' as const;
  readonly categories = ['PROFILE'] as const;
  constructor(private readonly stages: LifeStageService) {}

  async contribute(input: ContributorInput): Promise<ContributorResult> {
    if (!input.raw.used.includes('PROFILE')) return { facts: [] };
    const view = await this.stages.get(input.userId);
    const last = view.history.at(-1) as { source?: string; verification?: string; inputChannel?: string } | undefined;
    const fact = lifeStageFact(view.current as never, last ?? {});
    return { facts: fact ? [fact] : [] };
  }
}

/** Her attempts log as a count of the last 30 days (never the days), and only when she turned the log on. Called only when her reproductive kind is in use. */
@Injectable()
export class AttemptsJourneyContributor implements AiContextContributor {
  readonly id = 'journey-attempts';
  readonly origin = 'DERIVED' as const;
  readonly categories = ['REPRODUCTIVE'] as const;
  constructor(private readonly fertility: FertilityRecordsService) {}

  async contribute(input: ContributorInput): Promise<ContributorResult> {
    if (!input.raw.used.includes('REPRODUCTIVE')) return { facts: [] };
    if (!(await this.fertility.attemptLogOn(input.userId))) return { facts: [] };
    const since = shiftDay(input.raw.today, -30);
    const { rows } = await pages((before) => this.fertility.listAttempts(input.userId, { limit: PAGE, ...(before ? { before } : {}) }) as unknown as Promise<{ data: Array<{ day: string }>; nextBefore: string | null }>, since);
    const fact = attemptsFact({ userId: input.userId, on: true, countLast30Days: rows.filter((row) => row.day >= since && row.day <= input.raw.today).length });
    return { facts: fact ? [fact] : [] };
  }
}
