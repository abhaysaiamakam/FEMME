-- M2.5 stage D (TML-010): one index per large source of the timeline, on the sort key its branch uses, so that a page is
-- found without reading her whole history. Indexes only: no data or behaviour change. Built inside the migration, which
-- locks writes while it runs; the production procedure belongs to M6.2.

BEGIN;

CREATE INDEX "SleepEntry_timeline_idx" ON "SleepEntry" ("userId", (CASE WHEN "startedPrecision" = 'DATETIME' THEN "startedAt" WHEN "startedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN "startedOn"::timestamp END) DESC);
CREATE INDEX "ActivityEntry_timeline_idx" ON "ActivityEntry" ("userId", (CASE WHEN "startedPrecision" = 'DATETIME' THEN "startedAt" WHEN "startedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN "startedOn"::timestamp END) DESC);
CREATE INDEX "FoodEntry_timeline_idx" ON "FoodEntry" ("userId", (CASE WHEN "occurredPrecision" = 'DATETIME' THEN "occurredAt" WHEN "occurredPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN "occurredOn"::timestamp END) DESC);
CREATE INDEX "HydrationEntry_timeline_idx" ON "HydrationEntry" ("userId", (CASE WHEN "occurredPrecision" = 'DATETIME' THEN "occurredAt" WHEN "occurredPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN "occurredOn"::timestamp END) DESC);
CREATE INDEX "WellbeingCheckIn_timeline_idx" ON "WellbeingCheckIn" ("userId", (CASE WHEN "occurredPrecision" = 'DATETIME' THEN "occurredAt" WHEN "occurredPrecision" = 'DAY' THEN "occurredOn"::timestamp END) DESC);
CREATE INDEX "JournalEntry_timeline_idx" ON "JournalEntry" ("userId", (CASE WHEN "occurredPrecision" = 'DATETIME' THEN "occurredAt" WHEN "occurredPrecision" = 'DAY' THEN "occurredOn"::timestamp END) DESC);
CREATE INDEX "Measurement_timeline_idx" ON "Measurement" ("userId", (CASE WHEN "measuredPrecision" = 'DATETIME' THEN "measuredAt" WHEN "measuredPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN "measuredOn"::timestamp END) DESC);
CREATE INDEX "SymptomEntry_timeline_idx" ON "SymptomEntry" ("userId", (CASE WHEN "startedPrecision" = 'DATETIME' THEN "startedAt" WHEN "startedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN "startedOn"::timestamp END) DESC);
CREATE INDEX "SymptomEntry_timeline_end_idx" ON "SymptomEntry" ("userId", (CASE WHEN "endedPrecision" = 'DATETIME' THEN "endedAt" WHEN "endedPrecision" IN ('DAY', 'MONTH', 'YEAR') THEN "endedOn"::timestamp END) DESC) WHERE "endedPrecision" IS NOT NULL;
CREATE INDEX "MedicationDoseLog_timeline_idx" ON "MedicationDoseLog" ("userId", (CASE WHEN "status" = 'TAKEN' AND "takenAt" IS NOT NULL THEN "takenAt" WHEN "scheduledFor" IS NOT NULL THEN "scheduledFor" ELSE "recordedAt" END) DESC);
CREATE INDEX "ReproductiveObservation_timeline_idx" ON "ReproductiveObservation" ("userId", ("observedOn"::timestamp) DESC);
CREATE INDEX "BleedingDay_timeline_idx" ON "BleedingDay" ("userId", ("day"::timestamp) DESC);

COMMIT;
