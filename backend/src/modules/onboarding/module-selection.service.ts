import { BadRequestException, HttpStatus, Injectable } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, type Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { CONSENT_PURPOSES } from '../consent/consent-purposes.js';
import { ConsentService } from '../consent/consent.service.js';
import { ConditionCatalogue } from '../condition-modules/condition-catalogue.js';
import { HelpResourcesService } from '../safety/help-resources.service.js';
import { type ModuleDefinition, isModuleKey } from './module-registry.js';
import { type ActiveJourney, type ModuleOrigin, type ResolvedModule, resolveModuleStates } from './module-state.js';

type Tx = Prisma.TransactionClient;

export interface ConsentRequirement {
  purposeKey: string;
  title: string;
  /** Whether her current consent covers it (from `checkConsent`); never changed here. */
  granted: boolean;
}

export interface ModuleView {
  key: string;
  title: string;
  availability: ModuleDefinition['availability'];
  plannedMilestone: string | null;
  enabled: boolean;
  origin: ModuleOrigin;
  consentRequirements: ConsentRequirement[];
  /** Present only on a condition module no clinician has reviewed (preview, M10.2). */
  reviewStatus?: 'NOT_CLINICALLY_REVIEWED';
}

/**
 * Her modules (M1.6, IDN-094, PAH-051, PAH-053; plan §4).
 *
 * Only her explicit choices are stored. A module without a stored choice is
 * enabled if one of her ENABLED journeys enables it, otherwise it follows the
 * cold-start default (D3). Journeys therefore never override her choice, and
 * withdrawing a journey returns its modules to their default.
 *
 * Disabling is experience-only (D5): nothing here touches records, consent,
 * shares or access control. Owner-only by construction (plan §5, D8): every
 * method acts on the signed-in user's own rows.
 */
@Injectable()
export class ModuleSelectionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly consentService: ConsentService,
    private readonly conditions: ConditionCatalogue,
    private readonly help: HelpResourcesService,
  ) {}

  async listMine(userId: string): Promise<ModuleView[]> {
    return this.prisma.$transaction(async (tx) => {
      const resolved = await this.resolve(tx, userId);
      return Promise.all(resolved.map((module) => this.view(userId, module, tx)));
    });
  }

  async setMine(userId: string, moduleKey: string, enabled: boolean): Promise<ModuleView> {
    if (!isModuleKey(moduleKey)) {
      throw new BadRequestException({ statusCode: HttpStatus.BAD_REQUEST, error: 'MODULE_UNKNOWN', message: 'Unknown module.' });
    }
    const definition = this.conditions.modules().find((module) => module.key === moduleKey)!;
    if (enabled && definition.availability !== 'AVAILABLE') {
      throw new BadRequestException({
        statusCode: HttpStatus.BAD_REQUEST,
        error: 'MODULE_NOT_AVAILABLE',
        message: 'This module is not available yet.',
      });
    }
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.moduleSelection.upsert({
        where: { userId_moduleKey: { userId, moduleKey } },
        create: { userId, moduleKey, state: enabled ? 'ENABLED' : 'DISABLED' },
        update: { state: enabled ? 'ENABLED' : 'DISABLED', changedAt: new Date() },
      });
      // Content-free: the opaque row ID, never the module key (D8).
      await this.auditService.record(
        {
          subjectId: userId,
          actorId: userId,
          action: AuditAction.UPDATE,
          resourceType: 'MODULE_SELECTION',
          resourceId: row.id,
          metadata: { operation: 'module_selection_changed' },
        },
        tx,
      );
      const resolved = (await this.resolve(tx, userId)).find((module) => module.definition.key === moduleKey);
      return this.view(userId, resolved as ResolvedModule, tx);
    });
  }

  /**
   * The experience configuration (PAH-051): her ENABLED journeys, then her
   * enabled modules, in catalogue order, from explicit choices only.
   * INTERESTED journeys are listed apart and enable nothing. No suggestions
   * (D6) and no inferred signals.
   */
  async experience(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const journeys = await this.activeJourneys(tx, userId);
      const resolved = await this.resolve(tx, userId, journeys);
      const inCatalogueOrder = (state: 'ENABLED' | 'INTERESTED') =>
        Object.values(this.conditions.journeys()).filter((journey) => journeys.some((choice) => choice.journeyKey === journey.key && choice.state === state)).map(
          (journey) => ({ key: journey.key, title: journey.title, availability: journey.availability }),
        );
      // a real row of hers that her choice rests on, so a statement about her choices can point at a record (M14.5)
      const journeyRow = await tx.journeySelection.findFirst({ where: { userId, withdrawnAt: null }, orderBy: { id: 'asc' }, select: { id: true } });
      const moduleRow = journeyRow ? null : await tx.moduleSelection.findFirst({ where: { userId }, orderBy: { id: 'asc' }, select: { id: true } });
      const anchor = journeyRow ? { table: 'JourneySelection' as const, id: journeyRow.id } : moduleRow ? { table: 'ModuleSelection' as const, id: moduleRow.id } : null;
      return {
        anchor,
        journeys: inCatalogueOrder('ENABLED'),
        modules: resolved
          .filter((module) => module.enabled)
          .map((module) => ({ key: module.definition.key, title: module.definition.title, origin: module.origin })),
        interestedJourneys: inCatalogueOrder('INTERESTED'),
      };
    });
  }

  private activeJourneys(tx: Tx, userId: string) {
    return tx.journeySelection.findMany({ where: { userId, withdrawnAt: null }, select: { journeyKey: true, state: true } });
  }

  private async resolve(tx: Tx, userId: string, journeys?: Array<{ journeyKey: string; state: string }>): Promise<ResolvedModule[]> {
    const choices = await tx.moduleSelection.findMany({ where: { userId } });
    const active = journeys ?? (await this.activeJourneys(tx, userId));
    const modules = this.conditions.modules();
    // Checked when used (M10.8, H10): only a released module that needs help resources asks for them.
    const gated = modules.some((module) => this.conditions.needsHelpResource(module.key));
    const available = gated && (await this.help.hasVerified()) ? this.conditions.modules(true) : modules;
    return resolveModuleStates(choices, active as ActiveJourney[], this.conditions.journeys(), available);
  }

  /**
   * The module to ask her about for a condition she has just recorded (M10.4, D2): one that is open, asks to be offered,
   * and she has neither switched on nor off. Switching it off is how "do not ask again" is remembered.
   */
  async offerFor(userId: string, condition: { termVocabulary?: string | null; termCode?: string | null }, options: { everyModule?: boolean } = {}) {
    if (condition.termVocabulary !== 'condition-module' || !condition.termCode) return null;
    const definition = this.conditions.offeredFor(condition.termCode, options.everyModule);
    if (!definition || (this.conditions.needsHelpResource(definition.key) && !(await this.help.hasVerified()))) return null;
    return this.prisma.$transaction(async (tx) => {
      const module = (await this.resolve(tx, userId)).find((item) => item.definition.key === definition.key)!;
      if (module.enabled || module.origin === 'HER_CHOICE') return null;
      return {
        moduleKey: module.definition.key,
        title: module.definition.title,
        ...(this.conditions.release(definition.key) === 'PREVIEW' ? { reviewStatus: 'NOT_CLINICALLY_REVIEWED' as const } : {}),
      };
    });
  }

  /** Whether she has switched this module on, or a journey or default has. */
  async isEnabled(tx: Tx, userId: string, moduleKey: string): Promise<boolean> {
    return (await this.resolve(tx, userId)).some((module) => module.definition.key === moduleKey && module.enabled);
  }

  private async view(userId: string, module: ResolvedModule, tx: Tx): Promise<ModuleView> {
    const { definition } = module;
    const consentRequirements: ConsentRequirement[] = [];
    if (module.enabled) {
      for (const purposeKey of definition.consentPurposes) {
        const purpose = CONSENT_PURPOSES[purposeKey];
        // Reported only: activation never grants or changes consent.
        const check = await this.consentService.checkConsent(userId, purpose.consentType, purpose.key, tx);
        consentRequirements.push({ purposeKey, title: purpose.title, granted: check.authorized });
      }
    }
    return {
      key: definition.key,
      title: definition.title,
      availability: definition.availability,
      plannedMilestone: definition.plannedMilestone ?? null,
      enabled: module.enabled,
      origin: module.origin,
      consentRequirements,
      ...(this.conditions.release(definition.key) === 'PREVIEW' ? { reviewStatus: 'NOT_CLINICALLY_REVIEWED' as const } : {}),
    };
  }
}
