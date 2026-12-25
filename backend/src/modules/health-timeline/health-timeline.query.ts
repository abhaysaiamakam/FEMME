import { Prisma } from '../../generated/prisma/client.js';
import { LIFE_STAGE_CATALOGUE, LIFE_STAGES } from '../life-stage/life-stage-catalogue.js';
import type { ListHealthTimelineDto } from './dto/list-health-timeline.dto.js';
import { TIMELINE_DOMAINS, type TimelineCursor } from './timeline.types.js';

/**
 * Builds the production Unified Health Timeline SQL query.
 *
 * Shared by the API service and the isolated performance benchmark.
 * Keep this as the single source of truth for timeline aggregation.
 */
/**
 * `dated`: the dated page (plan §4.4). `undated`: items with an UNKNOWN date,
 * served separately. `undatedCount`: their number for `undatedCount`.
 */
export type TimelineQueryMode = 'dated' | 'undated' | 'undatedCount' | 'datedTypeCounts' | 'undatedTypeCounts';

/** The columns every branch selects, in this order. */
const COLUMNS = Prisma.raw(
  '"sourceId", "sourceType", "type", "occurredAt", "dateBasis", "title", "summary", "source", "verification", "conditionId", "medicationId", "documentId", "observationId", "inputChannel", "revision", "lastCorrectedAt", "datePrecision", "dateOn", "dateTimeZone", "dateTimeZoneSource"',
);

/** Every source of the timeline, one query each, all limited to her rows. */
function timelineBranches(actorId: string): Prisma.Sql[] {
  return [
    Prisma.sql`
          /* User-recorded health events */
          SELECT
            h."id"::text AS "sourceId",
            'HealthEvent'::text AS "sourceType",
            'HEALTH_EVENT'::text AS "type",
            CASE
              WHEN h."occurredPrecision" = 'DATETIME' THEN h."occurredAt"
              WHEN h."occurredPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN h."occurredOn"::timestamp
            END AS "occurredAt",
            'OCCURRED_AT'::text AS "dateBasis",
            h."title"::text AS "title",
            NULLIF(
              CONCAT_WS(' · ', h."type"::text, h."clinicianName", h."facilityName", h."description"),
              ''
            )::text AS "summary",
            h."source"::text AS "source",
            h."verification"::text AS "verification",
            h."conditionId"::text AS "conditionId",
            NULL::text AS "medicationId",
            NULL::text AS "documentId",
            NULL::text AS "observationId",
            h."inputChannel"::text AS "inputChannel",
            h."revision" AS "revision",
            h."lastCorrectedAt" AS "lastCorrectedAt",
            h."occurredPrecision"::text AS "datePrecision",
            h."occurredOn" AS "dateOn",
            h."occurredTimeZone" AS "dateTimeZone",
            h."occurredTimeZoneSource"::text AS "dateTimeZoneSource"
          FROM "HealthEvent" h
          WHERE h."userId" = ${actorId}`,

    Prisma.sql`
          /* Medical conditions: diagnosed date when present,
             otherwise visibly identified as a record date. */
          SELECT
            c."id"::text,
            'MedicalCondition'::text,
            'CONDITION'::text,
            COALESCE(CASE
              WHEN c."diagnosedPrecision" = 'DATETIME' THEN c."diagnosedAt"
              WHEN c."diagnosedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN c."diagnosedOn"::timestamp
            END, c."createdAt"),
            CASE
              WHEN c."diagnosedPrecision" IN ('DATETIME', 'DAY', 'MONTH', 'YEAR') THEN 'DIAGNOSED_AT'
              ELSE 'RECORDED_AT'
            END::text,
            ('Condition record: ' || c."name")::text,
            c."status"::text,
            c."source"::text,
            c."verification"::text,
            c."id"::text,
            NULL::text,
            NULL::text,
            NULL::text,
            c."inputChannel"::text,
            c."revision",
            c."lastCorrectedAt",
            CASE WHEN c."diagnosedPrecision" IN ('DATETIME', 'DAY', 'MONTH', 'YEAR') THEN c."diagnosedPrecision"::text ELSE 'DATETIME' END,
            CASE WHEN c."diagnosedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN c."diagnosedOn" END,
            CASE WHEN c."diagnosedPrecision" = 'DATETIME' THEN c."diagnosedTimeZone" END,
            CASE WHEN c."diagnosedPrecision" = 'DATETIME' THEN c."diagnosedTimeZoneSource"::text WHEN c."diagnosedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN NULL ELSE 'NOT_CAPTURED' END
          FROM "MedicalCondition" c
          WHERE c."userId" = ${actorId}`,

    Prisma.sql`
          /* Condition resolution */
          SELECT
            c."id"::text,
            'MedicalCondition'::text,
            'CONDITION_RESOLVED'::text,
            CASE
              WHEN c."resolvedPrecision" = 'DATETIME' THEN c."resolvedAt"
              WHEN c."resolvedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN c."resolvedOn"::timestamp
            END,
            'RESOLVED_AT'::text,
            ('Condition resolved: ' || c."name")::text,
            c."status"::text,
            c."source"::text,
            c."verification"::text,
            c."id"::text,
            NULL::text,
            NULL::text,
            NULL::text,
            c."inputChannel"::text,
            c."revision",
            c."lastCorrectedAt",
            c."resolvedPrecision"::text,
            c."resolvedOn",
            c."resolvedTimeZone",
            c."resolvedTimeZoneSource"::text
          FROM "MedicalCondition" c
          WHERE c."userId" = ${actorId}
            AND c."resolvedPrecision" IS NOT NULL`,

    Prisma.sql`
          /* Symptoms */
          SELECT
            s."id"::text,
            'SymptomEntry'::text,
            'SYMPTOM'::text,
            CASE
              WHEN s."startedPrecision" = 'DATETIME' THEN s."startedAt"
              WHEN s."startedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN s."startedOn"::timestamp
            END,
            'STARTED_AT'::text,
            s."name"::text,
            NULLIF(
              CONCAT_WS(
                ' · ',
                CASE WHEN EXISTS (SELECT 1 FROM "MigraineEpisode" me2 WHERE me2."symptomEntryId" = s."id") THEN 'migraine episode' END,
                s."severity"::text,
                'pain ' || s."painScore"::text || '/10',
                s."bodyLocation",
                s."description"
              ),
              ''
            )::text,
            s."source"::text,
            s."verification"::text,
            s."conditionId"::text,
            NULL::text,
            NULL::text,
            NULL::text,
            s."inputChannel"::text,
            s."revision",
            s."lastCorrectedAt",
            s."startedPrecision"::text,
            s."startedOn",
            s."startedTimeZone",
            s."startedTimeZoneSource"::text
          FROM "SymptomEntry" s
          WHERE s."userId" = ${actorId} AND s."duplicateOfId" IS NULL`,

    Prisma.sql`
          /* Symptom end */
          SELECT
            s."id"::text,
            'SymptomEntry'::text,
            'SYMPTOM_ENDED'::text,
            CASE
              WHEN s."endedPrecision" = 'DATETIME' THEN s."endedAt"
              WHEN s."endedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN s."endedOn"::timestamp
            END,
            'ENDED_AT'::text,
            ('Symptom ended: ' || s."name")::text,
            NULLIF(
              CONCAT_WS(
                ' · ',
                s."severity"::text,
                s."bodyLocation"
              ),
              ''
            )::text,
            s."source"::text,
            s."verification"::text,
            s."conditionId"::text,
            NULL::text,
            NULL::text,
            NULL::text,
            s."inputChannel"::text,
            s."revision",
            s."lastCorrectedAt",
            s."endedPrecision"::text,
            s."endedOn",
            s."endedTimeZone",
            s."endedTimeZoneSource"::text
          FROM "SymptomEntry" s
          WHERE s."userId" = ${actorId} AND s."duplicateOfId" IS NULL
            AND s."endedPrecision" IS NOT NULL`,

    Prisma.sql`
          /* Menstrual cycle records */
          SELECT
            cr."id"::text,
            'CycleRecord'::text,
            'CYCLE_RECORD'::text,
            cr."periodStart",
            'PERIOD_START'::text,
            'Menstrual cycle record'::text,
            NULLIF(
              CONCAT_WS(
                ' · ',
                cr."bleedingIntensity"::text,
                cr."cycleNotes"
              ),
              ''
            )::text,
            cr."source"::text,
            cr."verification"::text,
            NULL::text,
            NULL::text,
            NULL::text,
            NULL::text,
            cr."inputChannel"::text,
            cr."revision",
            cr."lastCorrectedAt",
            'DAY'::text,
            cr."periodStart",
            NULL::text,
            NULL::text
          FROM "CycleRecord" cr
          WHERE cr."userId" = ${actorId} AND cr."duplicateOfId" IS NULL`,

    Prisma.sql`
          /* Period end */
          SELECT
            cr."id"::text,
            'CycleRecord'::text,
            'CYCLE_PERIOD_ENDED'::text,
            cr."periodEnd",
            'PERIOD_END'::text,
            'Menstrual period ended'::text,
            NULLIF(
              CONCAT_WS(
                ' · ',
                cr."bleedingIntensity"::text,
                cr."cycleNotes"
              ),
              ''
            )::text,
            cr."source"::text,
            cr."verification"::text,
            NULL::text,
            NULL::text,
            NULL::text,
            NULL::text,
            cr."inputChannel"::text,
            cr."revision",
            cr."lastCorrectedAt",
            'DAY'::text,
            cr."periodEnd",
            NULL::text,
            NULL::text
          FROM "CycleRecord" cr
          WHERE cr."userId" = ${actorId} AND cr."duplicateOfId" IS NULL
            AND cr."periodEnd" IS NOT NULL`,

    Prisma.sql`
          /* Reproductive observations: observedOn is a calendar DATE,
             represented at midnight UTC without exposing private notes/details. */
          SELECT
            ro."id"::text,
            'ReproductiveObservation'::text,
            'REPRODUCTIVE_OBSERVATION'::text,
            ro."observedOn"::timestamp,
            'OBSERVED_ON'::text,
            CASE ro."type"::text
              WHEN 'BASAL_BODY_TEMPERATURE'
                THEN 'Basal body temperature recorded'
              WHEN 'CERVICAL_MUCUS'
                THEN 'Cervical mucus observation'
              WHEN 'CERVICAL_OBSERVATION'
                THEN 'Cervical observation'
              WHEN 'OVULATION_TEST'
                THEN 'Ovulation test'
              WHEN 'SPOTTING'
                THEN 'Spotting recorded'
              WHEN 'INTERMENSTRUAL_BLEEDING'
                THEN 'Intermenstrual bleeding recorded'
              WHEN 'FERTILITY_INDICATOR'
                THEN 'Fertility indicator recorded'
              ELSE 'Reproductive observation'
            END::text,
            NULL::text,
            ro."source"::text,
            ro."verification"::text,
            NULL::text,
            NULL::text,
            NULL::text,
            ro."id"::text,
            ro."inputChannel"::text,
            ro."revision",
            ro."lastCorrectedAt",
            'DAY'::text,
            ro."observedOn",
            NULL::text,
            NULL::text
          FROM "ReproductiveObservation" ro
          WHERE ro."userId" = ${actorId}`,

    Prisma.sql`
          /* Predictions are separately typed and opt-in.
             They are never represented as actual cycle events. */
          SELECT
            cp."id"::text,
            'CyclePrediction'::text,
            'CYCLE_PREDICTION'::text,
            cp."predictedDate",
            'PREDICTED_DATE'::text,
            ('Predicted ' || cp."type"::text)::text,
            NULL::text,
            cp."source"::text,
            cp."verification"::text,
            NULL::text,
            NULL::text,
            NULL::text,
            NULL::text,
            cp."inputChannel"::text,
            NULL::int,
            NULL::timestamp,
            'DAY'::text,
            cp."predictedDate",
            NULL::text,
            NULL::text
          FROM "CyclePrediction" cp
          WHERE cp."userId" = ${actorId}`,

    Prisma.sql`
          /* Medication record / start */
          SELECT
            m."id"::text,
            'Medication'::text,
            'MEDICATION'::text,
            COALESCE(CASE
              WHEN m."startedPrecision" = 'DATETIME' THEN m."startedAt"
              WHEN m."startedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN m."startedOn"::timestamp
            END, m."createdAt"),
            CASE
              WHEN m."startedPrecision" IN ('DATETIME', 'DAY', 'MONTH', 'YEAR') THEN 'STARTED_AT'
              ELSE 'RECORDED_AT'
            END::text,
            ('Medication: ' || m."name")::text,
            NULLIF(
              CONCAT_WS(
                ' · ',
                m."strength",
                m."dosage",
                m."frequency",
                m."status"::text
              ),
              ''
            )::text,
            m."source"::text,
            m."verification"::text,
            m."conditionId"::text,
            m."id"::text,
            NULL::text,
            NULL::text,
            m."inputChannel"::text,
            m."revision",
            m."lastCorrectedAt",
            CASE WHEN m."startedPrecision" IN ('DATETIME', 'DAY', 'MONTH', 'YEAR') THEN m."startedPrecision"::text ELSE 'DATETIME' END,
            CASE WHEN m."startedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN m."startedOn" END,
            CASE WHEN m."startedPrecision" = 'DATETIME' THEN m."startedTimeZone" END,
            CASE WHEN m."startedPrecision" = 'DATETIME' THEN m."startedTimeZoneSource"::text WHEN m."startedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN NULL ELSE 'NOT_CAPTURED' END
          FROM "Medication" m
          WHERE m."userId" = ${actorId}`,

    Prisma.sql`
          /* Medication prescription */
          SELECT
            m."id"::text,
            'Medication'::text,
            'MEDICATION_PRESCRIBED'::text,
            CASE
              WHEN m."prescribedPrecision" = 'DATETIME' THEN m."prescribedAt"
              WHEN m."prescribedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN m."prescribedOn"::timestamp
            END,
            'PRESCRIBED_AT'::text,
            ('Medication prescribed: ' || m."name")::text,
            m."prescribedBy"::text,
            m."source"::text,
            m."verification"::text,
            m."conditionId"::text,
            m."id"::text,
            m."prescriptionDocumentId"::text,
            NULL::text,
            m."inputChannel"::text,
            m."revision",
            m."lastCorrectedAt",
            m."prescribedPrecision"::text,
            m."prescribedOn",
            m."prescribedTimeZone",
            m."prescribedTimeZoneSource"::text
          FROM "Medication" m
          WHERE m."userId" = ${actorId}
            AND m."prescribedPrecision" IS NOT NULL`,

    Prisma.sql`
          /* Medication ended */
          SELECT
            m."id"::text,
            'Medication'::text,
            'MEDICATION_ENDED'::text,
            CASE
              WHEN m."endedPrecision" = 'DATETIME' THEN m."endedAt"
              WHEN m."endedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN m."endedOn"::timestamp
            END,
            'ENDED_AT'::text,
            ('Medication ended: ' || m."name")::text,
            m."status"::text,
            m."source"::text,
            m."verification"::text,
            m."conditionId"::text,
            m."id"::text,
            NULL::text,
            NULL::text,
            m."inputChannel"::text,
            m."revision",
            m."lastCorrectedAt",
            m."endedPrecision"::text,
            m."endedOn",
            m."endedTimeZone",
            m."endedTimeZoneSource"::text
          FROM "Medication" m
          WHERE m."userId" = ${actorId}
            AND m."endedPrecision" IS NOT NULL`,

    Prisma.sql`
          /* Medication schedules are plans, not dose confirmations. */
          SELECT
            ms."id"::text,
            'MedicationSchedule'::text,
            'MEDICATION_SCHEDULE'::text,
            ms."startsAt",
            'PLANNED_SCHEDULE_START'::text,
            ('Planned medication schedule start: ' || med."name")::text,
            NULLIF(
              CONCAT_WS(
                ' · ',
                ms."frequencyType"::text,
                CASE
                  WHEN ms."isActive" THEN 'Active schedule'
                  ELSE 'Inactive schedule'
                END
              ),
              ''
            )::text,
            ms."source"::text,
            ms."verification"::text,
            med."conditionId"::text,
            med."id"::text,
            NULL::text,
            NULL::text,
            ms."inputChannel"::text,
            ms."revision",
            ms."lastCorrectedAt",
            'DATETIME'::text,
            NULL::date,
            NULL::text,
            'NOT_CAPTURED'::text
          FROM "MedicationSchedule" ms
          INNER JOIN "Medication" med
            ON med."id" = ms."medicationId"
            AND med."userId" = ms."userId"
          WHERE ms."userId" = ${actorId}`,

    Prisma.sql`
          /* Medication schedule end */
          SELECT
            ms."id"::text,
            'MedicationSchedule'::text,
            'MEDICATION_SCHEDULE_ENDED'::text,
            ms."endsAt",
            'PLANNED_SCHEDULE_END'::text,
            ('Planned medication schedule end: ' || med."name")::text,
            ms."instructions"::text,
            ms."source"::text,
            ms."verification"::text,
            med."conditionId"::text,
            med."id"::text,
            NULL::text,
            NULL::text,
            ms."inputChannel"::text,
            ms."revision",
            ms."lastCorrectedAt",
            'DATETIME'::text,
            NULL::date,
            NULL::text,
            'NOT_CAPTURED'::text
          FROM "MedicationSchedule" ms
          INNER JOIN "Medication" med
            ON med."id" = ms."medicationId"
            AND med."userId" = ms."userId"
          WHERE ms."userId" = ${actorId}
            AND ms."endsAt" IS NOT NULL`,

    Prisma.sql`
          /* Dose logs: actual taken time, scheduled time,
             or record time, each explicitly labelled. */
          SELECT
            dl."id"::text,
            'MedicationDoseLog'::text,
            'MEDICATION_DOSE'::text,
            CASE
              WHEN dl."status" = 'TAKEN'
                AND dl."takenAt" IS NOT NULL
                THEN dl."takenAt"
              WHEN dl."scheduledFor" IS NOT NULL
                THEN dl."scheduledFor"
              ELSE dl."recordedAt"
            END,
            CASE
              WHEN dl."status" = 'TAKEN'
                AND dl."takenAt" IS NOT NULL
                THEN 'TAKEN_AT'
              WHEN dl."scheduledFor" IS NOT NULL
                THEN 'SCHEDULED_FOR'
              ELSE 'RECORDED_AT'
            END::text,
            (
              CASE dl."status"::text
                WHEN 'TAKEN' THEN 'Dose taken: '
                WHEN 'SKIPPED' THEN 'Dose skipped: '
                WHEN 'MISSED' THEN 'Dose missed: '
                ELSE 'Medication dose: '
              END || med."name"
            )::text,
            dl."notes"::text,
            dl."source"::text,
            dl."verification"::text,
            med."conditionId"::text,
            dl."medicationId"::text,
            NULL::text,
            NULL::text,
            dl."inputChannel"::text,
            dl."revision",
            dl."lastCorrectedAt",
            'DATETIME'::text,
            NULL::date,
            NULL::text,
            'NOT_CAPTURED'::text
          FROM "MedicationDoseLog" dl
          INNER JOIN "Medication" med
            ON med."id" = dl."medicationId"
            AND med."userId" = dl."userId"
          WHERE dl."userId" = ${actorId}`,

    Prisma.sql`
          /* Medication reactions */
          SELECT
            mr."id"::text,
            'MedicationReaction'::text,
            'MEDICATION_REACTION'::text,
            CASE
              WHEN mr."startedPrecision" = 'DATETIME' THEN mr."startedAt"
              WHEN mr."startedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN mr."startedOn"::timestamp
            END,
            'STARTED_AT'::text,
            ('Medication reaction: ' || mr."name")::text,
            NULLIF(
              CONCAT_WS(
                ' · ',
                mr."severity"::text,
                mr."description"
              ),
              ''
            )::text,
            mr."source"::text,
            mr."verification"::text,
            med."conditionId"::text,
            mr."medicationId"::text,
            NULL::text,
            NULL::text,
            mr."inputChannel"::text,
            mr."revision",
            mr."lastCorrectedAt",
            mr."startedPrecision"::text,
            mr."startedOn",
            mr."startedTimeZone",
            mr."startedTimeZoneSource"::text
          FROM "MedicationReaction" mr
          INNER JOIN "Medication" med
            ON med."id" = mr."medicationId"
            AND med."userId" = mr."userId"
          WHERE mr."userId" = ${actorId}`,

    Prisma.sql`
          /* Medication reaction end */
          SELECT
            mr."id"::text,
            'MedicationReaction'::text,
            'MEDICATION_REACTION_ENDED'::text,
            CASE
              WHEN mr."endedPrecision" = 'DATETIME' THEN mr."endedAt"
              WHEN mr."endedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN mr."endedOn"::timestamp
            END,
            'ENDED_AT'::text,
            ('Medication reaction ended: ' || mr."name")::text,
            mr."severity"::text,
            mr."source"::text,
            mr."verification"::text,
            med."conditionId"::text,
            mr."medicationId"::text,
            NULL::text,
            NULL::text,
            mr."inputChannel"::text,
            mr."revision",
            mr."lastCorrectedAt",
            mr."endedPrecision"::text,
            mr."endedOn",
            mr."endedTimeZone",
            mr."endedTimeZoneSource"::text
          FROM "MedicationReaction" mr
          INNER JOIN "Medication" med
            ON med."id" = mr."medicationId"
            AND med."userId" = mr."userId"
          WHERE mr."userId" = ${actorId}
            AND mr."endedPrecision" IS NOT NULL`,

    Prisma.sql`
          /* Measurements */
          SELECT
            me."id"::text,
            'Measurement'::text,
            'MEASUREMENT'::text,
            CASE
              WHEN me."measuredPrecision" = 'DATETIME' THEN me."measuredAt"
              WHEN me."measuredPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN me."measuredOn"::timestamp
            END,
            'MEASURED_AT'::text,
            me."type"::text,
            (me."value"::text || ' ' || me."unit")::text,
            me."source"::text,
            me."verification"::text,
            NULL::text,
            NULL::text,
            NULL::text,
            NULL::text,
            me."inputChannel"::text,
            me."revision",
            me."lastCorrectedAt",
            me."measuredPrecision"::text,
            me."measuredOn",
            me."measuredTimeZone",
            me."measuredTimeZoneSource"::text
          FROM "Measurement" me
          WHERE me."userId" = ${actorId} AND me."duplicateOfId" IS NULL`,

    Prisma.sql`
          /* Laboratory results */
          SELECT
            lr."id"::text,
            'LaboratoryResult'::text,
            'LABORATORY_RESULT'::text,
            COALESCE(
              CASE
              WHEN lr."collectedPrecision" = 'DATETIME' THEN lr."collectedAt"
              WHEN lr."collectedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN lr."collectedOn"::timestamp
            END,
              CASE
              WHEN lr."reportedPrecision" = 'DATETIME' THEN lr."reportedAt"
              WHEN lr."reportedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN lr."reportedOn"::timestamp
            END,
              lr."createdAt"
            ),
            CASE
              WHEN lr."collectedPrecision" IN ('DATETIME', 'DAY', 'MONTH', 'YEAR') THEN 'COLLECTED_AT'
              WHEN lr."reportedPrecision" IN ('DATETIME', 'DAY', 'MONTH', 'YEAR') THEN 'REPORTED_AT'
              ELSE 'RECORDED_AT'
            END::text,
            lr."testName"::text,
            NULLIF(
              CONCAT_WS(
                ' · ',
                COALESCE(lr."value"::text, lr."textValue"),
                lr."unit",
                CASE
                  WHEN lr."referenceRange" IS NOT NULL
                    THEN 'Reference: ' || lr."referenceRange"
                  ELSE NULL
                END
              ),
              ''
            )::text,
            lr."source"::text,
            lr."verification"::text,
            lr."conditionId"::text,
            NULL::text,
            lr."sourceDocumentId"::text,
            lr."sourceObservationId"::text,
            lr."inputChannel"::text,
            lr."revision",
            lr."lastCorrectedAt",
            CASE WHEN lr."collectedPrecision" IN ('DATETIME', 'DAY', 'MONTH', 'YEAR') THEN lr."collectedPrecision"::text WHEN lr."reportedPrecision" IN ('DATETIME', 'DAY', 'MONTH', 'YEAR') THEN lr."reportedPrecision"::text ELSE 'DATETIME' END,
            CASE WHEN lr."collectedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN lr."collectedOn" WHEN lr."collectedPrecision" IN ('DATETIME', 'DAY', 'MONTH', 'YEAR') THEN NULL WHEN lr."reportedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN lr."reportedOn" END,
            CASE WHEN lr."collectedPrecision" = 'DATETIME' THEN lr."collectedTimeZone" WHEN lr."collectedPrecision" IN ('DATETIME', 'DAY', 'MONTH', 'YEAR') THEN NULL WHEN lr."reportedPrecision" = 'DATETIME' THEN lr."reportedTimeZone" END,
            CASE
              WHEN lr."collectedPrecision" = 'DATETIME' THEN lr."collectedTimeZoneSource"::text
              WHEN lr."collectedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN NULL
              WHEN lr."reportedPrecision" = 'DATETIME' THEN lr."reportedTimeZoneSource"::text
              WHEN lr."reportedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN NULL
              ELSE 'NOT_CAPTURED'
            END
          FROM "LaboratoryResult" lr
          WHERE lr."userId" = ${actorId} AND lr."duplicateOfId" IS NULL`,

    Prisma.sql`
          /* Laboratory report availability is distinct from specimen collection. */
          SELECT
            lr."id"::text,
            'LaboratoryResult'::text,
            'LABORATORY_RESULT_REPORTED'::text,
            CASE
              WHEN lr."reportedPrecision" = 'DATETIME' THEN lr."reportedAt"
              WHEN lr."reportedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN lr."reportedOn"::timestamp
            END,
            'REPORTED_AT'::text,
            ('Lab result reported: ' || lr."testName")::text,
            NULLIF(
              CONCAT_WS(
                ' · ',
                COALESCE(lr."value"::text, lr."textValue"),
                lr."unit"
              ),
              ''
            )::text,
            lr."source"::text,
            lr."verification"::text,
            lr."conditionId"::text,
            NULL::text,
            lr."sourceDocumentId"::text,
            lr."sourceObservationId"::text,
            lr."inputChannel"::text,
            lr."revision",
            lr."lastCorrectedAt",
            lr."reportedPrecision"::text,
            lr."reportedOn",
            lr."reportedTimeZone",
            lr."reportedTimeZoneSource"::text
          FROM "LaboratoryResult" lr
          WHERE lr."userId" = ${actorId} AND lr."duplicateOfId" IS NULL
            AND lr."collectedPrecision" IN ('DATETIME', 'DAY', 'MONTH', 'YEAR')
            AND lr."reportedPrecision" IS NOT NULL
            AND (lr."reportedPrecision", lr."reportedAt", lr."reportedOn") IS DISTINCT FROM (lr."collectedPrecision", lr."collectedAt", lr."collectedOn")`,

    Prisma.sql`
          /* Documents: upload time is explicitly not a clinical date. */
          SELECT
            d."id"::text,
            'MedicalDocument'::text,
            'MEDICAL_DOCUMENT'::text,
            d."uploadedAt",
            'UPLOADED_AT'::text,
            'Medical document uploaded'::text,
            NULLIF(
              CONCAT_WS(' · ', d."type"::text, d."status"::text),
              ''
            )::text,
            d."source"::text,
            d."verification"::text,
            NULL::text,
            NULL::text,
            d."id"::text,
            NULL::text,
            d."inputChannel"::text,
            NULL::int,
            NULL::timestamp,
            'DATETIME'::text,
            NULL::date,
            NULL::text,
            'NOT_CAPTURED'::text
          FROM "MedicalDocument" d
          WHERE d."userId" = ${actorId}`,

    Prisma.sql`
          /* Document's own date, distinct from upload date. */
          SELECT
            d."id"::text,
            'MedicalDocument'::text,
            'MEDICAL_DOCUMENT_DATE'::text,
            CASE
              WHEN d."documentPrecision" = 'DATETIME' THEN d."documentDate"
              WHEN d."documentPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN d."documentOn"::timestamp
            END,
            'DOCUMENT_DATE'::text,
            'Medical document date'::text,
            NULLIF(
              CONCAT_WS(' · ', d."type"::text, d."status"::text),
              ''
            )::text,
            d."source"::text,
            d."verification"::text,
            NULL::text,
            NULL::text,
            d."id"::text,
            NULL::text,
            d."inputChannel"::text,
            NULL::int,
            NULL::timestamp,
            d."documentPrecision"::text,
            d."documentOn",
            d."documentTimeZone",
            d."documentTimeZoneSource"::text
          FROM "MedicalDocument" d
          WHERE d."userId" = ${actorId}
            AND d."documentPrecision" IS NOT NULL
            AND (d."documentPrecision" <> 'DATETIME' OR d."documentDate" IS DISTINCT FROM d."uploadedAt")`,

    Prisma.sql`
          /* SleepEntry (M10.1): one item per entry; her private note is not repeated here. */
          SELECT
            sl."id"::text,
            'SleepEntry'::text,
            'SLEEP'::text,
            CASE
              WHEN sl."startedPrecision" = 'DATETIME' THEN sl."startedAt"
              WHEN sl."startedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN sl."startedOn"::timestamp
            END,
            'STARTED_AT'::text,
            'Sleep'::text,
            NULLIF(CONCAT_WS(' · ', sl."durationMinutes"::text || ' min', sl."quality"::text), '')::text,
            sl."source"::text,
            sl."verification"::text,
            NULL::text,
            NULL::text,
            NULL::text,
            NULL::text,
            sl."inputChannel"::text,
            sl."revision",
            sl."lastCorrectedAt",
            sl."startedPrecision"::text,
            sl."startedOn",
            sl."startedTimeZone",
            sl."startedTimeZoneSource"::text
          FROM "SleepEntry" sl
          WHERE sl."userId" = ${actorId}`,

    Prisma.sql`
          /* ActivityEntry (M10.1): one item per entry; her private note is not repeated here. */
          SELECT
            ac."id"::text,
            'ActivityEntry'::text,
            'ACTIVITY'::text,
            CASE
              WHEN ac."startedPrecision" = 'DATETIME' THEN ac."startedAt"
              WHEN ac."startedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN ac."startedOn"::timestamp
            END,
            'STARTED_AT'::text,
            ac."name"::text,
            NULLIF(CONCAT_WS(' · ', ac."durationMinutes"::text || ' min', ac."effort"::text), '')::text,
            ac."source"::text,
            ac."verification"::text,
            NULL::text,
            NULL::text,
            NULL::text,
            NULL::text,
            ac."inputChannel"::text,
            ac."revision",
            ac."lastCorrectedAt",
            ac."startedPrecision"::text,
            ac."startedOn",
            ac."startedTimeZone",
            ac."startedTimeZoneSource"::text
          FROM "ActivityEntry" ac
          WHERE ac."userId" = ${actorId}`,

    Prisma.sql`
          /* Food log (M10.1): her own words and the meal she named; no totals. */
          SELECT
            fo."id"::text,
            'FoodEntry'::text,
            'FOOD'::text,
            CASE
              WHEN fo."occurredPrecision" = 'DATETIME' THEN fo."occurredAt"
              WHEN fo."occurredPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN fo."occurredOn"::timestamp
            END,
            'OCCURRED_AT'::text,
            fo."description"::text,
            fo."mealType"::text,
            fo."source"::text,
            fo."verification"::text,
            NULL::text,
            NULL::text,
            NULL::text,
            NULL::text,
            fo."inputChannel"::text,
            fo."revision",
            fo."lastCorrectedAt",
            fo."occurredPrecision"::text,
            fo."occurredOn",
            fo."occurredTimeZone",
            fo."occurredTimeZoneSource"::text
          FROM "FoodEntry" fo
          WHERE fo."userId" = ${actorId}`,

    Prisma.sql`
          /* Drinks (M10.1): one item per drink, as recorded; never added up. */
          SELECT
            hy."id"::text,
            'HydrationEntry'::text,
            'HYDRATION'::text,
            CASE
              WHEN hy."occurredPrecision" = 'DATETIME' THEN hy."occurredAt"
              WHEN hy."occurredPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN hy."occurredOn"::timestamp
            END,
            'OCCURRED_AT'::text,
            COALESCE(hy."drink", 'Drink')::text,
            (trim_scale(hy."amount")::text || ' ' || hy."unit")::text,
            hy."source"::text,
            hy."verification"::text,
            NULL::text,
            NULL::text,
            NULL::text,
            NULL::text,
            hy."inputChannel"::text,
            hy."revision",
            hy."lastCorrectedAt",
            hy."occurredPrecision"::text,
            hy."occurredOn",
            hy."occurredTimeZone",
            hy."occurredTimeZoneSource"::text
          FROM "HydrationEntry" hy
          WHERE hy."userId" = ${actorId}`,

    Prisma.sql`
          /* Check-ins (M10.1): her rating as chosen; no note, average or interpretation. */
          SELECT
            wc."id"::text,
            'WellbeingCheckIn'::text,
            'CHECK_IN'::text,
            CASE
              WHEN wc."occurredPrecision" = 'DATETIME' THEN wc."occurredAt"
              WHEN wc."occurredPrecision" = 'DAY' THEN wc."occurredOn"::timestamp
            END,
            'OCCURRED_AT'::text,
            initcap(wc."kind"::text)::text,
            COALESCE(wc."rating"::text || ' of 5', wc."stressLevel"::text),
            wc."source"::text,
            wc."verification"::text,
            NULL::text,
            NULL::text,
            NULL::text,
            NULL::text,
            wc."inputChannel"::text,
            wc."revision",
            wc."lastCorrectedAt",
            wc."occurredPrecision"::text,
            wc."occurredOn",
            wc."occurredTimeZone",
            wc."occurredTimeZoneSource"::text
          FROM "WellbeingCheckIn" wc
          WHERE wc."userId" = ${actorId}`,

    Prisma.sql`
          /* Milestone (M12.1): a stage she confirmed, on her own timeline only. The day she gave, or no date at all (never the day she confirmed it). */
          SELECT
            ls."id"::text,
            'LifeStageEntry'::text,
            'MILESTONE'::text,
            CASE WHEN ls."effectiveOn" IS NOT NULL THEN ls."effectiveOn"::timestamp END,
            'STARTED_AT'::text,
            ${LIFE_STAGE_TITLE},
            NULL::text,
            ls."source"::text,
            ls."verification"::text,
            NULL::text,
            NULL::text,
            NULL::text,
            NULL::text,
            ls."inputChannel"::text,
            ls."revision",
            ls."lastCorrectedAt",
            CASE WHEN ls."effectiveOn" IS NOT NULL THEN 'DAY' ELSE 'UNKNOWN' END::text,
            ls."effectiveOn",
            NULL::text,
            NULL::text
          FROM "LifeStageEntry" ls
          WHERE ls."userId" = ${actorId}`,

    Prisma.sql`
          /* Milestone (M12.2): one she noted in her pregnancy, on her own timeline only. A neutral heading; her own short words as the summary. */
          SELECT
            pm."id"::text,
            'PregnancyMilestone'::text,
            'MILESTONE'::text,
            pm."day"::timestamp,
            'OCCURRED_AT'::text,
            'Pregnancy milestone'::text,
            pm."title",
            pm."source"::text,
            pm."verification"::text,
            NULL::text,
            NULL::text,
            NULL::text,
            NULL::text,
            pm."inputChannel"::text,
            pm."revision",
            pm."lastCorrectedAt",
            'DAY'::text,
            pm."day",
            NULL::text,
            NULL::text
          FROM "PregnancyMilestone" pm
          WHERE pm."userId" = ${actorId}`,

    Prisma.sql`
          /* Appointment (H3 stage D): a visit she keeps, on her own timeline only. The heading says what she recorded (planned, attended or cancelled), never that a visit happened when she has not said so; her own title is the summary. */
          SELECT
            ap."id"::text,
            'Appointment'::text,
            'APPOINTMENT'::text,
            ap."day"::timestamp,
            'OCCURRED_AT'::text,
            CASE ap."status" WHEN 'ATTENDED' THEN 'Appointment attended' WHEN 'CANCELLED' THEN 'Appointment cancelled' ELSE 'Appointment planned' END::text,
            ap."title",
            ap."source"::text,
            ap."verification"::text,
            NULL::text,
            NULL::text,
            NULL::text,
            NULL::text,
            ap."inputChannel"::text,
            ap."revision",
            ap."lastCorrectedAt",
            'DAY'::text,
            ap."day",
            NULL::text,
            NULL::text
          FROM "Appointment" ap
          WHERE ap."userId" = ${actorId}`,

    Prisma.sql`
          /* Private journal (M10.1, D6): on her own timeline only, and never any of its words. */
          SELECT
            jo."id"::text,
            'JournalEntry'::text,
            'JOURNAL'::text,
            CASE
              WHEN jo."occurredPrecision" = 'DATETIME' THEN jo."occurredAt"
              WHEN jo."occurredPrecision" = 'DAY' THEN jo."occurredOn"::timestamp
            END,
            'OCCURRED_AT'::text,
            'Journal entry'::text,
            NULL::text,
            jo."source"::text,
            jo."verification"::text,
            NULL::text,
            NULL::text,
            NULL::text,
            NULL::text,
            jo."inputChannel"::text,
            jo."revision",
            jo."lastCorrectedAt",
            jo."occurredPrecision"::text,
            jo."occurredOn",
            jo."occurredTimeZone",
            jo."occurredTimeZoneSource"::text
          FROM "JournalEntry" jo
          WHERE jo."userId" = ${actorId}`,

    Prisma.sql`
          /* Daily bleeding (M7.4): a calendar day, as recorded. */
          SELECT
            bd."id"::text,
            'BleedingDay'::text,
            'BLEEDING_DAY'::text,
            bd."day"::timestamp,
            'OBSERVED_ON'::text,
            'Bleeding recorded'::text,
            bd."intensity"::text,
            bd."source"::text,
            bd."verification"::text,
            NULL::text,
            NULL::text,
            NULL::text,
            NULL::text,
            bd."inputChannel"::text,
            bd."revision",
            bd."lastCorrectedAt",
            'DAY'::text,
            bd."day",
            NULL::text,
            NULL::text
          FROM "BleedingDay" bd
          WHERE bd."userId" = ${actorId}`,

    Prisma.sql`
          /* Milestone (M2.5): her first period, from her reproductive history. */
          SELECT
            rh."id"::text,
            'ReproductiveHistory'::text,
            'MILESTONE'::text,
            CASE WHEN rh."menarchePrecision" IN ('DAY', 'MONTH', 'YEAR') THEN rh."menarcheOn"::timestamp END,
            'OCCURRED_AT'::text,
            'First period'::text,
            ('at age ' || rh."menarcheAgeYears"::text),
            rh."source"::text,
            rh."verification"::text,
            NULL::text,
            NULL::text,
            NULL::text,
            NULL::text,
            rh."inputChannel"::text,
            rh."revision",
            rh."lastCorrectedAt",
            COALESCE(rh."menarchePrecision"::text, 'UNKNOWN'),
            rh."menarcheOn",
            NULL::text,
            NULL::text
          FROM "ReproductiveHistory" rh
          WHERE rh."userId" = ${actorId}
            AND (rh."menarchePrecision" IS NOT NULL OR rh."menarcheAgeYears" IS NOT NULL)`,

    Prisma.sql`
          /* Milestone (M2.5): a pregnancy began. Neutral: nothing about how it went. */
          SELECT
            pg."id"::text,
            'Pregnancy'::text,
            'MILESTONE'::text,
            CASE WHEN pg."startedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN pg."startedOn"::timestamp END,
            'STARTED_AT'::text,
            'Pregnancy started'::text,
            NULL::text,
            pg."source"::text,
            pg."verification"::text,
            NULL::text,
            NULL::text,
            NULL::text,
            NULL::text,
            pg."inputChannel"::text,
            pg."revision",
            pg."lastCorrectedAt",
            COALESCE(pg."startedPrecision"::text, 'UNKNOWN'),
            pg."startedOn",
            NULL::text,
            NULL::text
          FROM "Pregnancy" pg
          WHERE pg."userId" = ${actorId}`,

    Prisma.sql`
          /* Milestone (M2.5): a pregnancy ended. Never the outcome: a loss is not restated here. */
          SELECT
            pe."id"::text,
            'Pregnancy'::text,
            'MILESTONE_ENDED'::text,
            CASE WHEN pe."endedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN pe."endedOn"::timestamp END,
            'ENDED_AT'::text,
            'Pregnancy ended'::text,
            NULL::text,
            pe."source"::text,
            pe."verification"::text,
            NULL::text,
            NULL::text,
            NULL::text,
            NULL::text,
            pe."inputChannel"::text,
            pe."revision",
            pe."lastCorrectedAt",
            COALESCE(pe."endedPrecision"::text, 'UNKNOWN'),
            pe."endedOn",
            NULL::text,
            NULL::text
          FROM "Pregnancy" pe
          WHERE pe."userId" = ${actorId}
            AND pe."status" = 'ENDED'`,

    Prisma.sql`
          /* Contraception (M2.5). */
          SELECT
            cn."id"::text,
            'ContraceptionPeriod'::text,
            'CONTRACEPTION'::text,
            CASE WHEN cn."startedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN cn."startedOn"::timestamp END,
            'STARTED_AT'::text,
            'Contraception started'::text,
            cn."method"::text,
            cn."source"::text,
            cn."verification"::text,
            NULL::text,
            cn."medicationId"::text,
            NULL::text,
            NULL::text,
            cn."inputChannel"::text,
            cn."revision",
            cn."lastCorrectedAt",
            COALESCE(cn."startedPrecision"::text, 'UNKNOWN'),
            cn."startedOn",
            NULL::text,
            NULL::text
          FROM "ContraceptionPeriod" cn
          WHERE cn."userId" = ${actorId}`,

    Prisma.sql`
          /* Contraception ended (M2.5). */
          SELECT
            ce."id"::text,
            'ContraceptionPeriod'::text,
            'CONTRACEPTION_ENDED'::text,
            CASE WHEN ce."endedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN ce."endedOn"::timestamp END,
            'ENDED_AT'::text,
            'Contraception ended'::text,
            ce."method"::text,
            ce."source"::text,
            ce."verification"::text,
            NULL::text,
            ce."medicationId"::text,
            NULL::text,
            NULL::text,
            ce."inputChannel"::text,
            ce."revision",
            ce."lastCorrectedAt",
            COALESCE(ce."endedPrecision"::text, 'UNKNOWN'),
            ce."endedOn",
            NULL::text,
            NULL::text
          FROM "ContraceptionPeriod" ce
          WHERE ce."userId" = ${actorId}
            AND NOT ce."isCurrent"`,

    Prisma.sql`
          /* Allergies (M2.5): by onset, else when recorded. A refuted allergy says so. */
          SELECT
            al."id"::text,
            'Allergy'::text,
            'ALLERGY'::text,
            COALESCE(CASE WHEN al."onsetPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN al."onsetOn"::timestamp END, al."createdAt"),
            CASE WHEN al."onsetPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN 'STARTED_AT' ELSE 'RECORDED_AT' END::text,
            ('Allergy record: ' || al."substance")::text,
            NULLIF(CONCAT_WS(' · ', al."assertion"::text, al."assessment"::text, al."severity"::text, al."clinicalStatus"::text), '')::text,
            al."source"::text,
            al."verification"::text,
            NULL::text,
            al."medicationId"::text,
            NULL::text,
            NULL::text,
            al."inputChannel"::text,
            al."revision",
            al."lastCorrectedAt",
            CASE WHEN al."onsetPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN al."onsetPrecision"::text ELSE 'DATETIME' END,
            CASE WHEN al."onsetPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN al."onsetOn" END,
            NULL::text,
            CASE WHEN al."onsetPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN NULL ELSE 'NOT_CAPTURED' END::text
          FROM "Allergy" al
          WHERE al."userId" = ${actorId}`,

    Prisma.sql`
          /* Review history is a record of review activity,
             not another laboratory result. */
          SELECT
            rev."id"::text,
            'DocumentObservationReview'::text,
            'DOCUMENT_REVIEW'::text,
            rev."createdAt",
            'REVIEWED_AT'::text,
            (
              'Document observation ' ||
              LOWER(rev."action"::text)
            )::text,
            ('Reviewer: ' || rev."reviewerRole"::text)::text,
            NULL::text,
            NULL::text,
            NULL::text,
            NULL::text,
            doc."id"::text,
            obs."id"::text,
            NULL::text,
            NULL::int,
            NULL::timestamp,
            'DATETIME'::text,
            NULL::date,
            NULL::text,
            'NOT_CAPTURED'::text
          FROM "DocumentObservationReview" rev
          INNER JOIN "DocumentObservation" obs
            ON obs."id" = rev."observationId"
          INNER JOIN "DocumentExtraction" ex
            ON ex."id" = obs."extractionId"
          INNER JOIN "MedicalDocument" doc
            ON doc."id" = ex."documentId"
          WHERE doc."userId" = ${actorId}`,
  ];
}

/** Two spellings of the same words: case, spacing and Unicode form do not distinguish them (as vocabulary matching does). */
const sameText = (column: Prisma.Sql) => Prisma.sql`lower(regexp_replace(btrim(normalize(${column}, NFKC)), '\\s+', ' ', 'g'))`;

/** The neutral name of a stage she confirmed, from the one catalogue: never an outcome, a reason or a supporting record. */
const LIFE_STAGE_TITLE = Prisma.sql`CASE ls."stage"::text ${Prisma.join(
  LIFE_STAGES.map((stage) => Prisma.sql`WHEN ${stage}::text THEN ${`Stage changed to ${LIFE_STAGE_CATALOGUE[stage].milestoneLabel}`}::text`),
  ' ',
)} END`;

export function buildHealthTimelineQuery({
  actorId,
  filters,
  cursor,
  limit,
  includePredictions,
  mode = 'dated',
  restriction,
}: {
  actorId: string;
  filters: Pick<ListHealthTimelineDto, 'from' | 'to' | 'types' | 'conditionId' | 'symptomCode' | 'symptomId' | 'domains'>;
  cursor: TimelineCursor | null;
  limit: number;
  includePredictions: boolean;
  mode?: TimelineQueryMode;
  /** A further limit on her own items, used by the condition modules (M10.2). It can only narrow. */
  restriction?: Prisma.Sql;
}): Prisma.Sql {
  const dated = mode === 'dated' || mode === 'datedTypeCounts';
  const perType = mode === 'datedTypeCounts' || mode === 'undatedTypeCounts';
  const counting = mode === 'undatedCount' || perType;
  const from = dated && filters.from ? new Date(filters.from) : null;
  const to = dated && filters.to ? new Date(filters.to) : null;

  const conditions: Prisma.Sql[] = [
    dated ? Prisma.sql`"occurredAt" IS NOT NULL` : Prisma.sql`"occurredAt" IS NULL`,

    // An instant matches inside the range; a calendar period matches when its
    // widest instant range (start at UTC+14 to end at UTC-12) overlaps it.
    from
      ? Prisma.sql`(("datePrecision" = 'DATETIME' AND "occurredAt" >= ${from}) OR ("datePrecision" <> 'DATETIME' AND "latest" > ${from}))`
      : Prisma.sql`TRUE`,

    to
      ? Prisma.sql`(("datePrecision" = 'DATETIME' AND "occurredAt" <= ${to}) OR ("datePrecision" <> 'DATETIME' AND "earliest" <= ${to}))`
      : Prisma.sql`TRUE`,

    filters.types?.length
      ? Prisma.sql`"type" IN (${Prisma.join(
          filters.types.map((type) => Prisma.sql`${type}`),
        )})`
      : Prisma.sql`TRUE`,

    includePredictions
      ? Prisma.sql`TRUE`
      : Prisma.sql`"type" <> 'CYCLE_PREDICTION'`,

    filters.domains?.length
      ? Prisma.sql`"type" IN (${Prisma.join(filters.domains.flatMap((domain) => [...TIMELINE_DOMAINS[domain]]).map((type) => Prisma.sql`${type}`))})`
      : Prisma.sql`TRUE`,

    // Every branch is already limited to her rows, so another account's condition matches nothing.
    filters.conditionId ? Prisma.sql`"conditionId" = ${filters.conditionId}` : Prisma.sql`TRUE`,

    filters.symptomCode
      ? Prisma.sql`("sourceType" = 'SymptomEntry' AND "sourceId" IN (SELECT t."id" FROM "SymptomEntry" t WHERE t."userId" = ${actorId} AND t."termCode" = ${filters.symptomCode}))`
      : Prisma.sql`TRUE`,

    filters.symptomId
      ? Prisma.sql`("sourceType" = 'SymptomEntry' AND "sourceId" IN (
          SELECT t."id" FROM "SymptomEntry" t
          JOIN "SymptomEntry" ref ON ref."id" = ${filters.symptomId} AND ref."userId" = ${actorId}
          WHERE t."userId" = ${actorId}
            AND CASE WHEN ref."termCode" IS NOT NULL THEN t."termCode" = ref."termCode"
                     ELSE ${sameText(Prisma.sql`t."name"`)} = ${sameText(Prisma.sql`ref."name"`)} END))`
      : Prisma.sql`TRUE`,
  ];

  if (restriction) conditions.push(Prisma.sql`(${restriction})`);

  if (cursor && mode === 'dated') {
    conditions.push(Prisma.sql`
          (
            "occurredAt" < ${new Date(cursor.occurredAt)}
            OR (
              "occurredAt" = ${new Date(cursor.occurredAt)}
              AND (
                "precisionRank" < ${cursor.precisionRank}
                OR (
                  "precisionRank" = ${cursor.precisionRank}
                  AND (
                    "type" > ${cursor.type}
                    OR ("type" = ${cursor.type} AND "sourceId" > ${cursor.sourceId})
                  )
                )
              )
            )
          )
        `);
  }

  if (cursor && mode === 'undated') {
    conditions.push(Prisma.sql`("type" > ${cursor.type} OR ("type" = ${cursor.type} AND "sourceId" > ${cursor.sourceId}))`);
  }

  const whereSql = Prisma.join(conditions, ' AND ');

  // Items that match only through their precision are POSSIBLE (plan §4.4).
  const dateMatchSql = Prisma.sql`CASE
            WHEN "datePrecision" = 'DATETIME' THEN 'CERTAIN'
            WHEN ${from ? Prisma.sql`"earliest" >= ${from}` : Prisma.sql`TRUE`}
             AND ${to ? Prisma.sql`"latest" <= ${to}` : Prisma.sql`TRUE`} THEN 'CERTAIN'
            ELSE 'POSSIBLE'
          END`;

  // A bound the index can start from: implied by the conditions above, so it changes no result.
  const bounds: Prisma.Sql[] = [Prisma.sql`TRUE`];
  if (cursor && mode === 'dated') bounds.push(Prisma.sql`"occurredAt" <= ${new Date(cursor.occurredAt)}`);
  if (to) bounds.push(Prisma.sql`"occurredAt" <= ${to}::timestamp + interval '14 hours'`);
  if (from) bounds.push(Prisma.sql`"occurredAt" >= ${from}::timestamp - interval '370 days'`);
  const boundSql = Prisma.join(bounds, ' AND ');

  const order = mode === 'dated'
    ? Prisma.sql`ORDER BY "occurredAt" DESC, "precisionRank" DESC, "type" ASC, "sourceId" ASC`
    : Prisma.sql`ORDER BY "type" ASC, "sourceId" ASC`;

  /**
   * One source, filtered, and (for a page) cut to the first `limit + 1` in the timeline's own order. The type is constant
   * within a branch, so each branch's order is the timeline's order, and the first items of the whole are among the first
   * items of the branches: the result is the same as sorting everything.
   *
   * Sort key: an instant, or a period start at 00:00 UTC (ordering only, never an event time); finer precision first on
   * ties (plan §4.4).
   */
  const part = (branch: Prisma.Sql) => {
    const rows = Prisma.sql`
      SELECT * FROM (
        SELECT
          b.*,
          CASE "datePrecision" WHEN 'DATETIME' THEN 4 WHEN 'DAY' THEN 3 WHEN 'MONTH' THEN 2 WHEN 'YEAR' THEN 1 ELSE 0 END AS "precisionRank",
          CASE
            WHEN "datePrecision" = 'DATETIME' THEN "occurredAt"
            WHEN "dateOn" IS NOT NULL THEN "dateOn" - interval '14 hours'
          END AS "earliest",
          CASE
            WHEN "datePrecision" = 'DATETIME' THEN "occurredAt"
            WHEN "dateOn" IS NOT NULL THEN "femme_partial_date_end"("dateOn", "datePrecision"::"DatePrecision") + interval '12 hours'
          END AS "latest"
        FROM (${branch}) AS b(${COLUMNS})
      ) r
      WHERE ${boundSql} AND ${whereSql}`;
    return counting ? Prisma.sql`(${rows})` : Prisma.sql`(${rows} ${order} LIMIT ${limit + 1})`;
  };

  const merged = Prisma.join(timelineBranches(actorId).map(part), ' UNION ALL ');

  if (perType) {
    return Prisma.sql`SELECT "type", count(*)::int AS "count" FROM (${merged}) AS timeline GROUP BY "type"`;
  }

  if (counting) {
    return Prisma.sql`SELECT count(*)::int AS "count" FROM (${merged}) AS timeline`;
  }

  return Prisma.sql`
    SELECT
      "sourceId",
      "sourceType",
      "type",
      "occurredAt",
      "dateBasis",
      "title",
      "summary",
      "source",
      "verification",
      "conditionId",
      "medicationId",
      "documentId",
      "observationId",
      "inputChannel",
      "revision",
      "lastCorrectedAt",
      "datePrecision",
      "dateOn",
      "dateTimeZone",
      "dateTimeZoneSource",
      "precisionRank",
      ${dateMatchSql} AS "dateMatch"
    FROM (${merged}) AS timeline
    ${order}
    LIMIT ${limit + 1}`;
}
