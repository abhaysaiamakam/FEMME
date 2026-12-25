import { BadRequestException, ConflictException, HttpStatus, Injectable } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, type Prisma } from '../../generated/prisma/client.js';
import { ConditionCatalogue } from '../condition-modules/condition-catalogue.js';
import { AuditService } from '../audit/audit.service.js';
import { JOURNEY_CATALOGUE_VERSION, JOURNEY_LIST, type IntakeStep, findStep, isJourneyKey } from './journey-catalogue.js';
import type { UpdateJourneysDto } from './dto/onboarding.dto.js';

type Tx = Prisma.TransactionClient;

/** Postponed prompts stay hidden this long (D9). */
export const PROMPT_POSTPONE_MS = 24 * 60 * 60 * 1000;

/** How intake progress is derived: does she have a record in this table? (plan §4). */
const HAS_RECORDS: Record<string, (tx: Tx, userId: string) => Promise<number>> = {
  CycleRecord: (tx, userId) => tx.cycleRecord.count({ where: { userId } }),
  Pregnancy: (tx, userId) => tx.pregnancy.count({ where: { userId } }),
  MedicalCondition: (tx, userId) => tx.medicalCondition.count({ where: { userId } }),
  Medication: (tx, userId) => tx.medication.count({ where: { userId } }),
  MedicalDocument: (tx, userId) => tx.medicalDocument.count({ where: { userId } }),
};

const badRequest = (error: string, message: string) =>
  new BadRequestException({ statusCode: HttpStatus.BAD_REQUEST, error, message });

/**
 * Adaptive onboarding (M1.6, IDN-020, IDN-092, IDN-096; plan §4).
 *
 * Nothing is mandatory and no route is gated on onboarding (IDN-020). Only
 * her choices are stored, never a health fact: intake progress is derived
 * from her records. PLANNED journeys are interests only (D1). Owner-only by
 * construction (D8): every method acts on the signed-in user's own rows, and
 * audit metadata never names a journey, module or step.
 */
@Injectable()
export class OnboardingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly conditions: ConditionCatalogue,
  ) {}

  /** The catalogue and module list hold no user data. */
  catalogue() {
    return {
      catalogueVersion: JOURNEY_CATALOGUE_VERSION,
      journeys: Object.values(this.conditions.journeys()).map((journey) => ({
        key: journey.key,
        title: journey.title,
        availability: journey.availability,
        enables: [...journey.enables],
        plannedModules: [...journey.plannedModules],
        steps: journey.steps.map(({ key, title, route, fields }) => ({ key, title, route, fields: [...fields] })),
      })),
    };
  }

  async getMine(userId: string) {
    return this.prisma.$transaction((tx) => this.view(tx, userId));
  }

  async setJourneys(userId: string, dto: UpdateJourneysDto) {
    const keys = dto.journeys.map((choice) => choice.key);
    if (new Set(keys).size !== keys.length) throw badRequest('JOURNEY_DUPLICATE', 'A journey is listed more than once.');
    for (const choice of dto.journeys) {
      if (!isJourneyKey(choice.key)) throw badRequest('JOURNEY_UNKNOWN', 'Unknown journey.');
      if (choice.state === 'ENABLED' && this.conditions.journeys()[choice.key].availability !== 'AVAILABLE') {
        // D1: a planned journey is an interest only.
        throw badRequest('JOURNEY_NOT_AVAILABLE', 'This journey is not available yet; it can be saved as an interest.');
      }
    }

    return this.versionConflictsAs409(() =>
      this.prisma.$transaction(async (tx) => {
        const now = new Date();
        const state = await this.advance(tx, userId, dto.expectedVersion, now);

        const active = await tx.journeySelection.findMany({ where: { userId, withdrawnAt: null } });
        let changes = 0;
        for (const row of active) {
          const wanted = dto.journeys.find((choice) => choice.key === row.journeyKey);
          if (!wanted || wanted.state !== row.state) {
            await tx.journeySelection.update({ where: { id: row.id }, data: { withdrawnAt: now } });
            changes += 1;
          }
        }
        for (const choice of dto.journeys) {
          const kept = active.find((row) => row.journeyKey === choice.key && row.state === choice.state);
          if (!kept) {
            await tx.journeySelection.create({
              data: { userId, journeyKey: choice.key, state: choice.state, catalogueVersion: JOURNEY_CATALOGUE_VERSION, selectedAt: now },
            });
            changes += 1;
          }
        }

        await this.audit(tx, userId, state.id, 'onboarding_journeys_updated', { changes });
        return this.view(tx, userId);
      }),
    );
  }

  async finish(userId: string, outcome: 'COMPLETED' | 'SKIPPED') {
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const state = await tx.onboardingState.upsert({
        where: { userId },
        create: { userId, status: outcome, catalogueVersion: JOURNEY_CATALOGUE_VERSION, startedAt: now, completedAt: now },
        update: { status: outcome, completedAt: now, version: { increment: 1 } },
      });
      await this.audit(tx, userId, state.id, outcome === 'COMPLETED' ? 'onboarding_completed' : 'onboarding_skipped');
      return this.view(tx, userId);
    });
  }

  async skipStep(userId: string, stepKey: string) {
    return this.control(userId, stepKey, 'SKIPPED', null, 'onboarding_step_skipped');
  }

  async dismissPrompt(userId: string, stepKey: string) {
    return this.control(userId, stepKey, 'PROMPT_DISMISSED', null, 'onboarding_prompt_dismissed');
  }

  async postponePrompt(userId: string, stepKey: string) {
    return this.control(userId, stepKey, 'PROMPT_POSTPONED', new Date(Date.now() + PROMPT_POSTPONE_MS), 'onboarding_prompt_postponed');
  }

  async stopPrompts(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const state = await tx.onboardingState.upsert({
        where: { userId },
        create: { userId, catalogueVersion: JOURNEY_CATALOGUE_VERSION, promptsStopped: true },
        update: { promptsStopped: true },
      });
      await this.audit(tx, userId, state.id, 'onboarding_prompts_stopped');
      return this.view(tx, userId);
    });
  }

  /** The condition step (D12) runs only while the records-only journey is ENABLED (D1). */
  async assertStepOpen(userId: string, stepKey: string): Promise<void> {
    const step = findStep(stepKey);
    const journeyKey = stepKey.split('.')[0];
    const enabled = await this.prisma.journeySelection.count({ where: { userId, journeyKey, state: 'ENABLED', withdrawnAt: null } });
    if (!step || enabled === 0) {
      throw new ConflictException({
        statusCode: HttpStatus.CONFLICT,
        error: 'JOURNEY_NOT_ENABLED',
        message: 'This step belongs to a journey that is not enabled.',
      });
    }
  }

  // ------------------------------------------------------------------ internals

  /** Moves the state row to the next version, or creates it at version 1. */
  private async advance(tx: Tx, userId: string, expectedVersion: number, now: Date) {
    const current = await tx.onboardingState.findUnique({ where: { userId } });
    if ((current?.version ?? 0) !== expectedVersion) throw versionConflict();
    if (!current) {
      return tx.onboardingState.create({
        data: { userId, status: 'IN_PROGRESS', catalogueVersion: JOURNEY_CATALOGUE_VERSION, startedAt: now, version: 1 },
      });
    }
    const moved = await tx.onboardingState.updateMany({
      where: { userId, version: expectedVersion },
      data: {
        version: expectedVersion + 1,
        status: current.status === 'NOT_STARTED' ? 'IN_PROGRESS' : current.status,
        startedAt: current.startedAt ?? now,
      },
    });
    if (moved.count !== 1) throw versionConflict();
    return current;
  }

  /** A concurrent first write loses on the unique userId: report it as the same 409. */
  private async versionConflictsAs409<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') throw versionConflict();
      throw error;
    }
  }

  private async control(
    userId: string,
    stepKey: string,
    control: 'SKIPPED' | 'PROMPT_DISMISSED' | 'PROMPT_POSTPONED',
    until: Date | null,
    operation: string,
  ) {
    if (!findStep(stepKey)) throw badRequest('STEP_UNKNOWN', 'Unknown onboarding step.');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.onboardingStepControl.upsert({
        where: { userId_stepKey_control: { userId, stepKey, control } },
        create: { userId, stepKey, control, until },
        update: { until },
      });
      await this.audit(tx, userId, row.id, operation);
      return this.view(tx, userId);
    });
  }

  private audit(tx: Tx, userId: string, resourceId: string, operation: string, extra: Record<string, number> = {}) {
    // Content-free (D8): never a journey, module or step key.
    return this.auditService.record(
      { subjectId: userId, actorId: userId, action: AuditAction.UPDATE, resourceType: 'ONBOARDING', resourceId, metadata: { operation, ...extra } },
      tx,
    );
  }

  private async view(tx: Tx, userId: string) {
    const [state, journeys, controls] = await Promise.all([
      tx.onboardingState.findUnique({ where: { userId } }),
      tx.journeySelection.findMany({ where: { userId, withdrawnAt: null } }),
      tx.onboardingStepControl.findMany({ where: { userId } }),
    ]);
    const now = new Date();
    const has = (stepKey: string, control: string) =>
      controls.some((row) => row.stepKey === stepKey && row.control === control && (row.until === null || row.until > now));

    const enabledJourneys = JOURNEY_LIST.filter((journey) => journeys.some((row) => row.journeyKey === journey.key && row.state === 'ENABLED'));
    const steps: Array<IntakeStep & { journey: string; state: 'DONE' | 'SKIPPED' | 'PENDING' }> = [];
    for (const journey of enabledJourneys) {
      for (const step of journey.steps) {
        const done = (await HAS_RECORDS[step.doneWhenRecordsIn](tx, userId)) > 0;
        steps.push({ ...step, fields: [...step.fields], journey: journey.key, state: done ? 'DONE' : has(step.key, 'SKIPPED') ? 'SKIPPED' : 'PENDING' });
      }
    }
    const promptsStopped = state?.promptsStopped ?? false;
    const prompts = promptsStopped
      ? []
      : steps
          .filter((step) => step.state === 'PENDING' && !has(step.key, 'PROMPT_DISMISSED') && !has(step.key, 'PROMPT_POSTPONED'))
          .map((step) => ({ stepKey: step.key, title: step.title }));

    return {
      status: state?.status ?? 'NOT_STARTED',
      catalogueVersion: state?.catalogueVersion ?? JOURNEY_CATALOGUE_VERSION,
      version: state?.version ?? 0,
      startedAt: state?.startedAt ?? null,
      completedAt: state?.completedAt ?? null,
      promptsStopped,
      journeys: Object.values(this.conditions.journeys()).filter((journey) => journeys.some((row) => row.journeyKey === journey.key)).map((journey) => ({
        key: journey.key,
        title: journey.title,
        availability: journey.availability,
        state: journeys.find((row) => row.journeyKey === journey.key)?.state,
      })),
      steps: steps.map(({ key, journey, title, route, fields, state: stepState }) => ({ key, journey, title, route, fields, state: stepState })),
      prompts,
    };
  }
}

function versionConflict() {
  return new ConflictException({
    statusCode: HttpStatus.CONFLICT,
    error: 'ONBOARDING_VERSION_CONFLICT',
    message: 'Your onboarding changed since you last loaded it. Reload and try again.',
  });
}
