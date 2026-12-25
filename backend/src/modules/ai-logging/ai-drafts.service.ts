import { BadRequestException, ConflictException, GoneException, HttpException, HttpStatus, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, type Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { DEFAULT_TIME_ZONE } from '../health-profile/language-registry.js';
import { IdempotencyService } from '../idempotency/idempotency.service.js';
import { HealthEventsService } from '../health-events/health-events.service.js';
import { MedicalConditionsService } from '../medical-conditions/medical-conditions.service.js';
import { MedicationReactionsService } from '../medications/medication-reactions.service.js';
import { LifeStageService } from '../life-stage/life-stage.service.js';
import { MedicationsService } from '../medications/medications.service.js';
import { MedicationDosesService } from '../medications/medication-doses.service.js';
import { SymptomEntriesService } from '../symptom-entries/symptom-entries.service.js';
import { CycleRecordsService } from '../cycle-records/cycle-records.service.js';
import { BleedingDaysService } from '../bleeding-days/bleeding-days.service.js';
import { SleepEntriesService } from '../wellbeing/sleep-entries.service.js';
import { HydrationEntriesService } from '../wellbeing/hydration-entries.service.js';
import { CheckInsService } from '../wellbeing/check-ins.service.js';
import { MeasurementsService } from '../measurements/measurements.service.js';
import { FoodEntriesService } from '../wellbeing/food-entries.service.js';
import { ActivityEntriesService } from '../wellbeing/activity-entries.service.js';
import { JournalService } from '../wellbeing/journal.service.js';
import { ReproductiveObservationsService } from '../reproductive-observations/reproductive-observations.service.js';
import { SafetyService } from '../safety/safety.service.js';
import { buildRequest, detailsOf, validatedDetails, validatedDto, type WriteRequest } from './ai-draft-writers.js';
import { MigraineEpisodesService } from '../migraine/migraine-episodes.service.js';
import { PainDetailsService } from '../pain/pain-details.service.js';
import { SkinHairService } from '../pcos/skin-hair.service.js';
import { PmddDaysService } from '../pmdd/pmdd-days.service.js';
import { FertilityRecordsService } from '../fertility/fertility-records.service.js';
import { PregnancyMilestonesService } from '../pregnancy-dating/pregnancy-milestones.service.js';
import { PregnancyBodyChangesService } from '../pregnancy-dating/pregnancy-body-changes.service.js';
import { PregnancyDatingService } from '../pregnancy-dating/pregnancy-dating.service.js';
import { ProfileSectionsService } from '../health-profile/sections/profile-sections.service.js';
import { UpdateTryingPeriodDto } from '../fertility/dto/fertility-records.dto.js';
import { ConditionCatalogue } from '../condition-modules/condition-catalogue.js';
import { ModuleSelectionService } from '../onboarding/module-selection.service.js';
import { draftsReply, nextQuestion, viewOf, askingOf, type DraftView, type StoredDraft } from './ai-draft-view.js';
import { AiLogExtractor } from './ai-log-extractor.service.js';
import { combineReadings, needsModel } from './ai-log-readings.js';
import { civilDay, zonedInstant } from './ai-log-time.js';
import { CheckInSchedulesService } from '../check-ins/check-in-schedules.service.js';
import { MedicationRemindersService } from '../medication-reminders/medication-reminders.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PreferencesService } from '../health-profile/preferences.service.js';
import { PreferenceStoreService } from '../experience/preference-store.service.js';
import { AiActionTokens } from './ai-action-tokens.service.js';
import { MedicationSchedulesService } from '../medications/medication-schedules.service.js';
import { LifestyleDto, ReproductiveHistoryDto } from '../health-profile/sections/section-dtos.js';
import { MigraineMedicinesService } from '../migraine/migraine-medicines.service.js';
import { PainMedicinesService } from '../pain/pain-medicines.service.js';
import { NoHormonalMedicinesService } from '../pattern-discovery/no-hormonal-medicines.service.js';
import { PeriodsStoppedService } from '../pattern-discovery/periods-stopped.service.js';
import { PeriodsStoppedDto } from '../pattern-discovery/periods-stopped.dto.js';
import { AllergyAssessmentDto } from '../health-profile/sections/section-dtos.js';
import { UpdateSleepEntryDto } from '../wellbeing/dto/sleep-entry.dto.js';
import { UpdateHydrationEntryDto } from '../wellbeing/dto/hydration-entry.dto.js';
import { UpdateActivityEntryDto } from '../wellbeing/dto/activity-entry.dto.js';
import { UpdateMeasurementDto } from '../measurements/dto/update-measurement.dto.js';
import { CORRECTABLE, type Recent } from './ai-log-correction.js';
import { UpdateSymptomEntryDto } from '../symptom-entries/dto/update-symptom-entry.dto.js';
import { UpdateCycleRecordDto } from '../cycle-records/dto/update-cycle-record.dto.js';
import { ACTION_KINDS, CLINICAL_KINDS, DRAFT_LIFETIME_MS, FIELD_LABELS, fitsField, KINDS, MAX_DRAFTS_PER_DAY, MAX_PENDING_DRAFTS, RESULTS_OF, skippable, stillNeeded, type DraftFields, type DraftKind } from './ai-log-kinds.js';
import { ACTION_TRIGGER } from './ai-log-actions.js';
import { looksLikeStatement, readAnswer, readStatement, type ReadDraft, type ReaderContext } from './ai-log-reader.js';

export type PrepareOutcome =
  | { outcome: 'NONE' }
  | { outcome: 'FIXED'; reply: string; reason: 'NO_MEDICINES' | 'TOO_MANY_PENDING' | 'TOO_MANY_TODAY' | 'NOTHING_TO_END' | 'NOT_FOUND' }
  | { outcome: 'DRAFT'; draft: DraftView; drafts: DraftView[]; reply: string; proposal: 'RULES' | 'MODEL' | 'BOTH' };

export type AnswerOutcome = { outcome: 'NONE' } | { outcome: 'DRAFT'; draft: DraftView; drafts: DraftView[]; reply: string };


const FIXED_NO_MEDICINES = 'I can only record a dose of a medicine that is in your medicines list, and I did not find one. Add the medicine first, then tell me again.';
const FIXED_TOO_MANY_PENDING = `You already have ${MAX_PENDING_DRAFTS} entries waiting for you to confirm or discard. Please deal with one of them first.`;
const FIXED_TOO_MANY_TODAY = 'FEMME AI has prepared as many entries for you as it can for today. You can still add entries yourself, or ask again tomorrow.';
const FIXED_NOTHING_RECENT = 'I could not find something you confirmed through chat in the last 24 hours that this changes. Older entries can be changed in the app.';
const FIXED_NO_HEADACHE = 'I could not find one headache of yours from the last 7 days that is not yet marked as a migraine. Tell me which day it was, or mark it on your migraine page.';
const FIXED_NO_LINK = 'I could not find both the migraine or pain you mean and a dose you took of that medicine in the last 7 days. Record the dose first, or link it on your migraine or pain page.';
const FIXED_NO_ALLERGY = 'I could not find that allergy among the ones on your record. You can add or change it in your health record.';
const STATEMENT_KINDS: ReadonlySet<DraftKind> = new Set<DraftKind>(['NO_HORMONAL_MEDICINES', 'PERIODS_STOPPED', 'SECTION_NONE', 'LIFESTYLE_PROFILE', 'REPRODUCTIVE_HISTORY']);
const NEEDED = 'That one is needed before this entry can be saved. ';
const PREGNANCY_KINDS: ReadonlySet<DraftKind> = new Set<DraftKind>(['PREGNANCY_MILESTONE', 'PREGNANCY_BODY_CHANGE', 'PREGNANCY_DATING']);
const FIXED_NOTHING_TO_END = 'I could not find a period or a time of trying of yours that has started and not ended. If you want to record one, tell me the day it started.';
const FIXED_NOT_FOUND = 'I could not find that symptom among your records as still going. If you want to record it, tell me when it started.';

/**
 * Drafts (M13.5): what FEMME prepared from a woman's own words, for her to confirm. **The only code that touches the draft table.**
 * A draft is not a health record. It becomes one only when she confirms it, and then it is created by the same service the form uses,
 * with the same checks, as her own report entered by text (USER_ENTERED, UNVERIFIED, TEXT). It is hers alone: another woman's draft
 * answers as missing. It expires after 24 hours.
 */
@Injectable()
export class AiDraftsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audits: AuditService,
    private readonly idempotency: IdempotencyService,
    private readonly safety: SafetyService,
    private readonly medications: MedicationsService,
    private readonly symptoms: SymptomEntriesService,
    private readonly cycles: CycleRecordsService,
    private readonly bleeding: BleedingDaysService,
    private readonly doses: MedicationDosesService,
    private readonly sleep: SleepEntriesService,
    private readonly checkIns: CheckInsService,
    private readonly hydration: HydrationEntriesService,
    private readonly measurements: MeasurementsService,
    private readonly food: FoodEntriesService,
    private readonly activities: ActivityEntriesService,
    private readonly journal: JournalService,
    private readonly observations: ReproductiveObservationsService,
    private readonly episodes: MigraineEpisodesService,
    private readonly pain: PainDetailsService,
    private readonly skinHair: SkinHairService,
    private readonly pmdd: PmddDaysService,
    private readonly fertility: FertilityRecordsService,
    private readonly milestones: PregnancyMilestonesService,
    private readonly bodyChanges: PregnancyBodyChangesService,
    private readonly dating: PregnancyDatingService,
    private readonly profile: ProfileSectionsService,
    private readonly events: HealthEventsService,
    private readonly conditions: MedicalConditionsService,
    private readonly reactions: MedicationReactionsService,
    private readonly stages: LifeStageService,
    private readonly noHormonal: NoHormonalMedicinesService,
    private readonly schedules: MedicationSchedulesService,
    private readonly tokens: AiActionTokens,
    private readonly checkInSchedules: CheckInSchedulesService,
    private readonly medicationReminders: MedicationRemindersService,
    private readonly notifications: NotificationsService,
    private readonly preferences: PreferencesService,
    private readonly preferenceStore: PreferenceStoreService,
    private readonly migraineMedicines: MigraineMedicinesService,
    private readonly painMedicines: PainMedicinesService,
    private readonly periodsStopped: PeriodsStoppedService,
    private readonly catalogue: ConditionCatalogue,
    private readonly selection: ModuleSelectionService,
    private readonly extractor: AiLogExtractor,
  ) {}

  now = () => new Date();

  private async zoneOf(userId: string): Promise<string> {
    const preferences = await this.prisma.userPreferences.findUnique({ where: { userId }, select: { timeZone: true } });
    return preferences?.timeZone ?? DEFAULT_TIME_ZONE;
  }

  private async context(userId: string): Promise<ReaderContext> {
    const [zone, baseModules, medications, attempts, pregnancyId] = await Promise.all([
      this.zoneOf(userId),
      this.openModules(userId),
      this.medications.listMyMedications(userId).then((rows) => rows.filter((row) => (row as { status?: string }).status === 'ACTIVE').map((row) => ({ id: row.id, name: String((row as { name?: string }).name ?? '') }))).catch(() => []),
      this.fertility.attemptLogOn(userId).catch(() => false),
      this.ongoingPregnancy(userId),
    ]);
    // what her reading may rely on: the attempts log she turned on, and a pregnancy that is ongoing
    const modules = new Set([...baseModules, ...(attempts ? ['attempts'] : []), ...(pregnancyId ? ['pregnancy'] : [])]);
    const recent = await this.recentCorrectable(userId);
    const allergies = await this.ownAllergies(userId);
    return { now: this.now(), zone, modules, medications, recent, allergies, ...(pregnancyId ? { pregnancyId } : {}) };
  }

  /**
   * What a link means, found by FEMME in her own records and never by her words or a model: the one headache (last 7 days, a headache, not yet
   * an episode, the day she named if she named one), or the newest migraine episode or pain record and the newest dose she took of the
   * medicine. Nothing is guessed: with none or more than one, nothing is prepared and she is told.
   */
  private async resolveLink(userId: string, reading: ReadDraft, context: ReaderContext): Promise<ReadDraft | null> {
    const since = new Date(context.now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const dayOf = (instant: Date | string | null | undefined) => (instant ? civilDay(new Date(instant), context.zone) : null);
    try {
      if (reading.kind === 'EPISODE_MARK') {
        const marked = new Set(((await this.episodes.list(userId, { limit: 100 } as never)).data as unknown as Array<{ headache: { id: string } }>).map((episode) => episode.headache.id));
        const headaches = ((await this.symptoms.listMySymptoms(userId)) as unknown as Array<{ id: string; name: string; termCode: string | null; duplicateOfId?: string | null; startedOn: unknown }>)
          .filter((row) => row.termCode === 'HEADACHE' && !row.duplicateOfId && !marked.has(row.id))
          .map((row) => ({ id: row.id, name: row.name, day: this.dayOfView(row.startedOn, context.zone) ?? '' }))
          .filter((row) => row.day >= civilDay(since, context.zone) && (typeof reading.fields.referenceDay !== 'string' || row.day === reading.fields.referenceDay));
        if (headaches.length !== 1) return null;
        return { ...reading, fields: { ...reading.fields, symptomId: headaches[0].id, name: headaches[0].name, startedDay: headaches[0].day } };
      }
      const medicationId = String(reading.fields.medicationId);
      const doses = ((await this.doses.listDoseLogs(userId, medicationId)) as unknown as Array<{ id: string; status: string; takenAt?: Date | string | null; recordedAt: Date | string }>)
        .filter((row) => row.status === 'TAKEN' && new Date(row.takenAt ?? row.recordedAt) >= since);
      const dose = doses[0];
      if (!dose) return null;
      const takenDay = dayOf(dose.takenAt ?? dose.recordedAt) ?? undefined;
      if (reading.kind === 'MIGRAINE_MEDICINE') {
        const episode = ((await this.episodes.list(userId, { limit: 5 } as never)).data as unknown as Array<{ id: string; headache: { startedOn: unknown } }>)
          .find((row) => (this.dayOfView(row.headache.startedOn, context.zone) ?? '') >= civilDay(since, context.zone));
        if (!episode) return null;
        return { ...reading, fields: { ...reading.fields, episodeId: episode.id, doseLogId: dose.id, ...(takenDay ? { takenDay } : {}) } };
      }
      const detail = await this.prisma.painDetail.findFirst({ where: { userId, createdAt: { gte: since } }, orderBy: { createdAt: 'desc' }, select: { id: true } });
      if (!detail) return null;
      return { ...reading, fields: { ...reading.fields, painDetailId: detail.id, doseLogId: dose.id, ...(takenDay ? { takenDay } : {}) } };
    } catch {
      return null;
    }
  }

  /** Her allergies by name that she has not ruled out: an assessment is about one of these and never about a name she did not record. */
  private async ownAllergies(userId: string): Promise<Array<{ id: string; name: string }>> {
    try {
      const { items } = (await this.profile.list(userId, userId, 'allergies')) as unknown as { items: Array<{ id: string; substance?: string; assessment?: string | null }> };
      return items.filter((item) => item.substance && item.assessment !== 'REFUTED').map((item) => ({ id: item.id, name: String(item.substance) }));
    } catch {
      return [];
    }
  }

  /** What she confirmed through chat in the last 24 hours and can still change by chat: newest first, only the kinds that allow it. */
  private async recentCorrectable(userId: string): Promise<Recent[]> {
    const rows = await this.prisma.aiRecordDraft.findMany({
      where: { userId, status: 'CONFIRMED', kind: { in: Object.keys(CORRECTABLE) as DraftKind[] }, confirmedId: { not: null }, confirmedAt: { gte: new Date(this.now().getTime() - 24 * 60 * 60 * 1000) } },
      orderBy: [{ confirmedAt: 'desc' }, { id: 'desc' }], take: 10, select: { id: true, kind: true, fields: true },
    });
    return rows.map((row) => ({ draftId: row.id, kind: row.kind, fields: row.fields as DraftFields }));
  }

  /** The record a correction changes: the one she confirmed (still hers), at the revision it has now, which is the revision she is shown. */
  private async resolveCorrection(userId: string, reading: ReadDraft, recent: readonly Recent[]): Promise<{ reading: ReadDraft; target: { table: string; id: string; revision: number } } | null> {
    const source = recent.find((item) => item.draftId === reading.correctsDraftId);
    const row = source ? await this.prisma.aiRecordDraft.findFirst({ where: { id: source.draftId, userId, status: 'CONFIRMED' }, select: { confirmedTable: true, confirmedId: true } }) : null;
    if (!source || !row?.confirmedId || !row.confirmedTable) return null;
    // read through the record's own service, which answers only for her own record and gives the revision she is shown
    const id = row.confirmedId;
    const read = async (): Promise<{ revision: number } | null> => {
      switch (row.confirmedTable) {
        case 'SymptomEntry': return (await this.symptoms.getSymptom(userId, id)) as { revision: number };
        case 'SleepEntry': return (await this.sleep.get(userId, id)) as { revision: number };
        case 'HydrationEntry': return (await this.hydration.get(userId, id)) as { revision: number };
        case 'Measurement': return (await this.measurements.getMeasurement(userId, id)) as { revision: number };
        case 'ActivityEntry': return (await this.activities.get(userId, id)) as { revision: number };
        default: return null;
      }
    };
    const found = await read().catch(() => null);
    if (!found || row.confirmedTable !== CORRECTABLE[source.kind]?.table) return null;
    const was = Object.keys(reading.fields).map((name) => `${FIELD_LABELS[name] ?? name}: ${source.fields[name] === undefined ? 'not given' : String(source.fields[name])}`).join('; ');
    return { reading: { ...reading, fields: { corrects: source.kind, was, ...reading.fields } }, target: { table: row.confirmedTable, id: row.confirmedId, revision: found.revision } };
  }

  /** Her ongoing pregnancy, if she has one (the newest, should there be more than one). */
  private async ongoingPregnancy(userId: string): Promise<string | null> {
    try {
      const { items } = (await this.profile.list(userId, userId, 'pregnancies')) as unknown as { items: Array<{ id: string; status?: string }> };
      return items.find((item) => item.status === 'ONGOING')?.id ?? null;
    } catch {
      return null;
    }
  }

  /** The condition pages that are open and switched on for her: only for these are their details read. */
  private async openModules(userId: string): Promise<ReadonlySet<string>> {
    const keys = ['migraine', 'pcos', 'endometriosis', 'adenomyosis', 'pmdd'].filter((key) => this.catalogue.open(key));
    if (keys.length === 0) return new Set();
    try {
      return await this.prisma.$transaction(async (tx) => {
        const on: string[] = [];
        for (const key of keys) if (await this.selection.isEnabled(tx, userId, key)) on.push(key);
        return new Set(on);
      });
    } catch {
      return new Set();
    }
  }

  private stored(row: { id: string; kind: DraftKind; fields: Prisma.JsonValue; quotes: Prisma.JsonValue; revision: number; status: StoredDraft['status']; expiresAt: Date; confirmedTable: string | null; confirmedId: string | null }): StoredDraft {
    return { id: row.id, kind: row.kind, fields: row.fields as DraftFields, quotes: row.quotes as Record<string, string>, revision: row.revision, status: row.status, expiresAt: row.expiresAt, confirmedTable: row.confirmedTable, confirmedId: row.confirmedId };
  }

  /** Drafts past their time stop being pending (hers only; the hourly job does the rest). */
  private async expireDue(userId: string): Promise<void> {
    await this.prisma.aiRecordDraft.updateMany({ where: { userId, status: 'PENDING', expiresAt: { lte: this.now() } }, data: { status: 'EXPIRED' } });
  }

  /** The hourly job: every draft past its time. */
  async expireAllDue(): Promise<number> {
    await this.tokens.purge();
    return (await this.prisma.aiRecordDraft.updateMany({ where: { status: 'PENDING', expiresAt: { lte: this.now() } }, data: { status: 'EXPIRED' } })).count;
  }

  /** The day a stored partial date stands for in her zone, or null when it is not a day. */
  private dayOfView(view: unknown, zone: string): string | null {
    const value = (view as { value?: string | null; precision?: string } | null)?.value;
    if (!value) return null;
    return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : civilDay(new Date(value), zone);
  }

  /**
   * A change to something she already has: found by FEMME in her own records, never by the model. A period that has started and not ended;
   * a symptom of that name still going (the one she said she logged on a day, or the only one, or she is asked which).
   */
  private async resolve(userId: string, reading: ReadDraft, zone: string): Promise<{ reading: ReadDraft; target: { table: string; id: string | null; revision: number | null }; candidates?: Array<{ id: string; revision: number; day: string }> } | { failed: 'NOTHING_TO_END' | 'NOT_FOUND' }> {
    if (reading.kind === 'TRYING_END') {
      const open = ((await this.fertility.listTrying(userId)).data as unknown as Array<{ id: string; revision: number; startedOn: string; endedOn: string | null }>).filter((row) => row.endedOn === null)[0];
      if (!open) return { failed: 'NOTHING_TO_END' };
      const fields: DraftFields = { ...reading.fields, startedOn: open.startedOn };
      if (typeof fields.endedOn === 'string' && fields.endedOn < open.startedOn) delete fields.endedOn;
      return { reading: { ...reading, fields }, target: { table: 'TryingPeriod', id: open.id, revision: open.revision } };
    }
    if (reading.kind === 'PERIOD_END') {
      const open = ((await this.cycles.listMyCycleRecords(userId)) as unknown as Array<{ id: string; revision: number; periodStart: string; periodEnd: string | null }>)
        .filter((record) => record.periodEnd === null)
        .sort((a, b) => b.periodStart.localeCompare(a.periodStart))[0];
      if (!open) return { failed: 'NOTHING_TO_END' };
      const fields: DraftFields = { ...reading.fields, periodStart: open.periodStart };
      // an end before the start is not read; it is asked again
      if (typeof fields.periodEnd === 'string' && fields.periodEnd < open.periodStart) delete fields.periodEnd;
      return { reading: { ...reading, fields }, target: { table: 'CycleRecord', id: open.id, revision: open.revision } };
    }
    const name = String(reading.fields.name ?? '').toLowerCase();
    const open = ((await this.symptoms.listMySymptoms(userId)) as unknown as Array<{ id: string; revision: number; name: string; startedOn: unknown; endedOn: unknown; duplicateOfId?: string | null }>)
      .filter((row) => !row.duplicateOfId && row.endedOn == null && row.name.toLowerCase().includes(name))
      .map((row) => ({ id: row.id, revision: row.revision, day: this.dayOfView(row.startedOn, zone) ?? '' }))
      .sort((a, b) => b.day.localeCompare(a.day));
    const reference = typeof reading.fields.referenceDay === 'string' ? reading.fields.referenceDay : null;
    const matching = reference ? open.filter((row) => row.day === reference) : open;
    if (matching.length === 0) return { failed: 'NOT_FOUND' };
    const fields = { ...reading.fields };
    delete fields.referenceDay;
    if (matching.length === 1) return { reading: { ...reading, fields: { ...fields, startedDay: matching[0].day, targetId: matching[0].id } }, target: { table: 'SymptomEntry', id: matching[0].id, revision: matching[0].revision } };
    return { reading: { ...reading, fields: { ...fields, candidates: matching.slice(0, 5) as unknown as string[] } }, target: { table: 'SymptomEntry', id: null, revision: null }, candidates: matching.slice(0, 5) };
  }

  private batchOf(userId: string, sourceMessageId: string) {
    return this.prisma.aiRecordDraft.findMany({ where: { userId, sourceMessageId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  }

  /** The drafts of one message, as she sees them. */
  async batchViews(userId: string, draftId: string): Promise<DraftView[]> {
    const row = await this.prisma.aiRecordDraft.findFirst({ where: { id: draftId, userId }, select: { sourceMessageId: true } });
    return row ? (await this.batchOf(userId, row.sourceMessageId)).map((draft) => viewOf(this.stored(draft))) : [];
  }

  /**
   * What she wrote becomes drafts, or nothing (it is then answered as a question is). FEMME's own reader runs first and always. A model is
   * asked to point at her words only when the reader could not finish (it found nothing, or something is still missing), and only for a
   * message that is not a question; whatever it points at counts only if it is, word for word, in her message and FEMME can read it.
   */
  async prepare(userId: string, conversationId: string, sourceMessageId: string, text: string): Promise<PrepareOutcome> {
    const context = await this.context(userId);
    const rules = readStatement(text, context);
    let proposal: 'RULES' | 'MODEL' | 'BOTH' = 'RULES';
    let model: ReadDraft[] = [];
    if (needsModel(text, rules)) {
      model = (await this.extractor.propose(userId, conversationId, text, context)).entries;
      if (model.length > 0) proposal = rules ? 'BOTH' : 'MODEL';
    }
    let readings = combineReadings(rules, model);
    if (readings.length === 0) return { outcome: 'NONE' };
    if (!looksLikeStatement(text) && !ACTION_TRIGGER.test(text) && proposal === 'RULES') return { outcome: 'NONE' };

    if (readings.some((reading) => reading.kind === 'MEDICINE_DOSE') && context.medications.length === 0) {
      readings = readings.filter((reading) => reading.kind !== 'MEDICINE_DOSE');
      if (readings.length === 0) return { outcome: 'FIXED', reply: FIXED_NO_MEDICINES, reason: 'NO_MEDICINES' };
    }

    // what she changes must be found in her own records; if it cannot be, she is told and nothing is prepared
    const targets = new Map<DraftKind, { table: string; id: string | null; revision: number | null }>();
    const resolved: ReadDraft[] = [];
    for (const reading of readings) {
      if (PREGNANCY_KINDS.has(reading.kind)) {
        // a pregnancy record belongs to her ongoing pregnancy, found by FEMME and never named by her words or a model
        if (!context.pregnancyId) continue;
        resolved.push({ ...reading, fields: { ...reading.fields, pregnancyId: context.pregnancyId } });
        continue;
      }
      if (reading.kind === 'CORRECTION') {
        const corrected = await this.resolveCorrection(userId, reading, context.recent ?? []);
        if (!corrected) {
          if (readings.length === 1) return { outcome: 'FIXED', reply: FIXED_NOTHING_RECENT, reason: 'NOT_FOUND' };
          continue;
        }
        targets.set('CORRECTION', corrected.target);
        resolved.push(corrected.reading);
        continue;
      }
      if (reading.kind === 'EPISODE_MARK' || reading.kind === 'MIGRAINE_MEDICINE' || reading.kind === 'PAIN_MEDICINE') {
        const found = await this.resolveLink(userId, reading, context);
        if (!found) { if (readings.length === 1) return { outcome: 'FIXED', reply: reading.kind === 'EPISODE_MARK' ? FIXED_NO_HEADACHE : FIXED_NO_LINK, reason: 'NOT_FOUND' }; continue; }
        resolved.push(found);
        continue;
      }
      if (reading.kind === 'PERSONALISATION_PREFERENCE') {
        resolved.push({ ...reading, fields: { ...reading.fields, existingVersion: await this.preferenceStore.versionOf(userId, String(reading.fields.prefKey)) } });
        continue;
      }
      if (reading.kind === 'QUIET_HOURS' || reading.kind === 'UNIT_PREFERENCE') {
        // a change to what she has names the version she is shown: a change made since is refused and nothing is written
        const version = reading.kind === 'QUIET_HOURS' ? ((await this.notifications.settings(userId).catch(() => null)) as { version?: number } | null)?.version : ((await this.preferences.getMine(userId).catch(() => null)) as { version?: number } | null)?.version;
        resolved.push({ ...reading, fields: { ...reading.fields, existingVersion: version ?? 0 } });
        continue;
      }
      if (reading.kind === 'LIFESTYLE_PROFILE' || reading.kind === 'REPRODUCTIVE_HISTORY') {
        // a change to what she has names the revision she is shown; with nothing yet, it is created
        const key = reading.kind === 'LIFESTYLE_PROFILE' ? 'lifestyle' : 'reproductive-history';
        const existing = (await this.profile.getSingle(userId, userId, key).catch(() => null))?.item as { revision: number } | null | undefined;
        resolved.push({ ...reading, fields: { ...reading.fields, ...(existing ? { existingRevision: existing.revision } : {}) } });
        continue;
      }
      if (reading.kind === 'ALLERGY_ASSESSMENT') {
        // the allergy is hers, found by FEMME in her own list, at the revision she is shown
        const allergy = reading.targetAllergyId ? await this.profile.getOne(userId, 'allergies', reading.targetAllergyId).catch(() => null) as { id: string; revision: number } | null : null;
        if (!allergy) { if (readings.length === 1) return { outcome: 'FIXED', reply: FIXED_NO_ALLERGY, reason: 'NOT_FOUND' }; continue; }
        targets.set('ALLERGY_ASSESSMENT', { table: 'Allergy', id: allergy.id, revision: allergy.revision });
        resolved.push(reading);
        continue;
      }
      if (reading.kind !== 'SYMPTOM_UPDATE' && reading.kind !== 'PERIOD_END' && reading.kind !== 'TRYING_END') { resolved.push(reading); continue; }
      const found = await this.resolve(userId, reading, context.zone);
      if ('failed' in found) {
        if (readings.length === 1) return { outcome: 'FIXED', reply: found.failed === 'NOTHING_TO_END' ? FIXED_NOTHING_TO_END : FIXED_NOT_FOUND, reason: found.failed };
        continue;
      }
      targets.set(reading.kind, found.target);
      resolved.push(found.reading);
    }
    if (resolved.length === 0) return { outcome: 'NONE' };

    await this.expireDue(userId);
    const pending = await this.prisma.aiRecordDraft.count({ where: { userId, status: 'PENDING' } });
    if (pending >= MAX_PENDING_DRAFTS) return { outcome: 'FIXED', reply: FIXED_TOO_MANY_PENDING, reason: 'TOO_MANY_PENDING' };
    const today = await this.prisma.aiRecordDraft.count({ where: { userId, createdAt: { gte: new Date(context.now.getTime() - 24 * 60 * 60 * 1000) } } });
    if (today >= MAX_DRAFTS_PER_DAY) return { outcome: 'FIXED', reply: FIXED_TOO_MANY_TODAY, reason: 'TOO_MANY_TODAY' };
    const room = Math.min(MAX_PENDING_DRAFTS - pending, MAX_DRAFTS_PER_DAY - today);
    const chosen = resolved.slice(0, room);

    // everything prepared from one message is one change: all of it, or none
    await this.prisma.$transaction(async (tx) => {
      const made: Array<{ id: string }> = [];
      let asking = false;
      for (const [index, reading] of chosen.entries()) {
        let fields: DraftFields = { ...reading.fields, ...(index === 0 && reading.alsoMentioned.length > 0 ? { alsoMentioned: reading.alsoMentioned } : {}), ...(reading.notices && reading.notices.length > 0 ? { notices: reading.notices } : {}) };
        const target = targets.get(reading.kind);
        if (target && target.id === null) {
          fields = { ...fields, asked: ['target'], asking: 'target' };
          asking = true;
        } else if (!asking) {
          const next = nextQuestion(reading.kind, fields);
          fields = next.fields;
          asking = next.asking !== null;
        }
        const row = await tx.aiRecordDraft.create({
          data: {
            userId, conversationId, sourceMessageId, kind: reading.kind,
            fields: fields as Prisma.InputJsonValue, quotes: reading.quotes as Prisma.InputJsonValue,
            missing: stillNeeded(reading.kind, fields), expiresAt: new Date(context.now.getTime() + DRAFT_LIFETIME_MS),
            ...(target ? { targetTable: target.table, targetId: target.id, targetRevision: target.revision } : {}),
          },
        });
        made.push(row);
      }
      await this.audits.record({ subjectId: userId, actorId: userId, action: AuditAction.CREATE, resourceType: 'AI_ANSWER', resourceId: made[0].id, metadata: { operation: 'ai_draft_prepared', kinds: chosen.map((reading) => reading.kind), proposal } }, tx);
      return made;
    });
    const views = (await this.batchOf(userId, sourceMessageId)).map((row) => viewOf(this.stored(row)));
    return { outcome: 'DRAFT', draft: views[0], drafts: views, reply: draftsReply(views), proposal };
  }

  /** Her message answers the question FEMME is waiting on in this conversation, or it does not (it is then read as a new message). */
  async answer(userId: string, conversationId: string, text: string): Promise<AnswerOutcome> {
    await this.expireDue(userId);
    const pending = await this.prisma.aiRecordDraft.findMany({ where: { userId, conversationId, status: 'PENDING' }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 10 });
    if (pending.length === 0) return { outcome: 'NONE' };
    // the newest message's drafts; one question at a time across them
    const batch = (await this.batchOf(userId, pending[0].sourceMessageId)).filter((row) => row.status === 'PENDING');
    const row = batch.find((draft) => askingOf(draft.fields as DraftFields));
    const asking = row ? askingOf(row.fields as DraftFields) : null;
    if (!row || !asking) return { outcome: 'NONE' };
    const kind = row.kind as DraftKind;
    const context = await this.context(userId);
    const read = readAnswer(asking, text, context);
    if (!read) return { outcome: 'NONE' };

    let fields = { ...(row.fields as DraftFields) };
    const quotes = { ...(row.quotes as Record<string, string>) };
    const data: Prisma.AiRecordDraftUpdateInput = {};
    if ('skip' in read) {
      if (!skippable(kind, asking)) return this.reply(userId, row.sourceMessageId, `${NEEDED}${viewOf(this.stored(row)).question ?? ''}`.trim());
      fields.skipped = [...new Set([...(Array.isArray(fields.skipped) ? fields.skipped : []), asking])];
    } else if (asking === 'target') {
      const candidates = Array.isArray(fields.candidates) ? (fields.candidates as unknown as Array<{ id: string; revision: number; day: string }>) : [];
      const chosen = candidates.find((candidate) => candidate.day === read.values.targetDay);
      if (!chosen) return this.reply(userId, row.sourceMessageId, `I did not find one that started on that day. ${viewOf(this.stored(row)).question ?? ''}`.trim());
      data.targetId = chosen.id;
      data.targetRevision = chosen.revision;
      fields.targetId = chosen.id;
      fields.startedDay = chosen.day;
      delete fields.candidates;
    } else {
      const spec = KINDS[kind].fields;
      const applied = Object.entries(read.values).filter(([name, value]) => spec[name] && !(KINDS[kind].readOnly ?? []).includes(name) && fitsField(spec[name], kind === 'PREGNANCY_TEST' && name === 'result' && value === 'INCONCLUSIVE' ? 'UNCLEAR' : kind === 'FERTILITY_OBSERVATION' && name === 'result' && value === 'UNCLEAR' ? 'INCONCLUSIVE' : value) && !(kind === 'FERTILITY_OBSERVATION' && name === 'result' && !(RESULTS_OF[String(fields.obsType)] ?? []).includes(String(kind === 'FERTILITY_OBSERVATION' && value === 'UNCLEAR' ? 'INCONCLUSIVE' : value))));
      // nothing in her answer fitted: it is read as a new message
      if (applied.length === 0) return { outcome: 'NONE' };
      for (const [name, value] of applied) {
        // a pregnancy test that is not clear says "unclear", an ovulation test "inconclusive"
        fields[name] = kind === 'PREGNANCY_TEST' && name === 'result' && value === 'INCONCLUSIVE' ? 'UNCLEAR' : kind === 'FERTILITY_OBSERVATION' && name === 'result' && value === 'UNCLEAR' ? 'INCONCLUSIVE' : value;
        quotes[name] = read.quotes[name] ?? '';
      }
      // an end before the start of the period or symptom it ends is not recorded
      if (kind === 'PERIOD_END' && typeof fields.periodEnd === 'string' && typeof fields.periodStart === 'string' && fields.periodEnd < fields.periodStart) return this.reply(userId, row.sourceMessageId, 'That is before the day your period started. Which day did it end?');
    }
    delete fields.asking;
    fields = nextQuestion(kind, fields).fields;
    // her answer and, when this draft has nothing more to ask, the next question of the same message are one change
    await this.prisma.$transaction(async (tx) => {
      await tx.aiRecordDraft.update({ where: { id: row.id }, data: { ...data, fields: fields as Prisma.InputJsonValue, quotes: quotes as Prisma.InputJsonValue, missing: stillNeeded(kind, fields), revision: { increment: 1 } } });
      if (askingOf(fields) !== null) return;
      const rest = (await tx.aiRecordDraft.findMany({ where: { userId, sourceMessageId: row.sourceMessageId, status: 'PENDING', id: { not: row.id } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).filter((draft) => askingOf(draft.fields as DraftFields) === null);
      for (const draft of rest) {
        const next = nextQuestion(draft.kind as DraftKind, draft.fields as DraftFields);
        if (next.asking) {
          await tx.aiRecordDraft.update({ where: { id: draft.id }, data: { fields: next.fields as Prisma.InputJsonValue, revision: { increment: 1 } } });
          break;
        }
      }
    });
    return this.reply(userId, row.sourceMessageId);
  }

  private async reply(userId: string, sourceMessageId: string, lead?: string): Promise<AnswerOutcome> {
    const views = (await this.batchOf(userId, sourceMessageId)).map((row) => viewOf(this.stored(row)));
    const text = draftsReply(views);
    return { outcome: 'DRAFT', draft: views[0], drafts: views, reply: lead ? `${lead}\n\n${text}` : text };
  }

  private async mine(userId: string, id: string) {
    await this.expireDue(userId);
    const row = await this.prisma.aiRecordDraft.findFirst({ where: { id, userId } });
    if (!row) throw new NotFoundException('Draft not found');
    return row;
  }

  async get(userId: string, id: string): Promise<DraftView> {
    return viewOf(this.stored(await this.mine(userId, id)));
  }

  /** The drafts she can still act on, newest first. */
  async pending(userId: string): Promise<DraftView[]> {
    await this.expireDue(userId);
    const rows = await this.prisma.aiRecordDraft.findMany({ where: { userId, status: 'PENDING' }, orderBy: { createdAt: 'desc' }, take: MAX_PENDING_DRAFTS });
    return rows.map((row) => viewOf(this.stored(row)));
  }

  /** The view of a draft by id for a reply; hers only, and only its own id. */
  async viewFor(userId: string, id: string): Promise<DraftView | null> {
    const row = await this.prisma.aiRecordDraft.findFirst({ where: { id, userId } });
    return row ? viewOf(this.stored(row)) : null;
  }

  /** Her own change to a draft: typed values, checked against the field, revision-checked. A value she types needs no words of hers behind it. */
  async edit(userId: string, id: string, expectedRevision: number, changes: Record<string, unknown>): Promise<DraftView> {
    const row = await this.mine(userId, id);
    this.assertPending(row.status);
    if (row.revision !== expectedRevision) this.conflict();
    const kind = row.kind as DraftKind;
    const specs = KINDS[kind].fields;
    const fields = { ...(row.fields as DraftFields) };
    const quotes = { ...(row.quotes as Record<string, string>) };
    for (const [name, value] of Object.entries(changes)) {
      if (!specs[name]) throw new BadRequestException({ statusCode: 400, error: 'DRAFT_FIELD_UNKNOWN', message: `This entry has no field "${name}".` });
      if ((KINDS[kind].readOnly ?? []).includes(name)) throw new BadRequestException({ statusCode: 400, error: 'DRAFT_FIELD_READ_ONLY', message: `The field "${name}" says which record this changes and cannot be edited.` });
      if (value === null) { delete fields[name]; delete quotes[name]; continue; }
      if (!fitsField(specs[name], value)) throw new BadRequestException({ statusCode: 400, error: 'DRAFT_FIELD_INVALID', message: `The value for "${name}" is not valid.` });
      fields[name] = value as string | number;
      delete quotes[name];
    }
    delete fields.asking;
    // anything she changes after the first confirm has to be reviewed again
    delete fields.reviewed;
    const next = nextQuestion(kind, fields).fields;
    const updated = await this.prisma.aiRecordDraft.update({ where: { id }, data: { fields: next as Prisma.InputJsonValue, quotes: quotes as Prisma.InputJsonValue, missing: stillNeeded(kind, next), revision: { increment: 1 } } });
    return viewOf(this.stored(updated));
  }

  async discard(userId: string, id: string): Promise<DraftView> {
    const row = await this.mine(userId, id);
    if (row.status === 'CONFIRMED') throw new ConflictException({ statusCode: 409, error: 'DRAFT_ALREADY_CONFIRMED', message: 'This entry was already saved. Change or delete the saved record instead.' });
    if (row.status === 'PENDING') await this.prisma.aiRecordDraft.update({ where: { id }, data: { status: 'DISCARDED' } });
    return viewOf(this.stored({ ...row, status: row.status === 'PENDING' ? 'DISCARDED' : row.status } as typeof row));
  }

  /**
   * The only way a draft becomes a record, and the only thing in FEMME AI that writes one. Hers, still pending, the revision she saw, and
   * complete. The record is made by the service the form uses, once (the idempotency key is the draft and its revision), and the draft
   * is then closed and points at it.
   */
  async confirm(userId: string, id: string, expectedRevision: number, confirmationToken?: string): Promise<{ draft: DraftView; record: { table: string; id: string } | null; safety: unknown; needsSecondConfirm?: boolean }> {
    const row = await this.mine(userId, id);
    if (row.status === 'CONFIRMED' && row.revision === expectedRevision) {
      return { draft: viewOf(this.stored(row)), record: { table: row.confirmedTable!, id: row.confirmedId! }, safety: null };
    }
    this.assertPending(row.status);
    if (row.revision !== expectedRevision) this.conflict();
    const kind = row.kind as DraftKind;
    const fields = row.fields as DraftFields;
    const needed = stillNeeded(kind, fields);
    if (needed.length > 0) throw new UnprocessableEntityException({ statusCode: 422, error: 'DRAFT_INCOMPLETE', message: 'This entry is not complete yet.', missing: needed });

    // an action on a reminder or a setting runs only with the confirmation token the app issued to her for this exact draft (M13.6 D4)
    if (ACTION_KINDS.has(kind)) {
      await this.tokens.consume(userId, { id: row.id, revision: row.revision, kind, fields }, confirmationToken);
      return this.confirmAction(userId, row, kind, fields);
    }
    // a clinical statement is shown with what it will change and needs a second, separate confirm (M13.10 D6): the first only marks it reviewed
    if (CLINICAL_KINDS.has(kind) && fields.reviewed !== true) {
      const reviewed = await this.prisma.aiRecordDraft.update({ where: { id }, data: { fields: { ...fields, reviewed: true } as Prisma.InputJsonValue, revision: { increment: 1 } } });
      return { draft: viewOf(this.stored(reviewed)), record: null, safety: null, needsSecondConfirm: true };
    }
    const zone = await this.zoneOf(userId);
    if (STATEMENT_KINDS.has(kind)) return this.confirmStatement(userId, row, kind, fields);
    if (kind === 'SYMPTOM_UPDATE' || kind === 'PERIOD_END' || kind === 'TRYING_END' || kind === 'CORRECTION' || kind === 'ALLERGY_ASSESSMENT') return this.confirmUpdate(userId, row, kind, fields, zone);
    const request = buildRequest(kind, fields, zone);
    const dto = await validatedDto(request);
    const details = kind === 'SYMPTOM' ? detailsOf(fields) : null;
    if (details) await validatedDetails(details);
    const created = await this.write(userId, kind, request, dto, fields, `femme-draft-${row.id}-${row.revision}`, details);
    // a blood pressure reading is a pair of measurements: the pair's id is what names it
    const result = { id: (created as { pairingId?: string; id: string }).pairingId ?? (created as { id: string }).id };
    const table = request.resource;
    const closed = await this.prisma.aiRecordDraft.updateMany({ where: { id, userId, status: 'PENDING' }, data: { status: 'CONFIRMED', confirmedTable: table, confirmedId: result.id, confirmedAt: this.now() } });
    if (closed.count === 0) {
      const again = await this.prisma.aiRecordDraft.findFirst({ where: { id, userId } });
      if (!again || again.confirmedId !== result.id) this.conflict();
    }
    await this.audits.record({ subjectId: userId, actorId: userId, action: AuditAction.CREATE, resourceType: 'AI_DRAFT', resourceId: id, metadata: { operation: 'ai_draft_confirmed', kind, table } });
    const safety = request.safety ? await this.safety.check(request.safety, created).catch(() => null) : null;
    return { draft: viewOf(this.stored((await this.prisma.aiRecordDraft.findFirst({ where: { id, userId } }))!)), record: { table, id: result.id }, safety };
  }

  /** A change to a record of hers: the same update the form makes, for the revision she saw. If it changed since, FEMME says so and changes nothing. */
  private async confirmUpdate(userId: string, row: { id: string; revision: number; targetTable: string | null; targetId: string | null; targetRevision: number | null }, kind: 'SYMPTOM_UPDATE' | 'PERIOD_END' | 'TRYING_END' | 'CORRECTION' | 'ALLERGY_ASSESSMENT', fields: DraftFields, zone: string): Promise<{ draft: DraftView; record: { table: string; id: string }; safety: unknown }> {
    if (!row.targetId || row.targetRevision === null || !row.targetTable) throw new UnprocessableEntityException({ statusCode: 422, error: 'DRAFT_INCOMPLETE', message: 'This entry is not complete yet.', missing: ['target'] });
    const plain: Record<string, unknown> = { expectedRevision: row.targetRevision, revisionReason: 'USER_EDIT' };
    if (kind === 'ALLERGY_ASSESSMENT') {
      const assessment = await validatedDto<AllergyAssessmentDto>({ resource: 'Allergy', dto: { assessment: fields.assessment, assessedOn: typeof fields.assessedOn === 'string' ? { value: fields.assessedOn, precision: 'DAY' } : { value: null, precision: 'UNKNOWN' }, expectedRevision: row.targetRevision }, cls: AllergyAssessmentDto, safety: null });
      await this.profile.recordAllergyAssessment(userId, row.targetId, assessment);
      const closed = await this.prisma.aiRecordDraft.updateMany({ where: { id: row.id, userId, status: 'PENDING' }, data: { status: 'CONFIRMED', confirmedTable: 'Allergy', confirmedId: row.targetId, confirmedAt: this.now() } });
      if (closed.count === 0) this.conflict();
      await this.audits.record({ subjectId: userId, actorId: userId, action: AuditAction.UPDATE, resourceType: 'AI_DRAFT', resourceId: row.id, metadata: { operation: 'ai_draft_confirmed', kind, table: 'Allergy' } });
      return { draft: viewOf(this.stored((await this.prisma.aiRecordDraft.findFirst({ where: { id: row.id, userId } }))!)), record: { table: 'Allergy', id: row.targetId }, safety: null };
    }
    if (kind === 'CORRECTION') return this.confirmCorrection(userId, row as typeof row & { targetTable: string; targetId: string; targetRevision: number }, fields, plain);
    if (kind === 'PERIOD_END') plain.periodEnd = fields.periodEnd;
    else if (kind === 'TRYING_END') {
      plain.endedOn = fields.endedOn;
      if (fields.ending) plain.ending = fields.ending;
    }
    else if (typeof fields.endedDay === 'string' && typeof fields.endedTime === 'string') plain.endedAt = zonedInstant(fields.endedDay, Number(fields.endedTime.slice(0, 2)), Number(fields.endedTime.slice(3)), zone).toISOString();
    else plain.endedOn = { value: fields.endedDay, precision: 'DAY' };
    const dto = await validatedDto({ resource: kind === 'PERIOD_END' ? 'CycleRecord' : kind === 'TRYING_END' ? 'TryingPeriod' : 'SymptomEntry', dto: plain, cls: kind === 'PERIOD_END' ? UpdateCycleRecordDto : kind === 'TRYING_END' ? UpdateTryingPeriodDto : UpdateSymptomEntryDto, safety: null });
    const updated = kind === 'PERIOD_END' ? await this.cycles.updateCycleRecord(userId, row.targetId, dto as never) : kind === 'TRYING_END' ? await this.fertility.updateTrying(userId, row.targetId, dto as never) : await this.symptoms.updateSymptom(userId, row.targetId, dto as never);
    const closed = await this.prisma.aiRecordDraft.updateMany({ where: { id: row.id, userId, status: 'PENDING' }, data: { status: 'CONFIRMED', confirmedTable: row.targetTable, confirmedId: row.targetId, confirmedAt: this.now() } });
    if (closed.count === 0) this.conflict();
    await this.audits.record({ subjectId: userId, actorId: userId, action: AuditAction.UPDATE, resourceType: 'AI_DRAFT', resourceId: row.id, metadata: { operation: 'ai_draft_confirmed', kind, table: row.targetTable } });
    const safety = kind === 'TRYING_END' ? null : await this.safety.check(kind === 'PERIOD_END' ? 'CYCLE' : 'SYMPTOM', updated).catch(() => null);
    return { draft: viewOf(this.stored((await this.prisma.aiRecordDraft.findFirst({ where: { id: row.id, userId } }))!)), record: { table: row.targetTable, id: row.targetId }, safety };
  }

  /** Her request for a confirmation token for an action draft (M13.6): issued to her own signed-in request only, for the revision she saw. */
  issueToken(userId: string, id: string, expectedRevision: number) {
    return this.tokens.issue(userId, id, expectedRevision);
  }

  /** An action on a reminder or a setting, run by the service the form uses, for what she saw. The token was consumed before this; a failure here leaves the draft waiting and needs a new token. */
  private async confirmAction(userId: string, row: { id: string }, kind: DraftKind, fields: DraftFields) {
    const zone = await this.zoneOf(userId);
    let table: string;
    let resourceId: string;
    if (kind === 'CHECK_IN_CREATE') {
      table = 'CheckInSchedule';
      const weekly = fields.frequency === 'WEEKLY';
      const days = typeof fields.weekdays === 'string' ? fields.weekdays.split(',').map(Number).filter((day) => day >= 1 && day <= 7) : [];
      const created = (await this.checkInSchedules.create(userId, { kind: 'TRACKING', trackingKind: fields.trackingKind, frequency: fields.frequency, timeOfDay: fields.atTime, timezone: zone, ...(weekly ? { daysOfWeek: days } : {}) } as never)) as { id?: string };
      resourceId = String(created.id ?? userId);
    } else if (kind === 'CHECK_INS_PAUSE_ALL') {
      table = 'CheckInSchedule';
      await this.checkInSchedules.pauseAll(userId);
      resourceId = userId;
    } else if (kind === 'MEDICATION_REMINDER') {
      table = 'MedicationReminderSetting';
      const medicationId = String(fields.medicationId);
      const current = await this.medicationReminders.view(userId, medicationId);
      const enabled = fields.enabled === true;
      await this.medicationReminders.set(userId, medicationId, { enabled, leadMinutes: typeof fields.leadMinutes === 'number' ? fields.leadMinutes : current.leadMinutes } as never);
      resourceId = medicationId;
    } else if (kind === 'QUIET_HOURS') {
      table = 'NotificationSettings';
      await this.notifications.updateSettings(userId, { quietHours: fields.quietEnabled === true ? { enabled: true, start: fields.quietStart, end: fields.quietEnd } : { enabled: false }, expectedVersion: fields.existingVersion } as never);
      resourceId = userId;
    } else if (kind === 'PERSONALISATION_PREFERENCE') {
      // the same store and registry her screens use: arrangement only, validated, versioned and undoable there
      table = 'PreferenceEntry';
      // switching on what FEMME points out is chosen in the app, with the kinds she wants; chat can only switch it off
      if (fields.prefKey === 'proactive.master' && fields.prefValue !== 'OFF') this.conflict();
      const entry = await this.preferenceStore.setExplicit(userId, String(fields.prefKey), fields.prefKey === 'dashboard.layout' ? String(fields.prefValue).split(',') : fields.prefValue, typeof fields.existingVersion === 'number' ? fields.existingVersion : undefined);
      resourceId = entry.id;
    } else {
      table = 'UserPreferences';
      await this.preferences.updateMine(userId, { weightUnit: fields.weightUnit, expectedVersion: fields.existingVersion } as never);
      resourceId = userId;
    }
    const closed = await this.prisma.aiRecordDraft.updateMany({ where: { id: row.id, userId, status: 'PENDING' }, data: { status: 'CONFIRMED', confirmedTable: table, confirmedId: resourceId, confirmedAt: this.now() } });
    if (closed.count === 0) this.conflict();
    await this.audits.record({ subjectId: userId, actorId: userId, action: AuditAction.UPDATE, resourceType: 'AI_DRAFT', resourceId: row.id, metadata: { operation: 'ai_draft_confirmed', kind, table } });
    return { draft: viewOf(this.stored((await this.prisma.aiRecordDraft.findFirst({ where: { id: row.id, userId } }))!)), record: { table, id: resourceId }, safety: null };
  }

  /** A statement about her history that has no record to create (no hormonal medicine, periods stopped, nothing to list): the same service the form uses. */
  private async confirmStatement(userId: string, row: { id: string }, kind: DraftKind, fields: DraftFields) {
    let table: string;
    let resourceId: string;
    if (kind === 'NO_HORMONAL_MEDICINES') {
      table = 'NoHormonalMedicinesStatement';
      resourceId = String(((await this.noHormonal.state(userId)) as { id?: string }).id ?? userId);
    } else if (kind === 'PERIODS_STOPPED') {
      table = 'PeriodsStoppedStatement';
      const dto = await validatedDto<PeriodsStoppedDto>({ resource: 'HealthEvent', dto: { lastPeriodOn: fields.lastPeriodOn }, cls: PeriodsStoppedDto, safety: null });
      resourceId = String(((await this.periodsStopped.state(userId, dto.lastPeriodOn)) as { id?: string }).id ?? userId);
    } else if (kind === 'LIFESTYLE_PROFILE' || kind === 'REPRODUCTIVE_HISTORY') {
      const lifestyle = kind === 'LIFESTYLE_PROFILE';
      const key = lifestyle ? 'lifestyle' : 'reproductive-history';
      table = lifestyle ? 'LifestyleProfile' : 'ReproductiveHistory';
      const names = lifestyle ? ['activityLevel', 'dietPattern', 'typicalSleepHours', 'sleepQuality', 'smokingStatus', 'alcoholUse', 'occupationStress'] : ['menarcheAgeYears'];
      const given = names.filter((name) => fields[name] !== undefined);
      if (given.length === 0) throw new UnprocessableEntityException({ statusCode: 422, error: 'DRAFT_INCOMPLETE', message: 'This change does not say what to change.', missing: ['change'] });
      const current = (await this.profile.getSingle(userId, userId, key))?.item as { id: string; revision: number } | null;
      if ((current?.revision ?? null) !== (typeof fields.existingRevision === 'number' ? fields.existingRevision : null)) this.conflict();
      const plain: Record<string, unknown> = Object.fromEntries(given.map((name) => [name, fields[name]]));
      if (current) plain.expectedRevision = current.revision;
      const dto = await validatedDto<object>({ resource: 'Pregnancy', dto: plain, cls: lifestyle ? LifestyleDto : ReproductiveHistoryDto, safety: null });
      resourceId = String(((await this.profile.upsertSingle(userId, key, dto as never, 'TEXT')) as { id?: string }).id ?? current?.id ?? userId);
    } else {
      table = 'ProfileSectionAssertion';
      const made = (await this.profile.putAssertion(userId, String(fields.section) as never, 'NONE_KNOWN')) as { assertion?: { id?: string } };
      resourceId = String(made.assertion?.id ?? userId);
    }
    const closed = await this.prisma.aiRecordDraft.updateMany({ where: { id: row.id, userId, status: 'PENDING' }, data: { status: 'CONFIRMED', confirmedTable: table, confirmedId: resourceId, confirmedAt: this.now() } });
    if (closed.count === 0) this.conflict();
    await this.audits.record({ subjectId: userId, actorId: userId, action: AuditAction.CREATE, resourceType: 'AI_DRAFT', resourceId: row.id, metadata: { operation: 'ai_draft_confirmed', kind, table } });
    return { draft: viewOf(this.stored((await this.prisma.aiRecordDraft.findFirst({ where: { id: row.id, userId } }))!)), record: { table, id: resourceId }, safety: null };
  }

  /** A correction: the change her words made to a record she confirmed in the last day, through the record's own update and its own checks. */
  private async confirmCorrection(userId: string, row: { id: string; targetTable: string; targetId: string; targetRevision: number }, fields: DraftFields, plain: Record<string, unknown>) {
    const day = (name: string) => (typeof fields[name] === 'string' ? { value: fields[name], precision: 'DAY' } : undefined);
    const take = (names: readonly string[]) => { for (const name of names) if (fields[name] !== undefined) plain[name] = fields[name]; };
    const table = row.targetTable;
    const allowed = Object.values(CORRECTABLE).find((spec) => spec.table === table)?.fields ?? [];
    const present = allowed.filter((name) => fields[name] !== undefined);
    if (present.length === 0) throw new UnprocessableEntityException({ statusCode: 422, error: 'DRAFT_INCOMPLETE', message: 'This change does not say what to change.', missing: ['change'] });
    let updated: unknown;
    if (table === 'SymptomEntry') {
      take(['severity', 'painScore']);
      if (day('startedDay')) plain.startedOn = day('startedDay');
      updated = await this.symptoms.updateSymptom(userId, row.targetId, await validatedDto({ resource: 'SymptomEntry', dto: plain, cls: UpdateSymptomEntryDto, safety: null }));
    } else if (table === 'SleepEntry') {
      take(['durationMinutes', 'quality']);
      updated = await this.sleep.update(userId, row.targetId, await validatedDto<UpdateSleepEntryDto>({ resource: 'SleepEntry', dto: plain, cls: UpdateSleepEntryDto, safety: null }));
    } else if (table === 'HydrationEntry') {
      take(['amount', 'unit']);
      if (day('occurredDay')) plain.occurredOn = day('occurredDay');
      updated = await this.hydration.update(userId, row.targetId, await validatedDto<UpdateHydrationEntryDto>({ resource: 'HydrationEntry', dto: plain, cls: UpdateHydrationEntryDto, safety: null }));
    } else if (table === 'Measurement') {
      take(['value', 'unit']);
      updated = await this.measurements.updateMeasurement(userId, row.targetId, await validatedDto<UpdateMeasurementDto>({ resource: 'Measurement', dto: plain, cls: UpdateMeasurementDto, safety: null }));
    } else {
      take(['durationMinutes', 'effort']);
      if (day('startedDay')) plain.startedOn = day('startedDay');
      updated = await this.activities.update(userId, row.targetId, await validatedDto<UpdateActivityEntryDto>({ resource: 'ActivityEntry', dto: plain, cls: UpdateActivityEntryDto, safety: null }));
    }
    // the correction is closed, and what the earlier draft said becomes what the record now says (so that a second correction starts from it), together
    await this.prisma.$transaction(async (tx) => {
      const closed = await tx.aiRecordDraft.updateMany({ where: { id: row.id, userId, status: 'PENDING' }, data: { status: 'CONFIRMED', confirmedTable: table, confirmedId: row.targetId, confirmedAt: this.now() } });
      if (closed.count === 0) this.conflict();
      const original = await tx.aiRecordDraft.findFirst({ where: { userId, status: 'CONFIRMED', confirmedTable: table, confirmedId: row.targetId, kind: { not: 'CORRECTION' } }, select: { id: true, fields: true } });
      if (original) await tx.aiRecordDraft.update({ where: { id: original.id }, data: { fields: { ...(original.fields as DraftFields), ...Object.fromEntries(present.map((name) => [name, fields[name]])) } as Prisma.InputJsonValue } });
    });
    await this.audits.record({ subjectId: userId, actorId: userId, action: AuditAction.UPDATE, resourceType: 'AI_DRAFT', resourceId: row.id, metadata: { operation: 'ai_draft_confirmed', kind: 'CORRECTION', table } });
    const safety = table === 'SymptomEntry' ? await this.safety.check('SYMPTOM', updated).catch(() => null) : table === 'Measurement' ? await this.safety.check('MEASUREMENT', updated).catch(() => null) : null;
    return { draft: viewOf(this.stored((await this.prisma.aiRecordDraft.findFirst({ where: { id: row.id, userId } }))!)), record: { table, id: row.targetId }, safety };
  }

  private async write(userId: string, kind: DraftKind, request: WriteRequest, dto: object, fields: DraftFields, key: string, details: ReturnType<typeof detailsOf> = null): Promise<unknown> {
    const execute = (claim: Parameters<Parameters<IdempotencyService['run']>[1]>[0]): Promise<unknown> => {
      switch (kind) {
        case 'SYMPTOM': {
          // a headache with the migraine page's details is one episode; a pain or a skin or hair record with theirs, written in the same transaction
          if (details?.group === 'MIGRAINE') return this.episodes.log(userId, { ...(dto as object), details: details.body } as never, claim, 'TEXT');
          if (details?.group === 'PAIN') return this.symptoms.createSymptom(userId, dto as never, claim, 'TEXT', async (tx, created) => { await this.pain.addWithin(tx, userId, created.id, details.body as never, undefined, 'TEXT'); });
          if (details?.group === 'SKIN_HAIR') return this.symptoms.createSymptom(userId, dto as never, claim, 'TEXT', async (tx, created) => { await this.skinHair.addWithin(tx, userId, created.id, details.body as never, undefined, 'TEXT'); });
          return this.symptoms.createSymptom(userId, dto as never, claim, 'TEXT');
        }
        case 'MEDICATION_SCHEDULE': return this.schedules.createSchedule(userId, String(fields.medicationId), dto as never, claim);
        case 'EPISODE_MARK': return this.episodes.mark(userId, String(fields.symptomId), dto as never, claim, 'TEXT');
        case 'MIGRAINE_MEDICINE': return this.migraineMedicines.link(userId, String(fields.episodeId), dto as never, claim);
        case 'PAIN_MEDICINE': return this.painMedicines.link(userId, String(fields.painDetailId), dto as never, claim);
        case 'PREGNANCY_ENTRY': return this.profile.create(userId, 'pregnancies', dto as never, claim, 'TEXT');
        case 'HEALTH_EVENT': return this.events.createEvent(userId, dto as never, claim, 'TEXT');
        case 'HEALTH_GOAL': return this.profile.create(userId, 'goals', dto as never, claim, 'TEXT');
        case 'CONDITION': return this.conditions.createCondition(userId, dto as never, claim, 'TEXT');
        case 'ALLERGY': return this.profile.create(userId, 'allergies', dto as never, claim, 'TEXT');
        case 'FAMILY_HISTORY': return this.profile.create(userId, 'family-history', dto as never, claim, 'TEXT');
        case 'MEDICINE': return this.medications.createMedication(userId, dto as never, claim, 'TEXT');
        case 'MEDICATION_REACTION': return this.reactions.createReaction(userId, String(fields.medicationId), dto as never, claim, 'TEXT');
        case 'CONTRACEPTION': return this.profile.create(userId, 'contraception', dto as never, claim, 'TEXT');
        case 'LIFE_STAGE': return this.stages.confirm(userId, dto as never, claim, 'TEXT');
        case 'PMDD_DAY': return this.pmdd.create(userId, dto as never, claim, 'TEXT');
        case 'ATTEMPT_DAY': return this.fertility.createAttempt(userId, dto as never, claim, 'TEXT');
        case 'PREGNANCY_TEST': return this.fertility.createTest(userId, dto as never, claim, 'TEXT');
        case 'TRYING_START': return this.fertility.createTrying(userId, dto as never, claim, 'TEXT');
        case 'PREGNANCY_MILESTONE': return this.milestones.create(userId, String(fields.pregnancyId), dto as never, claim, 'TEXT');
        case 'PREGNANCY_BODY_CHANGE': return this.bodyChanges.create(userId, String(fields.pregnancyId), dto as never, claim, 'TEXT');
        case 'PREGNANCY_DATING': return this.dating.create(userId, String(fields.pregnancyId), dto as never, claim, 'TEXT');
        case 'PERIOD': return this.cycles.createCycleRecord(userId, dto as never, claim, 'TEXT');
        case 'BLEEDING_DAY': return this.bleeding.create(userId, dto as never, claim, 'TEXT');
        case 'MEDICINE_DOSE': return this.doses.recordDose(userId, String(fields.medicationId), dto as never, claim, 'TEXT');
        case 'SLEEP': return this.sleep.create(userId, dto as never, 'TEXT', claim);
        case 'CHECK_IN': return this.checkIns.create(userId, dto as never, 'TEXT', claim);
        case 'DRINK': return this.hydration.create(userId, dto as never, 'TEXT', claim);
        case 'WEIGHT': case 'BODY_MEASUREMENT': return this.measurements.createMeasurement(userId, dto as never, claim, 'TEXT');
        case 'BLOOD_PRESSURE': return this.measurements.createBloodPressure(userId, dto as never, claim, 'TEXT');
        case 'FOOD': return this.food.create(userId, dto as never, 'TEXT', claim);
        case 'ACTIVITY': return this.activities.create(userId, dto as never, 'TEXT', claim);
        case 'JOURNAL': return this.journal.create(userId, dto as never, 'TEXT', claim);
        case 'FERTILITY_OBSERVATION': return this.observations.createObservation(userId, dto as never, claim, 'TEXT');
        default: throw new BadRequestException({ statusCode: 400, error: 'DRAFT_KIND_UNSUPPORTED', message: 'This kind of draft cannot be confirmed here.' });
      }
    };
    const read = (resourceId: string): Promise<unknown> => {
      switch (kind) {
        case 'SYMPTOM': return details?.group === 'MIGRAINE' ? this.episodes.logged(userId, resourceId) : this.symptoms.getSymptom(userId, resourceId);
        case 'MEDICATION_SCHEDULE': return this.schedules.getSchedule(userId, String(fields.medicationId), resourceId);
        case 'EPISODE_MARK': return this.episodes.get(userId, resourceId);
        case 'MIGRAINE_MEDICINE': case 'PAIN_MEDICINE': return Promise.resolve({ id: resourceId });
        case 'PREGNANCY_ENTRY': return this.profile.getOne(userId, 'pregnancies', resourceId);
        case 'HEALTH_EVENT': return this.events.getEvent(userId, resourceId);
        case 'HEALTH_GOAL': return this.profile.getOne(userId, 'goals', resourceId);
        case 'CONDITION': return this.conditions.getCondition(userId, resourceId);
        case 'ALLERGY': return this.profile.getOne(userId, 'allergies', resourceId);
        case 'FAMILY_HISTORY': return this.profile.getOne(userId, 'family-history', resourceId);
        case 'MEDICINE': return this.medications.getMedication(userId, resourceId);
        case 'MEDICATION_REACTION': return this.reactions.getReaction(userId, String(fields.medicationId), resourceId);
        case 'CONTRACEPTION': return this.profile.getOne(userId, 'contraception', resourceId);
        case 'LIFE_STAGE': return this.stages.get(userId);
        case 'PMDD_DAY': return this.pmdd.get(userId, resourceId);
        case 'ATTEMPT_DAY': return this.fertility.getAttempt(userId, resourceId);
        case 'PREGNANCY_TEST': return this.fertility.getTest(userId, resourceId);
        case 'TRYING_START': return this.fertility.getTrying(userId, resourceId);
        case 'PREGNANCY_MILESTONE': return this.milestones.get(userId, String(fields.pregnancyId), resourceId);
        case 'PREGNANCY_BODY_CHANGE': return this.bodyChanges.get(userId, String(fields.pregnancyId), resourceId);
        case 'PREGNANCY_DATING': return this.dating.get(userId, String(fields.pregnancyId), resourceId);
        case 'PERIOD': return this.cycles.getCycleRecord(userId, resourceId);
        case 'BLEEDING_DAY': return this.bleeding.get(userId, resourceId);
        case 'MEDICINE_DOSE': return this.doses.getDoseLog(userId, String(fields.medicationId), resourceId);
        case 'SLEEP': return this.sleep.get(userId, resourceId);
        case 'CHECK_IN': return this.checkIns.get(userId, resourceId);
        case 'DRINK': return this.hydration.get(userId, resourceId);
        case 'WEIGHT': case 'BODY_MEASUREMENT': return this.measurements.getMeasurement(userId, resourceId);
        case 'BLOOD_PRESSURE': return this.measurements.getBloodPressure(userId, resourceId);
        case 'FOOD': return this.food.get(userId, resourceId);
        case 'ACTIVITY': return this.activities.get(userId, resourceId);
        case 'JOURNAL': return this.journal.get(userId, resourceId);
        case 'FERTILITY_OBSERVATION': return this.observations.getObservation(userId, resourceId);
        default: throw new BadRequestException('unsupported');
      }
    };
    return this.idempotency.run({ userId, routeTemplate: `AI DRAFT ${kind}`, resourceType: details?.group === 'MIGRAINE' ? 'MigraineEpisode' : request.resource, params: {}, body: dto, key, setHeader: () => undefined }, execute, read);
  }

  private assertPending(status: string): void {
    if (status === 'PENDING') return;
    if (status === 'CONFIRMED') throw new ConflictException({ statusCode: 409, error: 'DRAFT_ALREADY_CONFIRMED', message: 'This entry was already saved.' });
    throw new GoneException({ statusCode: 410, error: status === 'EXPIRED' ? 'DRAFT_EXPIRED' : 'DRAFT_DISCARDED', message: status === 'EXPIRED' ? 'This entry expired. Tell FEMME AI again.' : 'This entry was discarded.' });
  }

  private conflict(): never {
    throw new HttpException({ statusCode: HttpStatus.CONFLICT, error: 'DRAFT_REVISION_CONFLICT', message: 'This entry changed since you saw it. Look at it again.' }, HttpStatus.CONFLICT);
  }
}
