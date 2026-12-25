-- M10.1 stage C (WEL-001, WEL-002, INP-117): her food and drink logs. Additive: two new tables with the shared record
-- rules (provenance ADR-041, revisions ADR-043, partial dates ADR-046). No existing row is changed. Simple logs only
-- (D7): no calories, nutrients, targets, totals or judgements. The length and amount limits are input bounds.

BEGIN;

CREATE TYPE "MealType" AS ENUM ('BREAKFAST', 'LUNCH', 'DINNER', 'SNACK', 'OTHER');

CREATE TABLE "FoodEntry" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "mealType" "MealType" NOT NULL,
  "description" TEXT NOT NULL,
  "categories" TEXT[],
  "categoriesVersion" INTEGER,
  "occurredAt" TIMESTAMP(3),
  "occurredOn" DATE,
  "occurredPrecision" "DatePrecision",
  "occurredTimeZone" TEXT,
  "occurredTimeZoneSource" "TimeZoneSource",
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "lastCorrectedAt" TIMESTAMP(3),
  "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FoodEntry_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "FoodEntry" ADD CONSTRAINT "FoodEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FoodEntry"
  ADD CONSTRAINT "FoodEntry_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel")),
  ADD CONSTRAINT "FoodEntry_occurred_required" CHECK ("occurredPrecision" IS NOT NULL),
  ADD CONSTRAINT "FoodEntry_occurred_date" CHECK ("femme_record_partial_valid"("occurredAt", "occurredOn", "occurredPrecision", "occurredTimeZone", "occurredTimeZoneSource"));
CREATE TRIGGER "FoodEntry_provenance_guard" BEFORE INSERT OR UPDATE ON "FoodEntry" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "FoodEntry_date_capture" BEFORE INSERT OR UPDATE ON "FoodEntry" FOR EACH ROW EXECUTE FUNCTION "femme_record_instant_capture"('occurred');
CREATE TRIGGER "FoodEntry_revision_capture" BEFORE UPDATE ON "FoodEntry" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "FoodEntry_revision_cleanup" AFTER DELETE ON "FoodEntry" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();
CREATE TRIGGER "FoodEntry_finding_stale" AFTER INSERT OR DELETE ON "FoodEntry" FOR EACH ROW EXECUTE FUNCTION "femme_finding_stale_on_change"();
-- List order: newest first; a period by its start; an UNKNOWN time by when the entry was saved (ordering only).
CREATE INDEX "FoodEntry_userId_listOrder_idx" ON "FoodEntry" ("userId", (COALESCE("occurredAt", "occurredOn"::timestamp, "createdAt")) DESC, "id" DESC);
ALTER TABLE "FoodEntry"
  ADD CONSTRAINT "FoodEntry_description_length" CHECK (char_length(btrim("description")) BETWEEN 1 AND 500),
  -- a version is recorded exactly when she chose at least one group
  ADD CONSTRAINT "FoodEntry_categories_check" CHECK (
    COALESCE(cardinality("categories"), 0) <= 10 AND ((COALESCE(cardinality("categories"), 0) > 0) = ("categoriesVersion" IS NOT NULL)));

CREATE TABLE "HydrationEntry" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "amount" DECIMAL(10,4) NOT NULL,
  "unit" VARCHAR(32) NOT NULL,
  "unitCode" VARCHAR(32) NOT NULL,
  "unitMapping" "UnitMapping" NOT NULL,
  "drink" TEXT,
  "termVocabulary" VARCHAR(64),
  "termCode" VARCHAR(64),
  "termDisplay" VARCHAR(200),
  "termVersion" INTEGER,
  "termMapping" "TermMapping",
  "occurredAt" TIMESTAMP(3),
  "occurredOn" DATE,
  "occurredPrecision" "DatePrecision",
  "occurredTimeZone" TEXT,
  "occurredTimeZoneSource" "TimeZoneSource",
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "lastCorrectedAt" TIMESTAMP(3),
  "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "HydrationEntry_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "HydrationEntry" ADD CONSTRAINT "HydrationEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HydrationEntry"
  ADD CONSTRAINT "HydrationEntry_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel")),
  ADD CONSTRAINT "HydrationEntry_occurred_required" CHECK ("occurredPrecision" IS NOT NULL),
  ADD CONSTRAINT "HydrationEntry_occurred_date" CHECK ("femme_record_partial_valid"("occurredAt", "occurredOn", "occurredPrecision", "occurredTimeZone", "occurredTimeZoneSource"));
CREATE TRIGGER "HydrationEntry_provenance_guard" BEFORE INSERT OR UPDATE ON "HydrationEntry" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "HydrationEntry_date_capture" BEFORE INSERT OR UPDATE ON "HydrationEntry" FOR EACH ROW EXECUTE FUNCTION "femme_record_instant_capture"('occurred');
CREATE TRIGGER "HydrationEntry_revision_capture" BEFORE UPDATE ON "HydrationEntry" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "HydrationEntry_revision_cleanup" AFTER DELETE ON "HydrationEntry" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();
CREATE TRIGGER "HydrationEntry_finding_stale" AFTER INSERT OR DELETE ON "HydrationEntry" FOR EACH ROW EXECUTE FUNCTION "femme_finding_stale_on_change"();
-- List order: newest first; a period by its start; an UNKNOWN time by when the entry was saved (ordering only).
CREATE INDEX "HydrationEntry_userId_listOrder_idx" ON "HydrationEntry" ("userId", (COALESCE("occurredAt", "occurredOn"::timestamp, "createdAt")) DESC, "id" DESC);
ALTER TABLE "HydrationEntry"
  ADD CONSTRAINT "HydrationEntry_amount_range" CHECK ("amount" > 0 AND "amount" <= 100000),
  -- the unit is always one the registry knows
  ADD CONSTRAINT "HydrationEntry_unit_known" CHECK ("unitMapping" <> 'UNMAPPED'),
  ADD CONSTRAINT "HydrationEntry_drink_length" CHECK ("drink" IS NULL OR char_length(btrim("drink")) BETWEEN 1 AND 160),
  -- no drink stated: no reading of it; a stated drink was matched to a term or found to match none
  ADD CONSTRAINT "HydrationEntry_term_mapping_check" CHECK (
    ("drink" IS NULL AND "termMapping" IS NULL AND "termVocabulary" IS NULL AND "termCode" IS NULL AND "termDisplay" IS NULL AND "termVersion" IS NULL)
    OR ("drink" IS NOT NULL AND "termMapping" IS NOT NULL AND (
         ("termMapping" = 'MAPPED' AND "termVocabulary" IS NOT NULL AND "termCode" IS NOT NULL AND "termDisplay" IS NOT NULL AND "termVersion" IS NOT NULL)
         OR ("termMapping" = 'UNMAPPED' AND "termVocabulary" IS NULL AND "termCode" IS NULL AND "termDisplay" IS NULL AND "termVersion" IS NULL))));

-- Listed for staleness only, as in stage B: these records are denied to finding generation (ADR-050).
CREATE OR REPLACE FUNCTION "femme_finding_revisioned_tables"() RETURNS text[] AS $$
  SELECT ARRAY['Allergy','ContraceptionPeriod','CycleRecord','FamilyHistoryEntry','HealthEvent','HealthGoal',
               'HealthProfile','LaboratoryResult','LifestyleProfile','Measurement','MedicalCondition','Medication',
               'MedicationDoseLog','MedicationReaction','MedicationSchedule','Pregnancy','ReproductiveHistory',
               'ReproductiveObservation','SymptomEntry',
               'SleepEntry','ActivityEntry',
               'FoodEntry','HydrationEntry']::text[];
$$ LANGUAGE sql IMMUTABLE;

COMMIT;
