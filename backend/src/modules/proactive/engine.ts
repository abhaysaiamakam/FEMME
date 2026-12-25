import { AnalysisReadinessService } from './analysis-readiness.service.js';
import { Inject, Injectable, Logger } from '@nestjs/common';

import { ConsentService } from '../consent/consent.service.js';
import { CONSENT_PURPOSES } from '../consent/consent-purposes.js';
import { ExperienceContextService } from '../experience/experience-context.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationCategory } from '../../generated/prisma/client.js';
import type { Candidate, SupportRef } from './candidate.js';
import { DOMAINS } from './domain-registry.js';
import { isLanguage } from './copy/templates.js';
import { localDay } from './policy/caps.js';
import { POLICY, type PolicyConfig } from './policy/config.js';
import { decide, shouldWithdraw, type DecideResult } from './policy/decide.js';
import type { KindStatLike } from './policy/kind-stats.js';
import type { RefState } from './policy/support.js';
import { isKindKey, KIND_KEYS, KINDS, type KindKey } from './proactive-kinds.js';
import { PROACTIVE_PROVIDERS, validateProviders, type ProactiveProvider, type ProviderContext } from './provider.js';
import { ProactiveStore } from './proactive-store.js';
import { readSettings } from './settings.js';

export interface RunCounts {
  created: number;
  held: number;
  suppressed: number;
  withdrawn: number;
  providerFailures: number;
  /** Why the whole pass did nothing, when it did nothing. */
  skipped: string | null;
}

const SUPPRESSED = /^(CONTEXT_|SAFETY_|CRISIS_|SUBJECT_|MODULE_|DOMAIN_|TONE_|MASTER_OFF|KIND_OFF|KIND_PAUSED|NO_CONSENT)/;
const DAY = 86_400_000;
const ISO_WEEK = (day: string): string => {
  const date = new Date(`${day}T00:00:00.000Z`);
  const dow = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - dow + 3);
  const first = new Date(Date.UTC(date.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((date.getTime() - first.getTime()) / DAY - 3 + ((first.getUTCDay() + 6) % 7)) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
};

/**
 * The Proactive Intelligence Engine for one woman (M14.4 stage D; D3 to D12, D25, D26). Sense: every provider whose domain she consented to
 * and whose kinds she switched on. Understand: what is true now about each thing a candidate rests on. Decide: the pure policy. Say: the
 * observation, the pointer notification or the digest, and a decision logged as codes. It reads records only through the providers, her
 * choices only through the one Experience Context, and never calls a language model. One provider failing never stops the others.
 */
@Injectable()
export class ProactiveEngine {
  private readonly logger = new Logger(ProactiveEngine.name);
  private readonly byKind = new Map<KindKey, ProactiveProvider>();

  constructor(
    private readonly store: ProactiveStore,
    private readonly experience: ExperienceContextService,
    private readonly consent: ConsentService,
    private readonly notifications: NotificationsService,
    private readonly readiness: AnalysisReadinessService,
    @Inject(PROACTIVE_PROVIDERS) private readonly providers: ProactiveProvider[],
  ) {
    const problems = validateProviders(providers);
    if (problems.length > 0) throw new Error(`The proactive providers break their contract: ${problems.join('; ')}`);
    for (const provider of providers) for (const kind of provider.kinds) this.byKind.set(kind, provider);
  }

  /** The domains this woman has agreed to (D16): a provider of any other domain is not asked. */
  private async consentedDomains(userId: string): Promise<Set<string>> {
    const ok = new Set<string>();
    const asked = new Map<string, boolean>();
    for (const provider of this.providers) {
      const purpose = DOMAINS[provider.domain].consentPurpose;
      if (purpose === null) continue;
      if (!asked.has(purpose)) {
        const spec = (CONSENT_PURPOSES as Record<string, { consentType: string; key: string }>)[purpose];
        asked.set(purpose, spec ? (await this.consent.checkConsent(userId, spec.consentType, spec.key)).authorized : false);
      }
      if (asked.get(purpose)) ok.add(provider.domain);
    }
    return ok;
  }

  /** What is true now about every reference an item rests on, asked of the provider that made it. */
  private async statesFor(userId: string, groups: ReadonlyMap<ProactiveProvider, readonly SupportRef[]>): Promise<Map<string, RefState>> {
    const states = new Map<string, RefState>();
    for (const [provider, support] of groups) {
      try {
        for (const [key, value] of await provider.states(userId, support)) states.set(key, value);
      } catch (error) {
        this.logger.warn({ msg: 'proactive provider could not give states', provider: provider.id, error: error instanceof Error ? error.name : 'unknown' });
      }
    }
    return states;
  }

  /**
   * One pass for one woman. `lookNow` is her own request (D24): her master switch is not needed, any kind may be looked for if she chose
   * none, the passive caps and window do not apply, nothing is notified, and the items are kept for her to keep or discard.
   */
  async runForWoman(userId: string, now = new Date(), options: { lookNow?: boolean; cfg?: PolicyConfig; runId?: string } = {}): Promise<RunCounts> {
    const cfg = options.cfg ?? POLICY;
    const counts: RunCounts = { created: 0, held: 0, suppressed: 0, withdrawn: 0, providerFailures: 0, skipped: null };
    const exp = await this.experience.read(userId);
    const settings = readSettings(exp.chosen);
    if (!settings.switches.master && !options.lookNow) {
      counts.skipped = 'MASTER_OFF';
      return counts;
    }
    const kinds = options.lookNow && settings.switches.kinds.size === 0 ? new Set<KindKey>(KIND_KEYS) : settings.switches.kinds;
    const language = isLanguage(exp.language) ? exp.language : 'en';

    // 1 withdraw what no longer stands, so it cannot count against the caps as a live item
    counts.withdrawn += await this.revalidate(userId, now, cfg, options.runId);

    const consented = await this.consentedDomains(userId);
    // D21: ask for an approved analysis her records may support, so the findings pipeline can produce what is noticed below
    if (!options.lookNow && kinds.has('ANALYSIS_READY') && consented.has('FINDINGS')) await this.readiness.requestFor(userId, now, cfg, options.runId);
    const ctx: ProviderContext = { userId, now, timeZone: exp.timeZone, language, cfg, kinds };
    const candidates: Candidate[] = [];
    const makers = new Map<string, ProactiveProvider>();
    for (const provider of this.providers) {
      if (!consented.has(provider.domain)) { counts.suppressed += 1; await this.log(userId, now, provider.kinds[0] as KindKey, 'SUPPRESSED', [`NO_CONSENT_${provider.domain}`], cfg, options.runId); continue; }
      if (!provider.kinds.some((kind) => kinds.has(kind))) continue;
      try {
        for (const candidate of await provider.detect(ctx)) {
          if (!kinds.has(candidate.kind)) continue;
          candidates.push(candidate);
          makers.set(candidate.dedupeKey, provider);
        }
      } catch (error) {
        counts.providerFailures += 1;
        this.logger.warn({ msg: 'proactive provider failed', provider: provider.id, error: error instanceof Error ? error.name : 'unknown' });
      }
    }
    if (candidates.length === 0) {
      if (!options.lookNow) await this.sendDigest(userId, settings.switches.digest, exp.timeZone, now);
      return counts;
    }

    const groups = new Map<ProactiveProvider, SupportRef[]>();
    for (const candidate of candidates) {
      const provider = makers.get(candidate.dedupeKey) as ProactiveProvider;
      groups.set(provider, [...(groups.get(provider) ?? []), ...candidate.support]);
    }
    const [states, history, stats, threads, context, safetyRefs] = await Promise.all([
      this.statesFor(userId, groups),
      this.store.history(userId, new Date(now.getTime() - 8 * DAY)),
      this.store.kindStats(userId),
      this.store.threads(userId, [...new Set(candidates.map((candidate) => candidate.threadKey))]),
      this.store.contextFacts(userId, { modulesEnabled: new Set(exp.modules), discreet: settings.discreet, sensitiveNotifyAllowed: settings.sensitiveNotify }),
      this.store.safetyRefs(userId, now),
    ]);
    const kindStats = new Map<KindKey, KindStatLike & { daysSinceOpen: number | null }>();
    for (const [kind, stat] of stats) kindStats.set(kind, { ...stat, daysSinceOpen: null });

    const result: DecideResult = decide({
      now, timeZone: exp.timeZone, cfg, switches: { ...settings.switches, kinds, master: settings.switches.master || options.lookNow === true }, candidates, states, history, kindStats, threads, context, safetyRefs, lookNow: options.lookNow,
    });

    const day = new Date(`${localDay(now, exp.timeZone)}T00:00:00.000Z`);
    for (const item of result.create) {
      const { row, created } = await this.store.create({
        userId, kind: item.candidate.kind, subjectKey: item.candidate.subjectKey, threadKey: item.candidate.threadKey, supportClass: item.candidate.supportClass,
        support: item.candidate.support, whyCode: item.candidate.whyCode, reasonCodes: item.reasonCodes, templateKey: item.candidate.kind, templateVersion: 1,
        params: item.candidate.params, language, policyVersion: cfg.version, dedupeKey: item.candidate.dedupeKey, delivery: item.delivery,
        sensitive: item.candidate.sensitivity.length > 0, sensitivity: item.candidate.sensitivity, validFrom: now, validUntil: item.candidate.validUntil,
      });
      if (!created) { counts.held += 1; await this.log(userId, now, item.candidate.kind, 'HELD', ['DUPLICATE'], cfg, options.runId, row.id, day); continue; }
      counts.created += 1;
      await this.log(userId, now, item.candidate.kind, 'CREATED', item.reasonCodes, cfg, options.runId, row.id, day);
      if (row.delivery === 'NOTIFY') await this.pointToItem(userId, row.id, now);
    }
    for (const held of result.held) {
      const outcome = held.reasons.some((reason) => SUPPRESSED.test(reason)) ? 'SUPPRESSED' : 'HELD';
      if (outcome === 'SUPPRESSED') counts.suppressed += 1;
      else counts.held += 1;
      await this.log(userId, now, held.kind, outcome, held.reasons, cfg, options.runId, undefined, day);
    }
    if (!options.lookNow) await this.sendDigest(userId, settings.switches.digest, exp.timeZone, now);
    return counts;
  }

  /**
   * Asks again of every item still shown whether what it rests on still holds (D4, D26): the finding, the record, the time, the safety path and
   * the context. Takes back what does not, counts it, and closes a notification still waiting. Cheap: only items that are live.
   */
  async revalidate(userId: string, now = new Date(), cfg: PolicyConfig = POLICY, runId?: string, onlyId?: string): Promise<number> {
    const items = (await this.store.activeItems(userId)).filter((item) => onlyId === undefined || item.id === onlyId);
    if (items.length === 0) return 0;
    const exp = await this.experience.read(userId);
    const settings = readSettings(exp.chosen);
    const groups = new Map<ProactiveProvider, SupportRef[]>();
    for (const item of items) {
      const provider = isKindKey(item.kind) ? this.byKind.get(item.kind) : undefined;
      if (provider) groups.set(provider, [...(groups.get(provider) ?? []), ...(item.support as unknown as SupportRef[])]);
    }
    const [states, context, safetyRefs] = await Promise.all([
      this.statesFor(userId, groups),
      this.store.contextFacts(userId, { modulesEnabled: new Set(exp.modules), discreet: settings.discreet, sensitiveNotifyAllowed: settings.sensitiveNotify }),
      this.store.safetyRefs(userId, now),
    ]);
    let withdrawn = 0;
    const day = new Date(`${localDay(now, exp.timeZone)}T00:00:00.000Z`);
    for (const item of items) {
      if (!isKindKey(item.kind)) continue;
      const spec = KINDS[item.kind];
      const reason = shouldWithdraw(
        { support: item.support as unknown as SupportRef[], supportClass: item.supportClass as never, validUntil: item.validUntil, kind: item.kind, sensitivity: item.sensitivity as never, domain: spec.domain, tone: spec.tone, needsDomains: [] },
        states, context, safetyRefs, now, cfg,
      );
      if (!reason) continue;
      const expired = reason === 'EXPIRED';
      if (expired) {
        await this.store.expireDue(now);
        continue;
      }
      if (await this.store.withdraw(userId, item.id, reason, now)) {
        withdrawn += 1;
        await this.log(userId, now, item.kind, 'WITHDRAWN', [reason], cfg, runId, item.id, day);
        if (item.notificationId && item.delivery === 'NOTIFY') await this.notifications.closeWaiting(userId, item.notificationId, 'PROACTIVE_WITHDRAWN');
      }
    }
    return withdrawn;
  }

  /** One pointer notification for one item: the same generic words whatever it is, planned through the ordinary notification rules. */
  private async pointToItem(userId: string, itemId: string, now: Date): Promise<void> {
    const outcome = await this.notifications.plan({ userId, type: 'proactive.observation', category: NotificationCategory.HEALTH_INSIGHTS, templateVersion: 1, subjectRef: itemId, maxDelayMs: 2 * DAY }, now);
    if (outcome.planned) await this.store.setNotification(itemId, outcome.id);
  }

  /**
   * A digest for the items made for her under her daily or weekly choice (D27): one pointer for the period, so many items never mean many
   * pings. The notification rules make the key (the day or the week), so a second pass in the same period makes nothing more.
   */
  private async sendDigest(userId: string, mode: 'EACH' | 'DAILY' | 'WEEKLY', timeZone: string, now: Date): Promise<void> {
    if (mode === 'EACH') return;
    const waiting = await this.store.digestWaiting(userId, new Date(now.getTime() - 8 * DAY));
    if (waiting.length === 0) return;
    const today = localDay(now, timeZone);
    const window = mode === 'DAILY' ? today : ISO_WEEK(today);
    const outcome = await this.notifications.plan({ userId, type: 'proactive.digest', category: NotificationCategory.HEALTH_INSIGHTS, templateVersion: 1, subjectRef: 'digest', window, maxDelayMs: 2 * DAY }, now);
    if (outcome.planned) for (const item of waiting) await this.store.setNotification(item.id, outcome.id);
  }

  private async log(userId: string, now: Date, kind: KindKey, outcome: 'CREATED' | 'HELD' | 'SUPPRESSED' | 'WITHDRAWN', reasons: readonly string[], cfg: PolicyConfig, runId?: string, observationId?: string, day?: Date): Promise<void> {
    await this.store.logDecision({ userId, day: day ?? new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`), kind, outcome, reasons, policyVersion: cfg.version, observationId, runId });
  }
}

