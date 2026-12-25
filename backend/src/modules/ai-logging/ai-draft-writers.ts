import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { BadRequestException } from '@nestjs/common';

import type { IdempotentResource } from '../idempotency/idempotency.service.js';
import { CreateSymptomEntryDto } from '../symptom-entries/dto/create-symptom-entry.dto.js';
import { CreateCycleRecordDto } from '../cycle-records/dto/create-cycle-record.dto.js';
import { CreateBleedingDayDto } from '../bleeding-days/dto/bleeding-day.dto.js';
import { CreateMedicationDoseDto } from '../medications/dto/create-medication-dose.dto.js';
import { CreateSleepEntryDto } from '../wellbeing/dto/sleep-entry.dto.js';
import { CreateCheckInDto } from '../wellbeing/dto/check-in.dto.js';
import { CreateHydrationEntryDto } from '../wellbeing/dto/hydration-entry.dto.js';
import { CreateMeasurementDto } from '../measurements/dto/create-measurement.dto.js';
import { CreateFoodEntryDto } from '../wellbeing/dto/food-entry.dto.js';
import { CreateActivityEntryDto } from '../wellbeing/dto/activity-entry.dto.js';
import { CreateJournalEntryDto } from '../wellbeing/dto/journal-entry.dto.js';
import { CreateAttemptDayDto, CreatePregnancyTestDto, CreateTryingPeriodDto } from '../fertility/dto/fertility-records.dto.js';
import { CreatePregnancyMilestoneDto } from '../pregnancy-dating/pregnancy-milestones.dto.js';
import { CreatePregnancyBodyChangeDto } from '../pregnancy-dating/pregnancy-body-changes.dto.js';
import { CreatePregnancyDatingDto } from '../pregnancy-dating/pregnancy-dating.dto.js';
import { CreateHealthEventDto } from '../health-events/dto/create-health-event.dto.js';
import { CreateMedicalConditionDto } from '../medical-conditions/dto/create-medical-condition.dto.js';
import { CreateMedicationScheduleDto } from '../medications/dto/create-medication-schedule.dto.js';
import { CreateMedicationDto } from '../medications/dto/create-medication.dto.js';
import { CreateMedicationReactionDto } from '../medications/dto/create-medication-reaction.dto.js';
import { CreateAllergyDto, CreatePregnancyDto, CreateContraceptionDto, CreateFamilyHistoryDto, CreateGoalDto } from '../health-profile/sections/section-dtos.js';
import { ConfirmStageDto } from '../life-stage/life-stage.dto.js';
import { CreatePmddDayDto } from '../pmdd/dto/pmdd-day.dto.js';
import { AddPainDetailDto, LinkPainMedicineDto } from '../pain/dto/pain.dto.js';
import { BodyAreasDto } from '../pcos/dto/skin-hair.dto.js';
import { EpisodeDetailsDto, LinkMedicineDto, MarkEpisodeDto } from '../migraine/dto/migraine.dto.js';
import { detailTerm, DETAIL_FIELDS, type DetailGroup } from './ai-log-details.js';
import { CreateBloodPressureDto } from '../measurements/dto/blood-pressure.dto.js';
import { CreateReproductiveObservationDto } from '../reproductive-observations/dto/create-reproductive-observation.dto.js';
import { partialInput, type DraftFields, type DraftKind } from './ai-log-kinds.js';
import { zonedInstant } from './ai-log-time.js';

/**
 * A confirmed draft becomes the request the form would have sent (M13.5 D7): the same request classes, validated the same way,
 * handed to the same services. Nothing is added: a day she did not state is "not known" where the record allows that and is refused
 * where it does not, and no time is ever made up.
 */
type Plain = Record<string, unknown>;
export interface WriteRequest {
  resource: IdempotentResource;
  dto: Plain;
  cls: new () => object;
  /** The checked kind for the safety guidance every record write gives (SAFETY-010), if this kind has one. */
  safety: 'SYMPTOM' | 'CYCLE' | 'BLEEDING' | 'MEASUREMENT' | 'BLOOD_PRESSURE' | 'CHECK_IN' | null;
}

const text = (fields: DraftFields, name: string): string | undefined => (typeof fields[name] === 'string' ? (fields[name] as string) : undefined);
const num = (fields: DraftFields, name: string): number | undefined => (typeof fields[name] === 'number' ? (fields[name] as number) : undefined);
const set = (target: Plain, name: string, value: unknown) => {
  if (value !== undefined) target[name] = value;
};

/** `<name>At` when she gave a time with the day, else `<name>On` with day precision, else (only where allowed) "not known". */
function dated(target: Plain, name: 'started' | 'ended' | 'occurred' | 'measured', day: string | undefined, time: string | undefined, zone: string, unknownOk: boolean, exactOnly = false): void {
  if (day && time) {
    const [hh, mm] = time.split(':').map(Number);
    target[`${name}At`] = zonedInstant(day, hh, mm, zone).toISOString();
  } else if (day && !exactOnly) target[`${name}On`] = { value: day, precision: 'DAY' };
  else if (!day && unknownOk) target[`${name}On`] = { value: null, precision: 'UNKNOWN' };
}

/** The one place that names the record tables a draft may become (the readers' guard tests list this file by name). */
export const TABLE_OF: Readonly<Record<Exclude<DraftKind, 'SYMPTOM_UPDATE' | 'PERIOD_END' | 'TRYING_END' | 'CORRECTION' | 'NO_HORMONAL_MEDICINES' | 'PERIODS_STOPPED' | 'SECTION_NONE' | 'ALLERGY_ASSESSMENT' | 'LIFESTYLE_PROFILE' | 'REPRODUCTIVE_HISTORY' | 'CHECK_IN_CREATE' | 'CHECK_INS_PAUSE_ALL' | 'MEDICATION_REMINDER' | 'QUIET_HOURS' | 'UNIT_PREFERENCE' | 'PERSONALISATION_PREFERENCE'>, IdempotentResource>> = {
  SYMPTOM: 'SymptomEntry', PERIOD: 'CycleRecord', BLEEDING_DAY: 'BleedingDay', MEDICINE_DOSE: 'MedicationDoseLog', SLEEP: 'SleepEntry', CHECK_IN: 'WellbeingCheckIn', DRINK: 'HydrationEntry', WEIGHT: 'Measurement',
  ATTEMPT_DAY: 'AttemptDay', PREGNANCY_TEST: 'PregnancyTest', TRYING_START: 'TryingPeriod', PREGNANCY_MILESTONE: 'PregnancyMilestone', PREGNANCY_BODY_CHANGE: 'PregnancyBodyChange', PREGNANCY_DATING: 'PregnancyDating',
  MEDICATION_SCHEDULE: 'MedicationSchedule', PREGNANCY_ENTRY: 'Pregnancy', EPISODE_MARK: 'MigraineEpisode', MIGRAINE_MEDICINE: 'MigraineEpisodeMedicine', PAIN_MEDICINE: 'PainDetailMedicine', HEALTH_EVENT: 'HealthEvent', HEALTH_GOAL: 'HealthGoal', CONDITION: 'MedicalCondition', ALLERGY: 'Allergy', FAMILY_HISTORY: 'FamilyHistoryEntry', MEDICINE: 'Medication', MEDICATION_REACTION: 'MedicationReaction', CONTRACEPTION: 'ContraceptionPeriod', LIFE_STAGE: 'LifeStageEntry',
  PMDD_DAY: 'PmddDay', FOOD: 'FoodEntry', ACTIVITY: 'ActivityEntry', BLOOD_PRESSURE: 'BloodPressurePair', BODY_MEASUREMENT: 'Measurement', FERTILITY_OBSERVATION: 'ReproductiveObservation', JOURNAL: 'JournalEntry',
};

export function buildRequest(kind: DraftKind, fields: DraftFields, zone: string): WriteRequest {
  const dto: Plain = {};
  switch (kind) {
    case 'SYMPTOM':
      set(dto, 'name', text(fields, 'name'));
      set(dto, 'severity', text(fields, 'severity'));
      set(dto, 'painScore', num(fields, 'painScore'));
      set(dto, 'bodyLocation', text(fields, 'bodyLocation'));
      dated(dto, 'started', text(fields, 'startedDay'), text(fields, 'startedTime'), zone, true);
      if (text(fields, 'endedDay')) dated(dto, 'ended', text(fields, 'endedDay'), text(fields, 'endedTime'), zone, false);
      // details need the symptom to carry the code of the term they belong to
      if (detailsOf(fields)) set(dto, 'termCode', detailTerm(String(fields.name ?? ''))?.termCode);
      return { resource: 'SymptomEntry', dto, cls: CreateSymptomEntryDto, safety: 'SYMPTOM' };
    case 'PERIOD':
      set(dto, 'periodStart', text(fields, 'periodStart'));
      set(dto, 'periodEnd', text(fields, 'periodEnd'));
      set(dto, 'bleedingIntensity', text(fields, 'bleedingIntensity'));
      return { resource: 'CycleRecord', dto, cls: CreateCycleRecordDto, safety: 'CYCLE' };
    case 'BLEEDING_DAY':
      set(dto, 'day', text(fields, 'day'));
      set(dto, 'intensity', text(fields, 'intensity'));
      return { resource: 'BleedingDay', dto, cls: CreateBleedingDayDto, safety: 'BLEEDING' };
    case 'MEDICINE_DOSE': {
      dto.status = 'TAKEN';
      const day = text(fields, 'takenDay');
      const time = text(fields, 'takenTime');
      if (day && time) {
        const [hh, mm] = time.split(':').map(Number);
        dto.takenAt = zonedInstant(day, hh, mm, zone).toISOString();
      }
      if (num(fields, 'doseAmount') !== undefined && text(fields, 'doseUnit')) {
        dto.reportedDoseAmount = String(num(fields, 'doseAmount'));
        dto.reportedDoseUnit = text(fields, 'doseUnit');
      }
      return { resource: 'MedicationDoseLog', dto, cls: CreateMedicationDoseDto, safety: null };
    }
    case 'SLEEP':
      dated(dto, 'started', text(fields, 'startedDay'), undefined, zone, true);
      set(dto, 'durationMinutes', num(fields, 'durationMinutes'));
      set(dto, 'quality', text(fields, 'quality'));
      return { resource: 'SleepEntry', dto, cls: CreateSleepEntryDto, safety: null };
    case 'CHECK_IN':
      set(dto, 'kind', text(fields, 'kind'));
      set(dto, 'rating', num(fields, 'rating'));
      set(dto, 'stressLevel', text(fields, 'stressLevel'));
      set(dto, 'note', text(fields, 'note'));
      dated(dto, 'occurred', text(fields, 'occurredDay'), undefined, zone, false);
      return { resource: 'WellbeingCheckIn', dto, cls: CreateCheckInDto, safety: 'CHECK_IN' };
    case 'DRINK':
      set(dto, 'amount', num(fields, 'amount'));
      set(dto, 'unit', text(fields, 'unit'));
      set(dto, 'drink', text(fields, 'drink'));
      dated(dto, 'occurred', text(fields, 'occurredDay'), undefined, zone, true);
      return { resource: 'HydrationEntry', dto, cls: CreateHydrationEntryDto, safety: null };
    case 'WEIGHT':
      dto.type = 'WEIGHT';
      set(dto, 'value', num(fields, 'value'));
      set(dto, 'unit', text(fields, 'unit'));
      dated(dto, 'measured', text(fields, 'measuredDay'), undefined, zone, true);
      return { resource: 'Measurement', dto, cls: CreateMeasurementDto, safety: 'MEASUREMENT' };
    case 'ATTEMPT_DAY':
      set(dto, 'day', text(fields, 'day'));
      return { resource: 'AttemptDay', dto, cls: CreateAttemptDayDto, safety: null };
    case 'PREGNANCY_TEST':
      set(dto, 'day', text(fields, 'day'));
      set(dto, 'result', text(fields, 'result'));
      return { resource: 'PregnancyTest', dto, cls: CreatePregnancyTestDto, safety: null };
    case 'TRYING_START':
      set(dto, 'startedOn', text(fields, 'startedOn'));
      return { resource: 'TryingPeriod', dto, cls: CreateTryingPeriodDto, safety: null };
    case 'PREGNANCY_MILESTONE':
      set(dto, 'title', text(fields, 'title'));
      set(dto, 'day', text(fields, 'day'));
      return { resource: 'PregnancyMilestone', dto, cls: CreatePregnancyMilestoneDto, safety: null };
    case 'PREGNANCY_BODY_CHANGE':
      set(dto, 'day', text(fields, 'day'));
      set(dto, 'category', text(fields, 'category'));
      set(dto, 'note', text(fields, 'note'));
      return { resource: 'PregnancyBodyChange', dto, cls: CreatePregnancyBodyChangeDto, safety: null };
    case 'PREGNANCY_DATING':
      set(dto, 'basis', text(fields, 'basis'));
      set(dto, 'basisDate', text(fields, 'basisDate'));
      set(dto, 'ageDays', num(fields, 'ageDays'));
      return { resource: 'PregnancyDating', dto, cls: CreatePregnancyDatingDto, safety: null };
    case 'MEDICATION_SCHEDULE':
      dto.frequencyType = 'DAILY';
      dto.timesOfDay = String(fields.doseTimes ?? '').split(',').map((time) => time.trim()).filter(Boolean);
      set(dto, 'startsAt', text(fields, 'startsOn'));
      dto.timezone = zone;
      return { resource: 'MedicationSchedule', dto, cls: CreateMedicationScheduleDto, safety: null };
    case 'EPISODE_MARK':
      return { resource: 'MigraineEpisode', dto, cls: MarkEpisodeDto, safety: null };
    case 'MIGRAINE_MEDICINE':
      set(dto, 'doseLogId', text(fields, 'doseLogId'));
      set(dto, 'response', text(fields, 'response'));
      return { resource: 'MigraineEpisodeMedicine', dto, cls: LinkMedicineDto, safety: null };
    case 'PAIN_MEDICINE':
      set(dto, 'doseLogId', text(fields, 'doseLogId'));
      set(dto, 'response', text(fields, 'response'));
      return { resource: 'PainDetailMedicine', dto, cls: LinkPainMedicineDto, safety: null };
    case 'PREGNANCY_ENTRY':
      dto.status = 'ENDED';
      set(dto, 'outcome', text(fields, 'outcome'));
      set(dto, 'deliveryMode', text(fields, 'deliveryMode'));
      set(dto, 'gestationWeeksAtEnd', num(fields, 'gestationWeeksAtEnd'));
      dto.endedOn = text(fields, 'endedWhen') ? partialInput(text(fields, 'endedWhen')!) : { value: null, precision: 'UNKNOWN' };
      return { resource: 'Pregnancy', dto, cls: CreatePregnancyDto, safety: null };
    case 'HEALTH_EVENT':
      set(dto, 'type', text(fields, 'eventType'));
      set(dto, 'title', text(fields, 'title'));
      dto.occurredOn = text(fields, 'day') ? { value: text(fields, 'day'), precision: 'DAY' } : { value: null, precision: 'UNKNOWN' };
      return { resource: 'HealthEvent', dto, cls: CreateHealthEventDto, safety: null };
    case 'HEALTH_GOAL':
      dto.goalKey = 'OTHER';
      set(dto, 'customText', text(fields, 'customText'));
      return { resource: 'HealthGoal', dto, cls: CreateGoalDto, safety: null };
    case 'CONDITION':
      set(dto, 'name', text(fields, 'name'));
      dto.diagnosedOn = text(fields, 'diagnosedOn') ? partialInput(text(fields, 'diagnosedOn')!) : { value: null, precision: 'UNKNOWN' };
      return { resource: 'MedicalCondition', dto, cls: CreateMedicalConditionDto, safety: null };
    case 'ALLERGY':
      for (const item of ['substance', 'category', 'reaction', 'severity', 'assertion']) set(dto, item, text(fields, item));
      return { resource: 'Allergy', dto, cls: CreateAllergyDto, safety: null };
    case 'FAMILY_HISTORY':
      for (const item of ['relative', 'conditionText']) set(dto, item, text(fields, item));
      set(dto, 'onsetAgeYears', num(fields, 'onsetAgeYears'));
      return { resource: 'FamilyHistoryEntry', dto, cls: CreateFamilyHistoryDto, safety: null };
    case 'MEDICINE':
      set(dto, 'name', text(fields, 'name'));
      dto.startedOn = text(fields, 'startedOn') ? { value: text(fields, 'startedOn'), precision: 'DAY' } : { value: null, precision: 'UNKNOWN' };
      return { resource: 'Medication', dto, cls: CreateMedicationDto, safety: null };
    case 'MEDICATION_REACTION':
      set(dto, 'name', text(fields, 'name'));
      set(dto, 'severity', text(fields, 'severity'));
      dto.startedOn = text(fields, 'startedDay') ? { value: text(fields, 'startedDay'), precision: 'DAY' } : { value: null, precision: 'UNKNOWN' };
      return { resource: 'MedicationReaction', dto, cls: CreateMedicationReactionDto, safety: null };
    case 'CONTRACEPTION':
      set(dto, 'method', text(fields, 'method'));
      dto.startedOn = text(fields, 'startedOn') ? partialInput(text(fields, 'startedOn')!) : { value: null, precision: 'UNKNOWN' };
      dto.isCurrent = fields.isCurrent === true;
      return { resource: 'ContraceptionPeriod', dto, cls: CreateContraceptionDto, safety: null };
    case 'LIFE_STAGE':
      set(dto, 'stage', text(fields, 'stage'));
      set(dto, 'day', text(fields, 'day'));
      return { resource: 'LifeStageEntry', dto, cls: ConfirmStageDto, safety: null };
    case 'PMDD_DAY':
      set(dto, 'day', text(fields, 'day'));
      for (const item of ['irritability', 'anxiety', 'lowMood', 'dayAffected', 'lifeAffected']) set(dto, item, text(fields, item));
      return { resource: 'PmddDay', dto, cls: CreatePmddDayDto, safety: null };
    case 'FOOD':
      set(dto, 'mealType', text(fields, 'mealType'));
      set(dto, 'description', text(fields, 'description'));
      dated(dto, 'occurred', text(fields, 'occurredDay'), undefined, zone, true);
      return { resource: 'FoodEntry', dto, cls: CreateFoodEntryDto, safety: null };
    case 'ACTIVITY':
      set(dto, 'name', text(fields, 'name'));
      set(dto, 'durationMinutes', num(fields, 'durationMinutes'));
      set(dto, 'effort', text(fields, 'effort'));
      set(dto, 'steps', num(fields, 'steps'));
      set(dto, 'note', text(fields, 'note'));
      dated(dto, 'started', text(fields, 'startedDay'), undefined, zone, true);
      return { resource: 'ActivityEntry', dto, cls: CreateActivityEntryDto, safety: null };
    case 'BLOOD_PRESSURE':
      set(dto, 'systolic', num(fields, 'systolic'));
      set(dto, 'diastolic', num(fields, 'diastolic'));
      dto.unit = 'mmHg';
      dated(dto, 'measured', text(fields, 'measuredDay'), undefined, zone, true);
      return { resource: 'BloodPressurePair', dto, cls: CreateBloodPressureDto, safety: 'BLOOD_PRESSURE' };
    case 'BODY_MEASUREMENT':
      set(dto, 'type', text(fields, 'measureType'));
      set(dto, 'value', num(fields, 'value'));
      set(dto, 'unit', text(fields, 'bodyUnit'));
      dated(dto, 'measured', text(fields, 'measuredDay'), undefined, zone, true);
      return { resource: 'Measurement', dto, cls: CreateMeasurementDto, safety: 'MEASUREMENT' };
    case 'FERTILITY_OBSERVATION':
      set(dto, 'type', text(fields, 'obsType'));
      set(dto, 'observedOn', text(fields, 'observedDay'));
      set(dto, 'valueCode', text(fields, 'result'));
      set(dto, 'numericValue', num(fields, 'temperature'));
      set(dto, 'temperatureUnit', text(fields, 'temperatureUnit'));
      set(dto, 'measurementMethod', text(fields, 'measurementMethod'));
      return { resource: 'ReproductiveObservation', dto, cls: CreateReproductiveObservationDto, safety: null };
    case 'JOURNAL':
      set(dto, 'content', text(fields, 'content'));
      dated(dto, 'occurred', text(fields, 'occurredDay'), undefined, zone, false);
      return { resource: 'JournalEntry', dto, cls: CreateJournalEntryDto, safety: null };
    default:
      throw new BadRequestException({ statusCode: 400, error: 'DRAFT_KIND_UNSUPPORTED', message: 'This kind of draft cannot be confirmed here.' });
  }
}

/** The same validation the route's pipe does (whitelist, no extras), so a draft can never write what the form would refuse. */
export async function validatedDto<T extends object>(request: WriteRequest): Promise<T> {
  const instance = plainToInstance(request.cls, request.dto, { enableImplicitConversion: false });
  const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
  if (errors.length > 0) {
    throw new BadRequestException({ statusCode: 400, error: 'DRAFT_INVALID', message: 'This entry is not complete or has a value the record cannot hold.', fields: errors.map((error) => error.property) });
  }
  return instance as T;
}

export interface DetailsRequest {
  group: DetailGroup;
  /** The request class and body to check the details against, as the condition page's own route would. */
  cls: new () => object;
  dto: Plain;
  /** The body to hand the service. */
  body: unknown;
}

/** The migraine, pain or skin and hair details she gave with a symptom, ready for the condition page's own service; null when there are none. */
export function detailsOf(fields: DraftFields): DetailsRequest | null {
  const term = typeof fields.name === 'string' ? detailTerm(fields.name) : null;
  const present = (group: DetailGroup) => DETAIL_FIELDS[group].some((name) => fields[name] !== undefined && fields[name] !== null);
  const stray = (['MIGRAINE', 'PAIN', 'SKIN_HAIR'] as DetailGroup[]).some((group) => group !== term?.group && present(group));
  if (stray) throw new BadRequestException({ statusCode: 400, error: 'DRAFT_INVALID', message: 'These details do not belong to this symptom.', fields: ['details'] });
  if (!term || !present(term.group)) return null;
  const pick = (names: readonly string[]): Plain => Object.fromEntries(names.filter((name) => fields[name] !== undefined && fields[name] !== null).map((name) => [name, fields[name]]));
  if (term.group === 'MIGRAINE') {
    const details = pick(DETAIL_FIELDS.MIGRAINE);
    return { group: term.group, cls: EpisodeDetailsDto, dto: details, body: details };
  }
  if (term.group === 'PAIN') {
    const details: Plain = {};
    if (fields.painFeels !== undefined) details.feels = fields.painFeels;
    for (const name of ['dailyImpact', 'duringSex', 'openingBowels', 'passingUrine']) if (fields[name] !== undefined) details[name] = fields[name];
    return { group: term.group, cls: AddPainDetailDto, dto: { details }, body: { details } };
  }
  const areas = { areas: fields.skinAreas };
  return { group: term.group, cls: BodyAreasDto, dto: areas, body: areas };
}

/** The same check the route's pipe makes, for the details. */
export async function validatedDetails(request: DetailsRequest): Promise<void> {
  const instance = plainToInstance(request.cls, request.dto, { enableImplicitConversion: false });
  const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
  if (errors.length > 0) throw new BadRequestException({ statusCode: 400, error: 'DRAFT_INVALID', message: 'The details of this entry are not valid.', fields: errors.map((error) => error.property) });
}
