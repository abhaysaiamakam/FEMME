import { BehaviourService } from '../behaviour/behaviour.service.js';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import type { AiCategory } from '../../generated/prisma/client.js';
import { ConditionRecordsService } from '../condition-modules/condition-records.service.js';
import { FertilityRecordsService } from '../fertility/fertility-records.service.js';
import { HealthTimelineService, type TimelineScope } from '../health-timeline/health-timeline.service.js';
import { TIMELINE_DOMAINS, TimelineEventType } from '../health-timeline/timeline.types.js';
import { Prisma } from '../../generated/prisma/client.js';
import { ProfileSectionsService } from '../health-profile/sections/profile-sections.service.js';
import { SkinHairService } from '../pcos/skin-hair.service.js';
import { PregnancyBodyChangesService } from '../pregnancy-dating/pregnancy-body-changes.service.js';
import { PregnancyMilestonesService } from '../pregnancy-dating/pregnancy-milestones.service.js';
import { activityConsistencyFact, goalProgressFacts, recordingDaysFacts } from './ai-lifestyle-summary-facts.js';
import { GoalProgressService } from '../lifestyle-summary/goal-progress.service.js';
import { LifestyleSummaryService } from '../lifestyle-summary/lifestyle-summary.service.js';
import { ActivityEntriesService } from '../wellbeing/activity-entries.service.js';
import { CheckInsService } from '../wellbeing/check-ins.service.js';
import { FoodEntriesService } from '../wellbeing/food-entries.service.js';
import { HydrationEntriesService } from '../wellbeing/hydration-entries.service.js';
import { SleepEntriesService } from '../wellbeing/sleep-entries.service.js';
import { FeedingService } from '../postpartum/feeding.service.js';
import { ContractionsService } from '../pregnancy-tools/contractions.service.js';
import { MovementSessionsService } from '../pregnancy-tools/movement-sessions.service.js';
import { DEFAULT_CHECKLIST, PlanItemsService } from '../pregnancy-tools/plan-items.service.js';
import type { AiFact } from './ai-facts.js';
import type { AiContextContributor, ContributorInput, ContributorResult } from './ai-contributor.js';
import {
  conditionDetailFacts,
  dayOf,
  enabledModulesFact,
  fertilityFacts,
  moduleSummaryFact,
  pregnancyToolsFacts,
  behaviourFacts, pregnancyTrackingFacts,
  type ContractionView,
  type FeedRow,
  type MovementRow,
  type PlanRow,
  timelineFacts,
  TIMELINE_GROUP_CATEGORY,
  wellnessFacts,
  type BodyChangeRow,
  type CheckInRow,
  type MilestoneRow,
  type TimelineCount,
  type TestRow,
  type TryingRow,
} from './ai-platform-journey.js';

/** The condition modules whose own page summary FEMME AI may read (the same list the experience uses). */
export const CONDITION_MODULE_KEYS = ['pcos', 'migraine', 'thyroid', 'endometriosis', 'adenomyosis', 'pmdd', 'menopause'] as const;
const PAGE = 100;

type Fact = Omit<AiFact, 'token'>;

/** Sleep, activity, food, drinks, mood and energy check-ins and her usual habits: only when she turned this kind on for FEMME AI (M14.5 D5). */
@Injectable()
export class WellnessJourneyContributor implements AiContextContributor {
  readonly id = 'journey-wellness';
  readonly origin = 'SERIES' as const;
  readonly categories = ['LIFESTYLE'] as const;
  constructor(
    private readonly sleep: SleepEntriesService,
    private readonly activity: ActivityEntriesService,
    private readonly food: FoodEntriesService,
    private readonly hydration: HydrationEntriesService,
    private readonly checkIns: CheckInsService,
    private readonly sections: ProfileSectionsService,
  ) {}

  async contribute(input: ContributorInput): Promise<ContributorResult> {
    if (!input.raw.used.includes('LIFESTYLE')) return { facts: [] };
    const who = input.userId;
    const first = { limit: PAGE };
    const [sleep, activity, food, hydration, checkIns, profile] = await Promise.all([
      this.sleep.list(who, who, first),
      this.activity.list(who, who, first),
      this.food.list(who, who, first),
      this.hydration.list(who, who, first),
      this.checkIns.list(who, who, first),
      this.sections.getSingle(who, who, 'lifestyle'),
    ]);
    const facts = wellnessFacts({
      sleep: sleep.data as never,
      activity: activity.data as never,
      food: food.data as never,
      hydration: hydration.data as never,
      checkIns: checkIns.data as unknown as CheckInRow[],
      profile: (profile.item as never) ?? null,
      window: input.raw.window,
      zone: input.experience.timeZone,
    });
    const capped = [sleep, activity, food, hydration, checkIns].some((page) => page.nextCursor);
    return { facts, limits: capped ? ['Only her most recent wellness entries were read for the summaries; older ones are not counted.'] : [] };
  }
}

/** Which parts of FEMME she switched on, and what each condition page she switched on holds (counts under its sections). */
@Injectable()
export class ModuleJourneyContributor implements AiContextContributor {
  readonly id = 'journey-modules';
  readonly origin = 'DERIVED' as const;
  readonly categories = ['PROFILE', 'CONDITIONS'] as const;
  constructor(private readonly modules: ConditionRecordsService) {}

  async contribute(input: ContributorInput): Promise<ContributorResult> {
    const context = input.experience;
    const facts: Fact[] = [];
    const limits: string[] = [];
    if (input.raw.used.includes('PROFILE')) {
      const fact = enabledModulesFact({ anchor: context.selection.anchor, modules: context.modules, journeys: context.journeys });
      // the enabled-modules statement is a record she made (her choice); a contributor gives one origin, so it is stated as derived from that choice
      if (fact) facts.push({ ...fact, origin: 'DERIVED' });
    }
    if (input.raw.used.includes('CONDITIONS')) {
      for (const key of CONDITION_MODULE_KEYS.filter((module) => context.modules.includes(module))) {
        try {
          const summary = (await this.modules.summary(input.userId, key, { from: input.raw.window.from, to: input.raw.window.to })) as { sections?: Array<{ section: string; total: number; undated: number; latest: unknown }>; conditions?: Array<{ id: string }> };
          const fact = moduleSummaryFact({ key, sections: summary.sections ?? [], conditionId: summary.conditions?.[0]?.id ?? null, anchor: context.selection.anchor, window: input.raw.window, zone: context.timeZone });
          if (fact) facts.push(fact);
        } catch {
          limits.push(`The ${key} page could not be summarised for this question.`);
        }
      }
    }
    return { facts, limits };
  }
}

/** Her record of trying to conceive and her home pregnancy tests. */
@Injectable()
export class FertilityJourneyContributor implements AiContextContributor {
  readonly id = 'journey-fertility';
  readonly origin = 'DERIVED' as const;
  readonly categories = ['REPRODUCTIVE'] as const;
  constructor(private readonly fertility: FertilityRecordsService) {}

  async contribute(input: ContributorInput): Promise<ContributorResult> {
    if (!input.raw.used.includes('REPRODUCTIVE')) return { facts: [] };
    const [trying, tests] = await Promise.all([this.fertility.listTrying(input.userId), this.fertility.listTests(input.userId, { limit: PAGE })]);
    return { facts: fertilityFacts({ trying: trying.data as unknown as TryingRow[], tests: tests.data as unknown as TestRow[] }) };
  }
}

/** Milestones and body changes of an ongoing pregnancy (never photographs, titles or notes). */
@Injectable()
export class PregnancyToolsContributor implements AiContextContributor {
  readonly id = 'journey-pregnancy-tools';
  readonly origin = 'DERIVED' as const;
  readonly categories = ['PREGNANCY'] as const;
  constructor(
    private readonly milestones: PregnancyMilestonesService,
    private readonly bodyChanges: PregnancyBodyChangesService,
  ) {}

  async contribute(input: ContributorInput): Promise<ContributorResult> {
    if (!input.raw.used.includes('PREGNANCY')) return { facts: [] };
    const ongoing = input.raw.facts.filter((fact) => fact.ref.table === 'Pregnancy' && fact.flags.includes('OPEN_ENDED'));
    const facts: Fact[] = [];
    for (const pregnancy of ongoing) {
      const [milestones, changes] = await Promise.all([this.milestones.list(input.userId, pregnancy.ref.id), this.bodyChanges.list(input.userId, pregnancy.ref.id)]);
      facts.push(...pregnancyToolsFacts({ pregnancyId: pregnancy.ref.id, milestones: milestones.data as unknown as MilestoneRow[], bodyChanges: changes.data as unknown as BodyChangeRow[] }));
    }
    return { facts };
  }
}

/** Her kick counts and contractions in an ongoing pregnancy, her bag and birth plan progress and her feeding log, only when she turned this on. */
@Injectable()
export class PregnancyTrackingContributor implements AiContextContributor {
  readonly id = 'journey-pregnancy-tracking';
  readonly origin = 'DERIVED' as const;
  readonly categories = ['PREGNANCY_TRACKING'] as const;
  constructor(
    private readonly movements: MovementSessionsService,
    private readonly contractions: ContractionsService,
    private readonly plan: PlanItemsService,
    private readonly feeding: FeedingService,
  ) {}

  async contribute(input: ContributorInput): Promise<ContributorResult> {
    if (!input.raw.used.includes('PREGNANCY_TRACKING')) return { facts: [] };
    const today = new Date().toISOString().slice(0, 10);
    const from = new Date(Date.parse(`${today}T00:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10);
    const [ongoing, feeds] = await Promise.all([
      this.plan.ongoingPregnancyId(input.userId),
      this.feeding.list(input.userId, { from, to: today }),
    ]);
    const [movements, contractions, plan] = ongoing
      ? await Promise.all([this.movements.list(input.userId, ongoing), this.contractions.list(input.userId, ongoing), this.plan.list(input.userId, ongoing)])
      : [null, null, null];
    return {
      facts: pregnancyTrackingFacts({
        movements: (movements?.data ?? []) as unknown as MovementRow[],
        contractions: contractions as unknown as ContractionView | null,
        plan: (plan?.data ?? []) as unknown as PlanRow[],
        standardLines: new Set(DEFAULT_CHECKLIST.map(([, text]) => text)),
        feeds: feeds.data as unknown as FeedRow[],
        today,
      }),
    };
  }
}

/** How many dated entries her timeline holds for each kind she allowed, in the reading window. The journal's words are never counted. */
@Injectable()
export class TimelineJourneyContributor implements AiContextContributor {
  readonly id = 'journey-timeline';
  readonly origin = 'DERIVED' as const;
  readonly categories = ['CONDITIONS', 'REPRODUCTIVE', 'PROFILE', 'MEDICATIONS', 'MEASUREMENTS', 'LABS_AND_DOCUMENTS', 'LIFESTYLE'] as const;
  constructor(
    private readonly prisma: PrismaService,
    private readonly timeline: HealthTimelineService,
  ) {}

  async contribute(input: ContributorInput): Promise<ContributorResult> {
    const wanted = Object.entries(TIMELINE_GROUP_CATEGORY).filter((entry): entry is [string, AiCategory] => entry[1] !== null && input.raw.used.includes(entry[1]));
    if (wanted.length === 0) return { facts: [] };
    const scopes: TimelineScope[] = wanted.map(([group]) => ({
      key: `ai:${group}`,
      types: (TIMELINE_DOMAINS[group as keyof typeof TIMELINE_DOMAINS] as readonly TimelineEventType[]).filter((type) => type !== TimelineEventType.JOURNAL) as TimelineEventType[],
      where: Prisma.sql`TRUE`,
    }));
    const range = { from: input.raw.window.from, to: input.raw.window.to };
    const counted = await this.prisma.$transaction(async (tx) => {
      const totals = await this.timeline.scopedCounts(tx, input.userId, scopes, { ...range, undated: false });
      const out: TimelineCount[] = [];
      for (const [index, [group, category]] of wanted.entries()) {
        if (!totals[index]) continue;
        const page = await this.timeline.scopedPage(tx, input.userId, scopes[index], { ...range, limit: 1, undated: false });
        const item = page.data[0] as { provenance: { sourceType: string; sourceId: string }; date: unknown } | undefined;
        out.push({ group, category, total: totals[index], newest: item ? { table: item.provenance.sourceType, id: item.provenance.sourceId, day: dayOf(item.date, 'UTC') } : null });
      }
      return out;
    });
    return { facts: timelineFacts({ counts: counted, window: input.raw.window }) };
  }
}

/** Where on her body she recorded acne and hair changes (the PCOS page). */
@Injectable()
export class ConditionDetailsContributor implements AiContextContributor {
  readonly id = 'journey-condition-details';
  readonly origin = 'DERIVED' as const;
  readonly categories = ['CONDITIONS'] as const;
  constructor(private readonly skinHair: SkinHairService) {}

  async contribute(input: ContributorInput): Promise<ContributorResult> {
    if (!input.raw.used.includes('CONDITIONS')) return { facts: [] };
    const skin = await this.skinHair.areaCounts(input.userId);
    return { facts: conditionDetailFacts({ details: { skinHair: skin.counts, skinHairNewestId: skin.newestId } }) };
  }
}

/**
 * Her activity consistency, the days she recorded each everyday log and her goal progress, counted by the lifestyle-summary services (H5 stage E3). Each
 * fact needs the kind of record it counts to be in use (a goal also needs her profile), so a kind she has not allowed adds nothing here; the contributor
 * is called when any of the kinds is in use and says nothing for the others.
 */
@Injectable()
export class LifestyleSummaryContributor implements AiContextContributor {
  readonly id = 'journey-lifestyle-summary';
  readonly origin = 'DERIVED' as const;
  readonly categories = ['LIFESTYLE', 'PROFILE', 'REPRODUCTIVE', 'CONDITIONS', 'MEDICATIONS', 'LABS_AND_DOCUMENTS'] as const;
  constructor(
    private readonly summaries: LifestyleSummaryService,
    private readonly goals: GoalProgressService,
  ) {}

  async contribute(input: ContributorInput): Promise<ContributorResult> {
    const used = input.raw.used;
    const facts: Fact[] = [];
    if (used.includes('LIFESTYLE')) {
      const [activity, observations] = await Promise.all([this.summaries.activityConsistencyWithRefs(input.userId), this.summaries.observationsWithRefs(input.userId)]);
      const consistency = activityConsistencyFact(activity.summary, activity.refs);
      if (consistency) facts.push(consistency);
      facts.push(...recordingDaysFacts(observations.summary, observations.refs));
    }
    if (used.includes('PROFILE')) facts.push(...goalProgressFacts(await this.goals.progress(input.userId), used));
    return { facts };
  }
}

/** What differs from her own usual in the phone signals she switched on (M17.2, BEH-047): only when she allowed this kind of information. */
@Injectable()
export class BehaviourContributor implements AiContextContributor {
  readonly id = 'journey-behaviour';
  readonly origin = 'DERIVED' as const;
  readonly categories = ['BEHAVIOUR'] as const;
  constructor(private readonly behaviour: BehaviourService) {}

  async contribute(input: ContributorInput): Promise<ContributorResult> {
    if (!input.raw.used.includes('BEHAVIOUR')) return { facts: [] };
    return { facts: behaviourFacts((await this.behaviour.changes(input.userId)).changes) };
  }
}
