import { Injectable, Logger } from '@nestjs/common';

import { FirstEstimateService } from '../cycle-predictions/first-estimate.service.js';
import { BehaviourService } from '../behaviour/behaviour.service.js';
import { CyclePredictionsService } from '../cycle-predictions/cycle-predictions.service.js';
import { ExperienceContextService } from '../experience/experience-context.service.js';
import { MedicalDocumentsService } from '../medical-documents/medical-documents.service.js';
import { PregnancyDatingService } from '../pregnancy-dating/pregnancy-dating.service.js';
import { todayIn } from '../pregnancy-dating/pregnancy-dating-summary.js';
import { AppointmentsService } from '../pregnancy-tools/appointments.service.js';
import { PlanItemsService } from '../pregnancy-tools/plan-items.service.js';
import { ProactiveService } from '../proactive/proactive.service.js';
import { orderCards, showsCycle, showsPregnancy, type Card, type CardKey } from './today-cards.js';

const COMING_UP_DAYS = 14;
const NOTICED_LIMIT = 3;

interface PredictionRow { type?: string; predictedDate?: unknown; current?: boolean | null; permissionWithdrawn?: true; intervals?: unknown; disclaimers?: unknown }

/**
 * One screen put together from what already exists (owner decision, 2026-12-23). Nothing is calculated or stored here: each card is read
 * through the service that already guards it, so consent and ownership are theirs. One part failing never empties the rest.
 */
@Injectable()
export class TodayService {
  private readonly logger = new Logger(TodayService.name);

  constructor(
    private readonly experience: ExperienceContextService,
    private readonly proactive: ProactiveService,
    private readonly appointments: AppointmentsService,
    private readonly plans: PlanItemsService,
    private readonly dating: PregnancyDatingService,
    private readonly predictions: CyclePredictionsService,
    private readonly firstEstimates: FirstEstimateService,
    private readonly documents: MedicalDocumentsService,
    private readonly behaviour: BehaviourService,
  ) {}

  async get(userId: string, now = new Date()) {
    const context = await this.experience.read(userId);
    const view = this.experience.resolve(context);
    const date = todayIn(now, context.timeZone);
    const unavailable: CardKey[] = [];
    const cards: Card[] = [];
    const add = async (key: CardKey, read: () => Promise<unknown>) => {
      try {
        const data = await read();
        if (data !== null) cards.push({ key, data });
      } catch (error) {
        // the class of the failure only, never anything about her
        this.logger.warn({ msg: 'today card unavailable', card: key, error: error instanceof Error ? error.name : 'unknown' });
        unavailable.push(key);
      }
    };

    const pregnancyId = await this.plans.ongoingPregnancyId(userId);
    await add('noticed', async () => {
      const { items } = await this.proactive.list(userId, { active: true, limit: NOTICED_LIMIT });
      return items.length ? { items } : null;
    });
    await add('steps', async () => {
      const { suggestion, addAutomatically } = await this.behaviour.stepsToAdd(userId);
      return suggestion && !addAutomatically ? suggestion : null;
    });
    await add('coming-up', async () => {
      const from = new Date(`${date}T00:00:00.000Z`);
      const visits = await this.appointments.upcoming(userId, from, new Date(from.getTime() + COMING_UP_DAYS * 86_400_000));
      return visits.length ? { visits: visits.map((visit) => ({ id: visit.id, day: visit.day.toISOString().slice(0, 10) })) } : null;
    });
    if (showsPregnancy(context.stage, pregnancyId !== null)) {
      await add('pregnancy', async () => {
        const summary = (await this.dating.summary(userId, pregnancyId!)) as { state: string; gestationalAge?: unknown; trimester?: unknown; estimatedDueDate?: unknown };
        return { pregnancyId, state: summary.state, gestationalAge: summary.gestationalAge ?? null, trimester: summary.trimester ?? null, estimatedDueDate: summary.estimatedDueDate ?? null };
      });
    }
    if (showsCycle(context.stage, context.modules, pregnancyId !== null)) {
      await add('cycle', async () => {
        const rows = (await this.predictions.listMyPredictions(userId)) as unknown as PredictionRow[];
        const next = rows.find((row) => row.type === 'NEXT_PERIOD' && row.current !== false && !row.permissionWithdrawn);
        const first = await this.firstEstimates.get(userId);
        return {
          cycleDay: first.cycleDay,
          nextPeriod: next ? { estimatedOn: String(next.predictedDate).slice(0, 10), intervals: next.intervals ?? [], disclaimers: next.disclaimers ?? [] } : null,
          firstEstimate: next ? null : { status: first.status, window: first.window, periodDatesStillNeeded: first.periodDatesStillNeeded, message: first.message },
        };
      });
    }
    await add('to-review', async () => {
      const page = (await this.documents.listMyDocuments(userId, { status: 'AWAITING_REVIEW', limit: 50 } as never)) as unknown as { data: unknown[] };
      return page.data.length ? { documents: page.data.length } : null;
    });

    return {
      date,
      stage: context.stage,
      language: context.language,
      cards: orderCards(cards, view.layout.sections),
      unavailable,
      quickActions: view.quickActions.items,
      inputMethods: view.inputMethods.order,
      density: view.view.density,
      pinned: view.pinned,
    };
  }
}
