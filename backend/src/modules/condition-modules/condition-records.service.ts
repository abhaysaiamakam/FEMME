import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { HealthTimelineService, type TimelineScope } from '../health-timeline/health-timeline.service.js';
import { TIMELINE_DOMAINS, TimelineEventType } from '../health-timeline/timeline.types.js';
import { withPainDetails } from '../pain/pain-page-details.js';
import { withBodyAreas } from '../pcos/pcos-details.js';
import { withEpisodeDetails } from '../migraine/migraine-details.js';
import { ModuleSelectionService } from '../onboarding/module-selection.service.js';
import { MODULES } from '../onboarding/module-registry.js';
import { byCycle, pmddDays } from '../pmdd/pmdd-day-view.js';
import { HelpResourcesService } from '../safety/help-resources.service.js';
import { ConditionCatalogue } from './condition-catalogue.js';
import { type ConditionDefinition, type ModuleSection, sectionsOf } from './condition-definitions.js';

type Tx = Prisma.TransactionClient;

export const SECTION_TYPES: Record<ModuleSection, readonly TimelineEventType[]> = {
  conditions: TIMELINE_DOMAINS.conditions,
  symptoms: TIMELINE_DOMAINS.symptoms,
  medications: TIMELINE_DOMAINS.medications,
  laboratory: TIMELINE_DOMAINS.laboratory,
  measurements: TIMELINE_DOMAINS.measurements,
  events: TIMELINE_DOMAINS.events,
  periods: [TimelineEventType.CYCLE_RECORD, TimelineEventType.CYCLE_PERIOD_ENDED],
  bleeding: [TimelineEventType.BLEEDING_DAY],
  sleep: [TimelineEventType.SLEEP],
  activity: [TimelineEventType.ACTIVITY],
  'check-ins': [TimelineEventType.CHECK_IN],
  food: [TimelineEventType.FOOD],
  hydration: [TimelineEventType.HYDRATION],
};

/** Items in one report section, in the response she is sent. Her export holds all of them. */
export const REPORT_SECTION_LIMIT = 500;
const BATCH = 500;

export interface ModuleRange {
  from?: string;
  to?: string;
}

interface Context {
  definition: ConditionDefinition;
  conditions: Array<{ id: string; name: string; status: string }>;
}

/**
 * Her records for one condition (M10.2, plan §4.2). Owner only: the account is the signed-in one and nothing takes another.
 * Items are timeline items, so dates, provenance and set-aside duplicates behave as on her timeline. Each says why it is
 * here: LINKED (she linked it to the condition) or LISTED (the module names its type). Counts and dates only.
 */
@Injectable()
export class ConditionRecordsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly timeline: HealthTimelineService,
    private readonly selection: ModuleSelectionService,
    private readonly catalogue: ConditionCatalogue,
    private readonly help: HelpResourcesService,
  ) {}

  async summary(userId: string, key: string, range: ModuleRange) {
    assertRange(range);
    const extra = await this.safety(userId, key);
    return this.prisma.$transaction(async (tx) => {
      const context = await this.context(tx, userId, key);
      const counted = await this.counted(tx, userId, context, sectionsOf(context.definition), range);
      const sections: Array<{ section: ModuleSection; total: number; undated: number; latest: unknown }> = [];
      for (const { section, scope, total, undated } of counted) {
        const first = total ? await this.timeline.scopedPage(tx, userId, scope, { ...range, limit: 1, undated: false }) : null;
        sections.push({ section, total, undated, latest: first?.data[0]?.date ?? null });
      }
      const daily = context.definition.key === 'pmdd' ? await pmddDays(tx, userId, range, 1) : null;
      return {
        ...this.header(context, range),
        ...extra,
        ...(daily ? { dailyEntries: { kind: 'PRIVATE_DAILY_ENTRY' as const, sharing: 'NEVER' as const, total: daily.total, latest: daily.items[0]?.day ?? null } } : {}),
        sections,
      };
    });
  }

  async section(userId: string, key: string, section: ModuleSection, query: ModuleRange & { cursor?: string; limit?: number; undated?: boolean }) {
    assertRange(query);
    const extra = await this.safety(userId, key);
    return this.prisma.$transaction(async (tx) => {
      const context = await this.context(tx, userId, key);
      if (!sectionsOf(context.definition).includes(section)) throw new BadRequestException('This module has no such section');
      const page = await this.timeline.scopedPage(tx, userId, this.scope(userId, context, section), {
        ...query,
        limit: query.limit ?? 30,
        undated: query.undated === true,
      });
      const data = await this.detailed(tx, userId, context, page.data.map((item) => this.because(context, item)));
      return { ...this.header(context, query), ...extra, section, data, nextCursor: page.nextCursor };
    });
  }

  async report(userId: string, key: string, range: ModuleRange) {
    assertRange(range);
    const extra = await this.safety(userId, key);
    return this.prisma.$transaction(async (tx) => {
      const context = await this.context(tx, userId, key);
      const gaps: Array<{ code: 'NO_CONDITION_RECORD' | 'NO_RECORDS' | 'UNDATED_RECORDS' | 'TRUNCATED'; section?: ModuleSection; count?: number }> = [];
      if (context.conditions.length === 0) gaps.push({ code: 'NO_CONDITION_RECORD' });
      const sections: Array<{ section: ModuleSection; total: number; undated: number; items: unknown[] }> = [];
      for (const { section, scope, total, undated } of await this.counted(tx, userId, context, context.definition.reportSections, range)) {
        const items: unknown[] = [];
        for await (const item of this.items(tx, userId, context, scope, range)) {
          items.push(item);
          if (items.length === REPORT_SECTION_LIMIT) break;
        }
        if (total + undated === 0) gaps.push({ code: 'NO_RECORDS', section });
        if (undated > 0) gaps.push({ code: 'UNDATED_RECORDS', section, count: undated });
        if (total + undated > items.length) gaps.push({ code: 'TRUNCATED', section, count: total + undated - items.length });
        sections.push({ section, total, undated, items });
      }
      const daily = context.definition.key === 'pmdd' ? await pmddDays(tx, userId, range, REPORT_SECTION_LIMIT) : null;
      return {
        ...this.header(context, range),
        ...extra,
        generatedAt: new Date().toISOString(),
        ...(daily ? { dailyEntries: { kind: 'PRIVATE_DAILY_ENTRY' as const, sharing: 'NEVER' as const, total: daily.total, truncated: daily.total - daily.items.length, cycles: byCycle(daily.items), items: daily.items } } : {}),
        sections,
        gaps,
      };
    });
  }

  /** The safety notice for a module that carries one (S1). Read before the records, outside their transaction. */
  private async safety(userId: string, key: string) {
    return this.catalogue.open(key)?.requiresHelpResource ? { safety: await this.help.noticeFor(userId) } : {};
  }

  /** Each section with how many dated (within the range) and undated items it holds. */
  private async counted(tx: Tx, userId: string, context: Context, sections: readonly ModuleSection[], range: ModuleRange) {
    const scopes = sections.map((section) => this.scope(userId, context, section));
    const totals = await this.timeline.scopedCounts(tx, userId, scopes, { ...range, undated: false });
    const undated = await this.timeline.scopedCounts(tx, userId, scopes, { undated: true });
    return sections.map((section, index) => ({ section, scope: scopes[index], total: totals[index], undated: undated[index] }));
  }

  /** The condition modules whose report belongs in her export: released or previewed, and switched on by her. */
  async reportKeys(tx: Tx, userId: string): Promise<string[]> {
    const keys: string[] = [];
    for (const key of Object.keys(MODULES)) {
      if (this.catalogue.open(key) && (await this.selection.isEnabled(tx, userId, key))) keys.push(key);
    }
    return keys;
  }

  /** One report as JSON text, every item of it, written as it is read. */
  async *exportReport(tx: Tx, userId: string, key: string): AsyncGenerator<string> {
    const context = await this.context(tx, userId, key);
    yield `${JSON.stringify(this.header(context, {})).slice(0, -1)},"sections":[`;
    let firstSection = true;
    for (const section of context.definition.reportSections) {
      yield `${firstSection ? '' : ','}\n{"section":${JSON.stringify(section)},"items":[`;
      firstSection = false;
      let firstItem = true;
      for await (const item of this.items(tx, userId, context, this.scope(userId, context, section), {})) {
        yield `${firstItem ? '' : ','}\n${JSON.stringify(item)}`;
        firstItem = false;
      }
      yield ']}';
    }
    yield ']}\n';
  }

  /** Dated items newest first, then those with no date. */
  private async *items(tx: Tx, userId: string, context: Context, scope: TimelineScope, range: ModuleRange) {
    for (const undated of [false, true]) {
      let cursor: string | undefined;
      do {
        const page = await this.timeline.scopedPage(tx, userId, scope, { ...range, cursor, limit: BATCH, undated });
        yield* await this.detailed(tx, userId, context, page.data.map((item) => this.because(context, item)));
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
    }
  }

  private async context(tx: Tx, userId: string, key: string): Promise<Context> {
    const definition = this.catalogue.open(key);
    if (!definition || !(await this.selection.isEnabled(tx, userId, key))) throw new NotFoundException('Module not found');
    const conditions = await tx.medicalCondition.findMany({
      where: { userId, termCode: { in: [...definition.conditionCodes] }, termVocabulary: 'condition-module' },
      select: { id: true, name: true, status: true },
      orderBy: { id: 'asc' },
    });
    return { definition, conditions };
  }

  private header({ definition, conditions }: Context, range: ModuleRange) {
    return {
      module: { key: definition.key, title: MODULES[definition.key].title, version: definition.version },
      ...(this.catalogue.release(definition.key) === 'PREVIEW' ? { reviewStatus: 'NOT_CLINICALLY_REVIEWED' as const } : {}),
      range: { from: range.from ?? null, to: range.to ?? null },
      conditions,
    };
  }

  /** What a module records about its items, added to them (M10.3: migraine episodes). */
  private detailed<T extends Parameters<typeof withEpisodeDetails>[2][number]>(tx: Tx, userId: string, context: Context, items: T[]): Promise<T[]> {
    if (context.definition.key === 'migraine') return withEpisodeDetails(tx, userId, items);
    if (context.definition.key === 'pcos') return withBodyAreas(tx, userId, items);
    if (context.definition.key === 'endometriosis' || context.definition.key === 'adenomyosis') return withPainDetails(tx, userId, items as Array<T & { date: { value: string | null; precision: string } | null }>);
    // M10.8, P7: her symptom records are not her daily entries, and her sharing can include them.
    if (context.definition.key === 'pmdd') {
      return Promise.resolve(items.map((item) => ((item as { provenance?: { sourceType?: string } }).provenance?.sourceType === 'SymptomEntry' ? { ...item, kind: 'SYMPTOM_RECORD', sharing: 'ONLY_UNDER_YOUR_SHARES' } : item)));
    }
    return Promise.resolve(items);
  }

  private because<T extends { relationships: { conditionId?: string } }>(context: Context, item: T) {
    const linked = context.conditions.some((condition) => condition.id === item.relationships.conditionId);
    return { ...item, includedBecause: linked ? ('LINKED' as const) : ('LISTED' as const) };
  }

  /** What belongs in a section. Every timeline branch is already limited to her rows; these lookups are too. */
  private scope(userId: string, { definition, conditions }: Context, section: ModuleSection): TimelineScope {
    const linked = conditions.length ? Prisma.sql`"conditionId" IN (${Prisma.join(conditions.map((condition) => condition.id))})` : Prisma.sql`FALSE`;
    const listed = (table: string, column: string, values: readonly string[]) =>
      values.length
        ? Prisma.sql`("sourceType" = ${table} AND "sourceId" IN (SELECT t."id" FROM ${Prisma.raw(`"${table}"`)} t WHERE t."userId" = ${userId} AND t.${Prisma.raw(`"${column}"`)}::text IN (${Prisma.join([...values])})))`
        : Prisma.sql`FALSE`;
    let where: Prisma.Sql;
    switch (section) {
      case 'conditions':
      case 'medications':
      case 'events':
        where = linked;
        break;
      case 'symptoms':
        where = Prisma.sql`${linked} OR ${listed('SymptomEntry', 'termCode', definition.symptomCodes)}`;
        break;
      case 'laboratory':
        where = Prisma.sql`${linked} OR ${listed('LaboratoryResult', 'testCode', definition.labTestCodes)}`;
        break;
      case 'measurements':
        where = listed('Measurement', 'type', definition.measurementTypes);
        break;
      case 'check-ins':
        where = listed('WellbeingCheckIn', 'kind', definition.checkInKinds);
        break;
      default:
        where = Prisma.sql`TRUE`;
    }
    return { key: `module:${definition.key}:${definition.version}:${section}`, types: [...SECTION_TYPES[section]], where };
  }
}

function assertRange({ from, to }: ModuleRange): void {
  if (from && to && new Date(from).getTime() > new Date(to).getTime()) {
    throw new BadRequestException('The from date must be earlier than or equal to the to date');
  }
}
