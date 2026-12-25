import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import type { AiCategory } from '../../generated/prisma/client.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import type { PermissionScope } from '../access-control/constants/permission-scopes.js';
import type { AuthorizationDenialReason } from '../access-control/types/authorization.types.js';
import { AI_CATEGORY_CATALOGUE } from '../ai-platform/ai-categories.js';
import { AiSettingsService } from '../ai-platform/ai-settings.service.js';
import { CrossConditionDataLayer } from '../cross-condition/cross-condition-data-layer.service.js';
import type { CxiDataset, DomainReport, SourceRow } from '../cross-condition/dataset.types.js';
import { FindingInputReader } from '../findings/finding-input-reader.js';
import { DEFAULT_TIME_ZONE } from '../health-profile/language-registry.js';
import { todayIn } from '../pregnancy-dating/pregnancy-dating-summary.js';
import { arrange, factOf, type AiFact } from './ai-facts.js';
import { domainsOf, scopesOf } from './ai-category-registry.js';

/** The longer window the series use (amendment 1, D18). Engineering value. */
export const SERIES_DAYS = 730;
/** The reading window (plan D4): spans overlapping the last 180 days, and everything that describes her. Engineering value. */
export const RETRIEVAL_WINDOW_DAYS = 180;
const RESOURCE_TYPE = 'AI_CONTEXT';
const RESOURCE_ID = 'ai-context/1';

export type LeftOutReason = 'NOT_ALLOWED_BY_HER' | 'NOT_AVAILABLE' | 'NOT_REQUESTED' | 'ACCESS_DENIED' | 'TIME_BUDGET' | 'READ_FAILED';

/** How long a request may spend reading her records before what is unfinished is left out and said (plan D16). Engineering value. */
export const RETRIEVAL_BUDGET_MS = 4000;
/** How many kinds are read at once (plan D16). */
export const RETRIEVAL_CONCURRENCY = 3;

export interface RawRetrieval {
  /** What was read, by table, for the longer series window; internal to the orchestrator and never part of what is given to FEMME AI. */
  rows: ReadonlyMap<string, readonly SourceRow[]>;
  today: string;
  facts: Array<Omit<AiFact, 'token'>>;
  used: AiCategory[];
  leftOut: Array<{ category: AiCategory; reason: LeftOutReason; detail?: AuthorizationDenialReason }>;
  window: { from: string; to: string };
  /** What the reading found per domain, for the coverage report: counts, never records. */
  reports: DomainReport[];
  timeMs: number;
}

export interface RetrievalResult {
  facts: AiFact[];
  used: AiCategory[];
  leftOut: Array<{ category: AiCategory; reason: LeftOutReason; detail?: AuthorizationDenialReason }>;
  /** Facts that did not fit the limits. */
  dropped: number;
  window: { from: string; to: string };
}

export interface RetrievalOptions {
  /** The days of records read for facts; default 180, never above 730. */
  windowDays?: number;
  budgetMs?: number;
}

const shiftDay = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00.000Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * Reads her records for FEMME AI (M13.2 plan D3, D4, D15). For each category: it must be one FEMME AI can use at all, she must have
 * allowed it (her AI consent **and** her category consent, checked now, never cached), the requested categories must include it, and
 * `AccessControlService` must grant its scopes under the AI purpose. Only then are its domains read, through the same registry, columns,
 * trust filter and normalisation the cross-condition layer uses, and turned into short facts, each with a reference to its record.
 * Nothing is read for a category left out; the result says which were left out and why.
 */
@Injectable()
export class AiRetrievalService {
  private readonly logger = new Logger(AiRetrievalService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly reader: FindingInputReader,
    private readonly layer: CrossConditionDataLayer,
    private readonly settings: AiSettingsService,
  ) {}

  protected now(): Date {
    return new Date();
  }

  private async decide(userId: string, scopes: readonly PermissionScope[]) {
    return this.prisma.$transaction((tx) =>
      this.accessControl.authorize(tx, { actorId: userId, ownerId: userId, resourceType: RESOURCE_TYPE, resourceId: RESOURCE_ID, action: 'READ', requiredScopes: [...scopes], purpose: 'AI_HEALTH_ASSISTANCE' }),
    );
  }

  /** The same records for the longer window the series need: no new read, only the placement in time again. */
  longitudinal(raw: RawRetrieval): CxiDataset | null {
    if (raw.rows.size === 0) return null;
    return this.layer.assemble(raw.rows, { from: shiftDay(raw.today, -SERIES_DAYS), to: raw.today }, raw.today);
  }

  /** The facts as arranged for a request that has no others: tokens given, limits applied. */
  async retrieve(userId: string, requested?: readonly AiCategory[]): Promise<RetrievalResult> {
    const raw = await this.retrieveRaw(userId, requested);
    const arranged = arrange(raw.facts);
    return { facts: arranged.facts, used: raw.used, leftOut: raw.leftOut, dropped: arranged.dropped, window: raw.window };
  }

  /** Today where she is (her own zone if she set one). */
  async todayFor(userId: string): Promise<string> {
    const preferences = await this.prisma.userPreferences.findUnique({ where: { userId }, select: { timeZone: true } });
    return todayIn(this.now(), preferences?.timeZone ?? DEFAULT_TIME_ZONE);
  }

  private budget(options: RetrievalOptions): number {
    const configured = Number(process.env.FEMME_AI_RETRIEVAL_BUDGET_MS);
    const fallback = Number.isFinite(configured) && configured >= 20 && configured <= 60_000 ? configured : RETRIEVAL_BUDGET_MS;
    return options.budgetMs ?? fallback;
  }

  /**
   * `requested` limits the request to the categories the question needs; omitted means every category. Facts have no tokens yet: the
   * orchestrator adds its own before arranging. Kinds are read a few at a time inside a time budget: one that does not finish, or fails,
   * is left out and said, and the rest of the request goes ahead (plan D16).
   */
  async retrieveRaw(userId: string, requested?: readonly AiCategory[], options: RetrievalOptions = {}): Promise<RawRetrieval> {
    const started = Date.now();
    const deadline = started + this.budget(options);
    const windowDays = Math.min(Math.max(options.windowDays ?? RETRIEVAL_WINDOW_DAYS, 1), SERIES_DAYS);
    const preferences = await this.prisma.userPreferences.findUnique({ where: { userId }, select: { timeZone: true } });
    const today = todayIn(this.now(), preferences?.timeZone ?? DEFAULT_TIME_ZONE);
    const window = { from: shiftDay(today, -windowDays), to: today };
    const allowed = new Set(await this.settings.allowedCategories(userId));

    type Outcome = { category: AiCategory; used: true; rows: Array<[string, SourceRow[]]> } | { category: AiCategory; used: false; reason: LeftOutReason; detail?: AuthorizationDenialReason };
    const outcomes = new Map<AiCategory, Outcome>();
    const toRead: AiCategory[] = [];
    for (const entry of AI_CATEGORY_CATALOGUE) {
      const category = entry.category;
      if (!entry.available) outcomes.set(category, { category, used: false, reason: 'NOT_AVAILABLE' });
      else if (requested && !requested.includes(category)) outcomes.set(category, { category, used: false, reason: 'NOT_REQUESTED' });
      else if (!allowed.has(category)) outcomes.set(category, { category, used: false, reason: 'NOT_ALLOWED_BY_HER' });
      else toRead.push(category);
    }

    const readOne = async (category: AiCategory, state: { cancelled: boolean }): Promise<Outcome> => {
      const decision = await this.decide(userId, scopesOf(category));
      if (!decision.authorized) return { category, used: false, reason: 'ACCESS_DENIED', detail: decision.reason };
      const rows: Array<[string, SourceRow[]]> = [];
      for (const domain of domainsOf(category)) {
        // a kind the request has given up on is not read any further: nothing is read for a request that has moved on
        if (state.cancelled) return { category, used: false, reason: 'TIME_BUDGET' };
        rows.push([domain.table, (await this.reader.readTable(userId, domain.table, domain.columns)).rows as SourceRow[]]);
      }
      return { category, used: true, rows };
    };
    const withinBudget = (category: AiCategory): Promise<Outcome> =>
      new Promise((resolve) => {
        const state = { cancelled: false };
        const left = deadline - Date.now();
        if (left <= 0) return resolve({ category, used: false, reason: 'TIME_BUDGET' });
        const timer = setTimeout(() => {
          state.cancelled = true;
          resolve({ category, used: false, reason: 'TIME_BUDGET' });
        }, left);
        readOne(category, state).then(
          (outcome) => {
            clearTimeout(timer);
            resolve(outcome);
          },
          (error: unknown) => {
            clearTimeout(timer);
            // the kind and the fact that it failed; never the error's own words, which may carry data
            this.logger.warn({ msg: 'ai retrieval: a kind could not be read', category, error: error instanceof Error ? error.name : 'unknown' });
            resolve({ category, used: false, reason: 'READ_FAILED' });
          },
        );
      });
    const queue = [...toRead];
    await Promise.all(
      Array.from({ length: Math.min(RETRIEVAL_CONCURRENCY, queue.length) }, async () => {
        for (let category = queue.shift(); category !== undefined; category = queue.shift()) outcomes.set(category, await withinBudget(category));
      }),
    );

    const used: AiCategory[] = [];
    const leftOut: RawRetrieval['leftOut'] = [];
    const rowsByTable = new Map<string, readonly SourceRow[]>();
    const categoryOfDomainKey = new Map<string, AiCategory>();
    for (const entry of AI_CATEGORY_CATALOGUE) {
      const outcome = outcomes.get(entry.category)!;
      if (outcome.used) {
        used.push(entry.category);
        for (const [table, rows] of outcome.rows) rowsByTable.set(table, rows);
        for (const domain of domainsOf(entry.category)) categoryOfDomainKey.set(domain.key, entry.category);
      } else leftOut.push({ category: entry.category, reason: outcome.reason, ...(outcome.detail ? { detail: outcome.detail } : {}) });
    }
    if (rowsByTable.size === 0) return { rows: rowsByTable, today, facts: [], used, leftOut, window, reports: [], timeMs: Date.now() - started };

    const dataset = this.layer.assemble(rowsByTable, window, today);
    const facts: Array<Omit<AiFact, 'token'>> = [];
    for (const item of [...dataset.observations, ...dataset.spans]) {
      const category = categoryOfDomainKey.get(item.domain);
      // a record of a domain whose category was not used is never turned into a fact, whatever the layer returned
      if (category) facts.push(factOf(category, item));
    }
    return { rows: rowsByTable, today, facts, used, leftOut, window, reports: dataset.quality.domains, timeMs: Date.now() - started };
  }
}
