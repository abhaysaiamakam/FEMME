import { BadRequestException, ConflictException, HttpException, HttpStatus, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { ProactiveObservation } from '../../generated/prisma/client.js';

import { CheckInSchedulesService } from '../check-ins/check-in-schedules.service.js';
import { ExperienceContextService, type ExperienceContext } from '../experience/experience-context.service.js';
import { PreferenceStoreService } from '../experience/preference-store.service.js';
import { render } from './copy/render.js';
import { isLanguage } from './copy/templates.js';
import { DOMAIN_WORDS, sentenceFor } from './copy/reasons.js';
import { ReportsService } from '../reports/reports.service.js';
import { ProactiveEngine } from './engine.js';
import { DOMAINS } from './domain-registry.js';
import { localDay } from './policy/caps.js';
import { POLICY } from './policy/config.js';
import { isKindKey, KIND_KEYS, KINDS, type KindKey } from './proactive-kinds.js';
import { DISMISS_REASONS, ProactiveStore, type ObservationAction } from './proactive-store.js';
import { PROACTIVE_PROVIDERS, type ProactiveProvider } from './provider.js';
import { readSettings } from './settings.js';

/** "Prepare a summary" opens a prefilled draft report (M9.3); it is offered on the kinds that lead to a visit or a conversation. */
export const REPORTS_AVAILABLE = true;

export const PRESETS = {
  OFF: { master: 'OFF', kinds: [] as string[], notify: [] as string[], digest: 'WEEKLY' },
  QUIET: { master: 'ON', kinds: ['NOTICE_CHANGE', 'REVIEW_PATTERN', 'FOLLOW_UP_EPISODE', 'INCOMPLETE_RECORD', 'DOCUMENT_REVIEW_PENDING', 'APPOINTMENT_PREP'], notify: [] as string[], digest: 'WEEKLY' },
  BALANCED: { master: 'ON', kinds: ['MORE_NEEDED', 'PATTERN_HEADS_UP', 'NOTICE_CHANGE', 'REVIEW_PATTERN', 'FOLLOW_UP_EPISODE', 'INCOMPLETE_RECORD', 'DOCUMENT_REVIEW_PENDING', 'APPOINTMENT_PREP', 'MEDICATION_LIST_CHECK', 'ANALYSIS_READY', 'MILESTONE_EDUCATION'], notify: ['APPOINTMENT_PREP', 'DOCUMENT_REVIEW_PENDING'], digest: 'WEEKLY' },
  FULL: { master: 'ON', kinds: [...KIND_KEYS] as string[], notify: ['APPOINTMENT_PREP', 'DOCUMENT_REVIEW_PENDING', 'NOTICE_CHANGE', 'REVIEW_PATTERN', 'FOLLOW_UP_EPISODE', 'INCOMPLETE_RECORD', 'MEDICATION_LIST_CHECK', 'ANALYSIS_READY'], digest: 'EACH' },
} as const;
export type PresetKey = keyof typeof PRESETS;
const PRESET_WORDS: Record<PresetKey, string> = {
  OFF: 'FEMME does not point things out by itself.',
  QUIET: 'FEMME points a few useful things out, only inside the app, and never sends a notification.',
  BALANCED: 'FEMME points useful things out inside the app, and sends one notification a week for the more important ones.',
  FULL: 'FEMME points everything it notices out, and sends a notification for each of the more important ones.',
};

export interface ItemAction { type: 'OPEN_RECORDS' | 'TALK_WITH_AI' | 'PREPARE_SUMMARY' | 'DISMISS' | 'SNOOZE' | 'PAUSE_KIND'; available: boolean; detail?: unknown }

const PREPARES: readonly KindKey[] = ['APPOINTMENT_PREP', 'REVIEW_PATTERN', 'PERIODIC_SUMMARY'];

@Injectable()
export class ProactiveService {
  constructor(
    private readonly store: ProactiveStore,
    private readonly engine: ProactiveEngine,
    private readonly experience: ExperienceContextService,
    private readonly preferences: PreferenceStoreService,
    private readonly schedules: CheckInSchedulesService,
    private readonly reports: ReportsService,
    @Inject(PROACTIVE_PROVIDERS) private readonly providers: ProactiveProvider[],
  ) {}

  /** One item as she sees it: her words in her language, what it rests on, and what she can do next. */
  view(row: ProactiveObservation, exp: ExperienceContext, language?: string) {
    const kind = row.kind as KindKey;
    const words = render(kind, language ?? exp.language, row.params as Record<string, number | string>);
    const brief = exp.explanationDetail === 'BRIEF';
    return {
      id: row.id, kind: row.kind, status: row.status, version: row.version, createdAt: row.createdAt, validUntil: row.validUntil, snoozedUntil: row.snoozedUntil,
      title: words.title, lines: brief ? [words.lines[0]] : words.lines, why: words.why, spoken: words.spoken, language: words.language, languageFallback: words.fallback,
      sensitive: row.sensitive, delivery: row.delivery,
      /** What it rests on: references she can open, never a value. */
      support: row.support, estimate: KINDS[kind]?.estimate ?? false,
      actions: this.actionsOf(row),
    };
  }

  private actionsOf(row: ProactiveObservation): ItemAction[] {
    const kind = row.kind as KindKey;
    const actions: ItemAction[] = [{ type: 'OPEN_RECORDS', available: true, detail: row.support }, { type: 'TALK_WITH_AI', available: true }, { type: 'DISMISS', available: true }, { type: 'SNOOZE', available: true }, { type: 'PAUSE_KIND', available: true }];
    if (PREPARES.includes(kind)) actions.splice(2, 0, { type: 'PREPARE_SUMMARY', available: REPORTS_AVAILABLE });
    return actions;
  }

  /** `language` is a display choice for this request (her saved language is English until translations are published), never stored. */
  async list(userId: string, options: { active?: boolean; limit?: number; language?: string } = {}) {
    const [rows, exp] = await Promise.all([this.store.list(userId, options), this.experience.read(userId)]);
    const language = options.language ?? exp.language;
    return { items: rows.map((row) => this.view(row, exp, language)), language: isLanguage(language) ? language : 'en' };
  }

  /** Opening re-checks what the item rests on, so she is never shown what has stopped being true (D4). */
  async open(userId: string, id: string, expectedVersion?: number) {
    const row = await this.store.getOwned(userId, id);
    if (!row) throw new NotFoundException('That item was not found.');
    if (['NEW', 'SEEN', 'OPENED', 'SNOOZED'].includes(row.status)) {
      const withdrawn = await this.engine.revalidate(userId, new Date(), POLICY, undefined, id);
      if (withdrawn > 0) throw new ConflictException({ statusCode: 409, error: 'NO_LONGER_APPLIES', message: 'This no longer applies, so FEMME took it back.' });
    }
    const exp = await this.experience.read(userId);
    const result = await this.store.act(userId, id, 'OPEN', { expectedVersion, timeZone: exp.timeZone });
    return { item: this.view(result.row, exp) };
  }

  async act(userId: string, id: string, action: Exclude<ObservationAction, 'OPEN'>, options: { expectedVersion?: number; reason?: string }) {
    const exp = await this.experience.read(userId);
    const result = await this.store.act(userId, id, action, { ...options, timeZone: exp.timeZone });
    return { item: this.view(result.row, exp), kindPaused: result.kindPaused, ...(result.kindPaused ? { pausedKind: result.row.kind, pausedFor: `${POLICY.pause.days} days`, message: 'You dismissed this kind three times in a row, so FEMME will leave it alone for 30 days. You can turn it on again in your settings.' } : {}) };
  }

  /**
   * "Talk it through with FEMME AI" (D33): the first question to ask, in fixed words naming only what FEMME pointed out, so the answer comes
   * from the usual pipeline with the item and the records behind it. No conversation is made here, so there is no loop between the two modules.
   */
  async talk(userId: string, id: string) {
    const row = await this.store.getOwned(userId, id);
    if (!row || !['NEW', 'SEEN', 'OPENED', 'SNOOZED'].includes(row.status)) throw new NotFoundException('That item was not found.');
    const words = render(row.kind as KindKey, 'en', row.params as Record<string, number | string>);
    return { itemId: row.id, suggestedQuestion: `Please explain what you pointed out: ${words.title}`, createConversation: { method: 'POST', path: '/ai/conversations' } };
  }

  /**
   * "Prepare a summary" from an item (M9.3 R12, CLN-053): makes a **draft** report prefilled for what the item is about (an appointment, or a pattern worth
   * discussing). Nothing is approved or shared by this; she reads the draft and decides.
   */
  async prepareSummary(userId: string, id: string) {
    const row = await this.store.getOwned(userId, id);
    if (!row || !['NEW', 'SEEN', 'OPENED', 'SNOOZED'].includes(row.status)) throw new NotFoundException('That item was not found.');
    const kind = row.kind as KindKey;
    if (!PREPARES.includes(kind)) throw new BadRequestException('A summary cannot be prepared from this.');
    const params = row.params as Record<string, number | string>;
    const days = typeof params.days === 'number' ? params.days : 30;
    const draft = kind === 'PERIODIC_SUMMARY'
      ? await this.reports.create(userId, { purpose: 'MY_SUMMARY', sections: ['FIRST_PAGE', 'CYCLES', 'CONDITIONS', 'SYMPTOMS', 'MEDICATIONS', 'LABS'], from: new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10) })
      : kind === 'APPOINTMENT_PREP'
      ? await this.reports.create(userId, { purpose: 'APPOINTMENT', appointmentDate: typeof params.date === 'string' ? params.date : undefined })
      : await this.reports.create(userId, { purpose: 'MY_SUMMARY', sections: ['FIRST_PAGE', 'CYCLES', 'CONDITIONS', 'SYMPTOMS', 'MEDICATIONS', 'LABS', 'FINDINGS'] });
    return { reportId: draft.id, status: draft.status, note: 'This is a draft. Nothing is approved or shared until you approve it.' };
  }

  /** The Today feed (D23): her items and what she set up herself, never more than the cap and her own schedule. */
  async today(userId: string, now = new Date()) {
    const exp = await this.experience.read(userId);
    const day = localDay(now, exp.timeZone);
    const [rows, schedules] = await Promise.all([this.store.list(userId, { active: true, limit: 50 }), this.schedules.list(userId, now)]);
    const live = rows.filter((row) => row.validUntil.getTime() > now.getTime() && !(row.status === 'SNOOZED' && row.snoozedUntil && row.snoozedUntil.getTime() > now.getTime()));
    const shown = live.slice(0, 5);
    const checkIns = (schedules.schedules as Array<{ id: string; kind: string; enabled: boolean; upcoming: Array<{ id: string; scheduledFor: Date }> }>)
      .filter((schedule) => schedule.enabled)
      .flatMap((schedule) => schedule.upcoming.filter((next) => localDay(next.scheduledFor, exp.timeZone) === day).map((next) => ({ scheduleId: schedule.id, occurrenceId: next.id, kind: schedule.kind, scheduledFor: next.scheduledFor })));
    return {
      date: day, items: shown.map((row) => this.view(row, exp)), more: Math.max(0, live.length - shown.length), checkIns,
      quiet: shown.length === 0 ? { reason: 'NOTHING_TO_SHOW', sentence: 'There is nothing FEMME needs to point out today.' } : null,
    };
  }

  /** She asks FEMME to look now (D24): at most 5 times a day, the passive caps do not apply, nothing is notified. */
  async look(userId: string, now = new Date()) {
    const exp = await this.experience.read(userId);
    const day = new Date(`${localDay(now, exp.timeZone)}T00:00:00.000Z`);
    if ((await this.store.looksOn(userId, day)) >= POLICY.thresholds.lookNowPerDay) throw new HttpException('You have asked FEMME to look five times today. Try again tomorrow.', HttpStatus.TOO_MANY_REQUESTS);
    await this.store.recordLook(userId, day, POLICY.version);
    const counts = await this.engine.runForWoman(userId, now, { lookNow: true });
    const rows = await this.store.list(userId, { active: true, limit: Math.max(counts.created, 1) });
    const fresh = rows.slice(0, counts.created);
    return {
      items: fresh.map((row) => this.view(row, exp)), nothingWorthRaising: counts.created === 0,
      ...(counts.created === 0 ? { sentence: 'FEMME looked and found nothing worth raising right now.' } : {}),
      couldNotLookAt: counts.providerFailures,
    };
  }

  /** "Why nothing today, why not more": the reasons of her recent decisions in plain words, and what FEMME is allowed to look at (D29). */
  async why(userId: string, now = new Date()) {
    const exp = await this.experience.read(userId);
    const settings = readSettings(exp.chosen);
    const decisions = (await this.store.recentDecisions(userId, new Date(now.getTime() - 14 * 86_400_000))).filter((decision) => decision.outcome !== 'CREATED');
    const groups = new Map<string, { code: string; count: number; lastDay: Date; outcome: string }>();
    for (const decision of decisions) for (const code of decision.reasons) {
      const group = groups.get(code) ?? { code, count: 0, lastDay: decision.day, outcome: decision.outcome };
      group.count += 1;
      if (decision.day > group.lastDay) group.lastDay = decision.day;
      groups.set(code, group);
    }
    const looked = [...new Set(this.providers.map((provider) => DOMAINS[provider.domain]).filter((domain) => domain.status === 'BUILT').map((domain) => DOMAIN_WORDS[domain.key]).filter((words): words is string => !!words))];
    return {
      switchedOn: settings.switches.master,
      reasons: [...groups.values()].sort((a, b) => b.count - a.count).map((group) => ({ code: group.code, sentence: sentenceFor(group.code), times: group.count, lastDay: group.lastDay.toISOString().slice(0, 10) })),
      sentencesLanguage: 'en', languageFallback: exp.language !== 'en',
      whatFemmeLooksAt: settings.switches.master ? looked : [],
      summary: settings.switches.master ? 'FEMME looks only at what you allowed, once a day in the time you chose, and says very little on purpose.' : 'FEMME is not pointing anything out because you have not switched it on.',
    };
  }

  async settings(userId: string) {
    const exp = await this.experience.read(userId);
    const settings = readSettings(exp.chosen);
    return {
      master: settings.switches.master ? 'ON' : 'OFF', kinds: [...settings.switches.kinds], notify: [...settings.switches.notifyKinds], sensitiveNotify: [...settings.sensitiveNotify],
      digest: settings.switches.digest, discreet: settings.discreet ? 'ON' : 'OFF',
      window: typeof exp.chosen['proactive.window'] === 'string' ? exp.chosen['proactive.window'] : 'MORNING',
      presets: (Object.keys(PRESETS) as PresetKey[]).map((key) => ({ key, description: PRESET_WORDS[key], ...PRESETS[key] })),
      kindsAvailable: KIND_KEYS.map((key) => ({ key, mode: KINDS[key].mode, mayBeSensitive: KINDS[key].mayBeSensitive.length > 0, estimate: KINDS[key].estimate })),
      dismissReasons: DISMISS_REASONS,
    };
  }

  /** A preset, or single settings, written through the one preference store (history, version, undo). */
  async apply(userId: string, input: { preset?: PresetKey; master?: string; kinds?: string[]; notify?: string[]; sensitiveNotify?: string[]; digest?: string; discreet?: string; window?: string }) {
    const writes: Array<[string, unknown]> = [];
    if (input.preset) {
      const preset = PRESETS[input.preset];
      if (!preset) throw new BadRequestException('That preset is not known.');
      writes.push(['proactive.master', preset.master], ['proactive.kinds', preset.kinds], ['proactive.notify', preset.notify], ['proactive.digestEvery', preset.digest]);
    }
    const single: Array<[string, unknown]> = [['proactive.master', input.master], ['proactive.kinds', input.kinds], ['proactive.notify', input.notify], ['proactive.sensitiveNotify', input.sensitiveNotify], ['proactive.digestEvery', input.digest], ['proactive.discreet', input.discreet], ['proactive.window', input.window]];
    for (const [key, value] of single) if (value !== undefined) writes.push([key, value]);
    if (writes.length === 0) throw new BadRequestException('Nothing to change.');
    for (const [key, value] of writes) {
      if ((key === 'proactive.kinds' || key === 'proactive.notify' || key === 'proactive.sensitiveNotify') && Array.isArray(value) && value.some((item) => typeof item !== 'string' || !isKindKey(item))) throw new BadRequestException('A kind that FEMME does not have was named.');
    }
    for (const [key, value] of writes) await this.preferences.setExplicit(userId, key, value);
    return this.settings(userId);
  }
}

